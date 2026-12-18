// Se ejecuta cuando un archivo llega a s3://<docs-bucket>/docs/<docId>/<archivo>
const { S3Client, GetObjectCommand } = require("@aws-sdk/client-s3");
const { BatchWriteCommand, GetCommand, UpdateCommand } = require("@aws-sdk/lib-dynamodb");
const { extractText, getDocumentProxy } = require("unpdf");
const { chunk } = require("./chunk");
const { db, embed } = require("./lib");

const { TABLE, DOCS_TABLE, DOCS_BUCKET } = process.env;
const s3 = new S3Client({});
const MAX_BYTES = 20 * 1024 * 1024;
const MAX_CHARS = 600000;

class UserError extends Error {}

async function extract(buf, name) {
  if (/\.pdf$/i.test(name)) {
    const pdf = await getDocumentProxy(new Uint8Array(buf));
    const { text } = await extractText(pdf, { mergePages: true });
    return text;
  }
  return buf.toString("utf8");
}

async function setStatus(docId, status, fields = {}) {
  const all = { status, updatedAt: new Date().toISOString(), ...fields };
  const names = {}, values = {}, sets = [];
  Object.entries(all).forEach(([k, v], i) => {
    names[`#k${i}`] = k; values[`:v${i}`] = v; sets.push(`#k${i} = :v${i}`);
  });
  await db.send(new UpdateCommand({
    TableName: DOCS_TABLE, Key: { docId },
    UpdateExpression: "SET " + sets.join(", "),
    ExpressionAttributeNames: names, ExpressionAttributeValues: values,
    ConditionExpression: "attribute_exists(docId)", // si lo borraron mientras se procesaba, no lo recrea
  }));
}

async function processOne(key) {
  const m = /^docs\/([0-9a-f-]{36})\/(.+)$/.exec(key);
  if (!m) return;
  const [, docId, name] = m;
  const { Item: doc } = await db.send(new GetCommand({ TableName: DOCS_TABLE, Key: { docId } }));
  if (!doc) return;

  try {
    await setStatus(docId, "processing");
    const obj = await s3.send(new GetObjectCommand({ Bucket: DOCS_BUCKET, Key: key }));
    if (obj.ContentLength > MAX_BYTES) throw new UserError("El archivo supera 20 MB.");
    const buf = Buffer.from(await obj.Body.transformToByteArray());
    const text = (await extract(buf, name)).trim();
    if (text.length < 50) throw new UserError("No se encontró texto. Si el PDF es un escaneo, necesita OCR.");

    const parts = chunk(text.slice(0, MAX_CHARS));
    const createdAt = new Date().toISOString();
    const items = [];
    for (let i = 0; i < parts.length; i += 8) {
      items.push(...await Promise.all(parts.slice(i, i + 8).map(async (t, j) => ({
        docId, chunk: i + j, title: doc.title, text: t, createdAt, embedding: await embed(t),
      }))));
    }
    for (let i = 0; i < items.length; i += 25) {
      await db.send(new BatchWriteCommand({
        RequestItems: { [TABLE]: items.slice(i, i + 25).map((Item) => ({ PutRequest: { Item } })) },
      }));
    }
    await setStatus(docId, "ready", { chunks: parts.length, error: "" });
  } catch (err) {
    console.error(err);
    // No se relanza: evita reintentos automáticos de S3 → Lambda sobre un archivo que ya falló
    await setStatus(docId, "failed", { error: err instanceof UserError ? err.message : `Error al procesar el documento (${err?.name || "desconocido"}).` }).catch(() => {});
  }
}

exports.handler = async (event) => {
  for (const rec of event.Records || []) {
    await processOne(decodeURIComponent(rec.s3.object.key.replace(/\+/g, " ")));
  }
};

exports._extract = extract;
