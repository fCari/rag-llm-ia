const { BedrockRuntimeClient, InvokeModelCommand, ConverseCommand } = require("@aws-sdk/client-bedrock-runtime");
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient, ScanCommand, QueryCommand, BatchWriteCommand } = require("@aws-sdk/lib-dynamodb");
const { randomUUID } = require("node:crypto");

const { TABLE, MODEL_ID, EMBED_MODEL, API_KEY } = process.env;
const bedrock = new BedrockRuntimeClient({});
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}));

const TOP_K = 4;
const MIN_SCORE = 0.2;

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

// ───── Embeddings (Titan v2, 512 dims, normalizados → coseno = producto punto) ─────
async function embed(text) {
  const out = await bedrock.send(new InvokeModelCommand({
    modelId: EMBED_MODEL,
    contentType: "application/json",
    accept: "application/json",
    body: JSON.stringify({ inputText: text.slice(0, 8000), dimensions: 512, normalize: true }),
  }));
  return JSON.parse(Buffer.from(out.body).toString()).embedding;
}

const dot = (a, b) => a.reduce((s, v, i) => s + v * b[i], 0);

// ───── Chunking por párrafos con solape ─────
function chunk(text, size = 900, overlap = 120) {
  const paras = text.replace(/\r/g, "").split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
  const chunks = [];
  let cur = "";
  for (const p of paras) {
    if ((cur + "\n\n" + p).length > size && cur) {
      chunks.push(cur);
      cur = cur.slice(-overlap) + "\n\n" + p;
    } else {
      cur = cur ? cur + "\n\n" + p : p;
    }
    while (cur.length > size * 1.5) {
      chunks.push(cur.slice(0, size));
      cur = cur.slice(size - overlap);
    }
  }
  if (cur.trim()) chunks.push(cur);
  return chunks;
}

async function scanAll(params) {
  const items = [];
  let key;
  do {
    const r = await db.send(new ScanCommand({ TableName: TABLE, ExclusiveStartKey: key, ...params }));
    items.push(...(r.Items || []));
    key = r.LastEvaluatedKey;
  } while (key);
  return items;
}

// ───── Rutas ─────
async function ingest({ title, text }) {
  if (!title?.trim() || !text?.trim()) return reply(400, { error: "Título y texto son obligatorios." });
  if (text.length > 200000) return reply(413, { error: "El texto supera 200.000 caracteres." });
  const docId = randomUUID();
  const parts = chunk(text);
  const createdAt = new Date().toISOString();
  const items = [];
  for (let i = 0; i < parts.length; i += 5) {
    const batch = await Promise.all(parts.slice(i, i + 5).map(async (t, j) => ({
      docId, chunk: i + j, title: title.trim(), text: t, createdAt, embedding: await embed(t),
    })));
    items.push(...batch);
  }
  for (let i = 0; i < items.length; i += 25) {
    await db.send(new BatchWriteCommand({
      RequestItems: { [TABLE]: items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })) },
    }));
  }
  return reply(201, { docId, title: title.trim(), chunks: parts.length });
}

async function listDocs() {
  const rows = await scanAll({ ProjectionExpression: "docId, title, createdAt, #c", ExpressionAttributeNames: { "#c": "chunk" } });
  const map = new Map();
  for (const r of rows) {
    const d = map.get(r.docId) || { docId: r.docId, title: r.title, createdAt: r.createdAt, chunks: 0 };
    d.chunks++;
    map.set(r.docId, d);
  }
  return reply(200, { docs: [...map.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) });
}

async function removeDoc(docId) {
  const r = await db.send(new QueryCommand({
    TableName: TABLE, KeyConditionExpression: "docId = :d", ExpressionAttributeValues: { ":d": docId },
    ProjectionExpression: "docId, #c", ExpressionAttributeNames: { "#c": "chunk" },
  }));
  const keys = r.Items || [];
  for (let i = 0; i < keys.length; i += 25) {
    await db.send(new BatchWriteCommand({
      RequestItems: { [TABLE]: keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } })) },
    }));
  }
  return reply(200, { deleted: keys.length });
}

async function chat({ question, history = [] }) {
  if (!question?.trim()) return reply(400, { error: "La pregunta está vacía." });
  const q = await embed(question);
  const rows = await scanAll({});
  const hits = rows
    .map((r) => ({ ...r, score: dot(q, r.embedding) }))
    .filter((r) => r.score >= MIN_SCORE)
    .sort((a, b) => b.score - a.score)
    .slice(0, TOP_K);

  if (!hits.length) {
    return reply(200, {
      answer: "No encontré información relevante en tu biblioteca. Agrega documentos o reformula la pregunta.",
      sources: [],
    });
  }

  const context = hits.map((h, i) => `[${i + 1}] (${h.title})\n${h.text}`).join("\n\n---\n\n");
  const messages = [
    ...history.slice(-6).map((m) => ({ role: m.role, content: [{ text: m.text }] })),
    { role: "user", content: [{ text: `Contexto:\n${context}\n\nPregunta: ${question}` }] },
  ];

  const out = await bedrock.send(new ConverseCommand({
    modelId: MODEL_ID,
    system: [{ text: "Eres un asistente formal y preciso. Responde en el idioma del usuario usando SOLO el contexto entregado. Cita las fuentes como [1], [2]. Si el contexto no alcanza, dilo sin inventar." }],
    messages,
    inferenceConfig: { maxTokens: 900, temperature: 0.2 },
  }));

  return reply(200, {
    answer: out.output.message.content.map((c) => c.text || "").join(""),
    sources: hits.map((h, i) => ({ n: i + 1, docId: h.docId, title: h.title, score: Number(h.score.toFixed(3)), snippet: h.text.slice(0, 220) })),
  });
}

// ───── Handler (Lambda Function URL) ─────
exports.handler = async (event) => {
  try {
    const { method, } = event.requestContext.http;
    if (method === "OPTIONS") return { statusCode: 204 };
    if (event.headers?.["x-api-key"] !== API_KEY) return reply(401, { error: "No autorizado." });

    const path = event.rawPath;
    const body = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body) : {};

    if (method === "POST" && path === "/chat") return await chat(body);
    if (method === "POST" && path === "/docs") return await ingest(body);
    if (method === "GET" && path === "/docs") return await listDocs();
    if (method === "DELETE" && path.startsWith("/docs/")) return await removeDoc(path.split("/")[2]);
    return reply(404, { error: "Ruta no encontrada." });
  } catch (err) {
    console.error(err);
    return reply(500, { error: "Error interno del servidor." });
  }
};
