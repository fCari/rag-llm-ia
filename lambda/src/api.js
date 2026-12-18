const { ConverseCommand } = require("@aws-sdk/client-bedrock-runtime");
const { ScanCommand, QueryCommand, BatchWriteCommand, PutCommand, GetCommand, DeleteCommand } = require("@aws-sdk/lib-dynamodb");
const { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectsCommand, ListObjectsV2Command } = require("@aws-sdk/client-s3");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");
const { randomUUID, timingSafeEqual } = require("node:crypto");
const { bedrock, db, embed, dot } = require("./lib");

const { TABLE, DOCS_TABLE, DOCS_BUCKET, MODEL_ID, API_KEY } = process.env;
// WHEN_REQUIRED evita que el SDK añada checksums a la URL prefirmada (rompen el PUT desde el navegador)
const s3 = new S3Client({ requestChecksumCalculation: "WHEN_REQUIRED" });

const TOP_K = 4;
const MIN_SCORE = 0.2;
const TYPES = { pdf: "application/pdf", txt: "text/plain", md: "text/plain" };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const reply = (statusCode, body) => ({
  statusCode,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

const sameKey = (a = "") => {
  const x = Buffer.from(String(a)), y = Buffer.from(API_KEY);
  return x.length === y.length && timingSafeEqual(x, y);
};

async function scanAll(table, params = {}) {
  const items = [];
  let key;
  do {
    const r = await db.send(new ScanCommand({ TableName: table, ExclusiveStartKey: key, ...params }));
    items.push(...(r.Items || []));
    key = r.LastEvaluatedKey;
  } while (key);
  return items;
}

// ───── Documentos: el PDF/TXT se sube directo a S3; la ingesta es asíncrona (ingest.js) ─────
async function prepareUpload({ title, filename }) {
  const ext = String(filename || "").split(".").pop().toLowerCase();
  if (!title?.trim() || !TYPES[ext]) return reply(400, { error: "Título obligatorio y archivo .pdf, .txt o .md." });
  const docId = randomUUID();
  const safe = filename.replace(/[^A-Za-z0-9._-]/g, "_").slice(-100);
  const s3Key = `docs/${docId}/${safe}`;
  const contentType = TYPES[ext];
  await db.send(new PutCommand({
    TableName: DOCS_TABLE,
    Item: { docId, title: title.trim().slice(0, 200), filename: safe, s3Key, status: "uploading", createdAt: new Date().toISOString() },
  }));
  const uploadUrl = await getSignedUrl(s3, new PutObjectCommand({ Bucket: DOCS_BUCKET, Key: s3Key, ContentType: contentType }), { expiresIn: 300 });
  return reply(201, { docId, uploadUrl, contentType });
}

async function listDocs() {
  const rows = await scanAll(DOCS_TABLE);
  const docs = rows.map(({ s3Key, ...d }) => d).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return reply(200, { docs });
}

async function docUrl(docId) {
  const { Item } = await db.send(new GetCommand({ TableName: DOCS_TABLE, Key: { docId } }));
  if (!Item) return reply(404, { error: "Documento no encontrado." });
  const url = await getSignedUrl(s3, new GetObjectCommand({ Bucket: DOCS_BUCKET, Key: Item.s3Key }), { expiresIn: 300 });
  return reply(200, { url });
}

async function removeDoc(docId) {
  // 1) fragmentos en DynamoDB
  let key, deleted = 0;
  do {
    const r = await db.send(new QueryCommand({
      TableName: TABLE, KeyConditionExpression: "docId = :d", ExpressionAttributeValues: { ":d": docId },
      ProjectionExpression: "docId, #c", ExpressionAttributeNames: { "#c": "chunk" }, ExclusiveStartKey: key,
    }));
    const keys = r.Items || [];
    for (let i = 0; i < keys.length; i += 25) {
      await db.send(new BatchWriteCommand({
        RequestItems: { [TABLE]: keys.slice(i, i + 25).map((Key) => ({ DeleteRequest: { Key } })) },
      }));
    }
    deleted += keys.length;
    key = r.LastEvaluatedKey;
  } while (key);
  // 2) archivo original en S3
  const objs = await s3.send(new ListObjectsV2Command({ Bucket: DOCS_BUCKET, Prefix: `docs/${docId}/` }));
  if (objs.Contents?.length) {
    await s3.send(new DeleteObjectsCommand({ Bucket: DOCS_BUCKET, Delete: { Objects: objs.Contents.map(({ Key }) => ({ Key })) } }));
  }
  // 3) registro del documento
  await db.send(new DeleteCommand({ TableName: DOCS_TABLE, Key: { docId } }));
  return reply(200, { deleted });
}

// ───── Consulta ─────
async function chat({ question, history = [] }) {
  if (!question?.trim()) return reply(400, { error: "La pregunta está vacía." });
  const q = await embed(question);
  const rows = await scanAll(TABLE);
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
  // Bedrock exige que la conversación empiece con "user" y alterne roles
  const past = [];
  for (const m of history.slice(-6)) {
    if (!m?.text?.trim() || !["user", "assistant"].includes(m.role)) continue;
    const want = past.length % 2 === 0 ? "user" : "assistant";
    if (m.role === want) past.push({ role: m.role, content: [{ text: m.text }] });
  }
  if (past.length % 2 === 1) past.pop(); // el último mensaje nuevo es "user"
  const messages = [
    ...past,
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
    const { method } = event.requestContext.http;
    if (method === "OPTIONS") return { statusCode: 204 };
    if (!sameKey(event.headers?.["x-api-key"])) return reply(401, { error: "No autorizado." });

    let body = {};
    try {
      body = event.body ? JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString() : event.body) : {};
    } catch {
      return reply(400, { error: "JSON inválido." });
    }

    const [root, id, action] = event.rawPath.split("/").filter(Boolean);
    const okId = id && UUID.test(id);

    if (method === "POST" && root === "chat" && !id) return await chat(body);
    if (method === "POST" && root === "docs" && id === "upload") return await prepareUpload(body);
    if (method === "GET" && root === "docs" && !id) return await listDocs();
    if (method === "GET" && root === "docs" && okId && action === "url") return await docUrl(id);
    if (method === "DELETE" && root === "docs" && okId && !action) return await removeDoc(id);
    return reply(404, { error: "Ruta no encontrada." });
  } catch (err) {
    console.error(err);
    // code = solo el nombre del error (p. ej. AccessDeniedException); el detalle queda en CloudWatch
    return reply(500, { error: "Error interno del servidor.", code: err?.name });
  }
};
