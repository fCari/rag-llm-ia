# Neon RAG en AWS

Arquitectura: Angular (S3 + CloudFront) → Lambda Function URL (`index.js` + `index.js.map`) → Bedrock (Titan Embeddings + Claude) + DynamoDB (fragmentos y vectores).

## Despliegue
1. Habilita en Bedrock (región `us-east-1`) acceso a *Titan Text Embeddings V2* y al modelo definido en `model_id`.
2. `cd infra && terraform init && terraform apply`
3. En la consola AWS → Developer Tools → Connections: abre `rag-neon-github` y pulsa **Update pending connection** para autorizar GitHub.
4. `git push origin main` (o *Release change* en CodePipeline). El pipeline compila la Lambda, empaqueta solo `index.js` e `index.js.map`, construye Angular, sube a S3 e invalida CloudFront.
5. `terraform output site_url`

## Desarrollo local
Edita `frontend/src/environments/environment.ts` con `api_url` y `api_key` (`terraform output -raw api_key`) y ejecuta `npm install && npm start` en `frontend/`.
