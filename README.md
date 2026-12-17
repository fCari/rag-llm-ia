# Neon RAG en AWS

```
Angular (S3 + CloudFront)
   │  x-api-key (se ingresa en la pantalla de acceso)
   ▼
Lambda API (Function URL) ── Bedrock (Titan Embeddings + Claude) ── DynamoDB (fragmentos + vectores, documentos)
   │ URL prefirmada
   ▼
S3 docs ──(evento ObjectCreated)──► Lambda ingest: PDF/TXT/MD → texto → fragmentos → embeddings → DynamoDB
```

Subir un documento: el navegador pide una URL prefirmada, sube el archivo **directo a S3** y la Lambda `ingest` lo procesa en segundo plano. La biblioteca muestra el estado (`Subiendo → Procesando → N fragmentos` o el error).

## Despliegue
1. Habilita en Bedrock (región `us-east-1`) acceso a *Titan Text Embeddings V2* y al modelo definido en `model_id`.
2. `cd infra && terraform init && terraform apply`
3. Consola AWS → Developer Tools → Connections: abre `rag-neon-github` y pulsa **Update pending connection** para autorizar GitHub.
4. `git push origin main` (o *Release change* en CodePipeline). Etapas: **Source → Build** (tests, bundle de ambas Lambdas, Angular) **→ Deploy** (Lambdas, S3 del sitio, invalidación CloudFront).
5. `terraform output site_url` y `terraform output -raw api_key` (esa es la clave que pides en la pantalla de acceso).

## Desarrollo local
- Edita `frontend/src/environments/environment.ts` con `api_url` y ejecuta `npm ci && npm start` en `frontend/`. No commitees ese cambio.
- Lambdas: `cd lambda && npm ci && npm test && npm run build` (genera `dist/api` y `dist/ingest`).

## Límites actuales
- Archivos de hasta 20 MB; se indexan los primeros 600.000 caracteres.
- PDFs escaneados (sin capa de texto) fallan con un mensaje claro; requerirían Textract.
- La consulta hace `Scan` de la tabla de fragmentos: bien hasta unos pocos miles de fragmentos. Para más volumen, migrar a S3 Vectors / OpenSearch / Aurora pgvector.
- Autenticación por clave compartida. Para varios usuarios, cambiar a Cognito + API Gateway.
