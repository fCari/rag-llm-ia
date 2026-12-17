const { BedrockRuntimeClient, InvokeModelCommand } = require("@aws-sdk/client-bedrock-runtime");
const { DynamoDBClient } = require("@aws-sdk/client-dynamodb");
const { DynamoDBDocumentClient } = require("@aws-sdk/lib-dynamodb");

const { EMBED_MODEL } = process.env;

// maxAttempts alto: Bedrock aplica throttling al indexar documentos grandes
const bedrock = new BedrockRuntimeClient({ maxAttempts: 8 });
const db = DynamoDBDocumentClient.from(new DynamoDBClient({}), { marshallOptions: { removeUndefinedValues: true } });

// Titan v2, 512 dims, normalizados → coseno = producto punto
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

module.exports = { bedrock, db, embed, dot };
