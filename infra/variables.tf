variable "region" {
  type    = string
  default = "us-east-1"
}
variable "project" {
  type    = string
  default = "rag-neon"
}
variable "github_repo" {
  type    = string
  default = "fCari/rag-llm-ia"
}
variable "github_branch" {
  type    = string
  default = "main"
}
variable "model_id" {
  description = "Modelo o inference profile de Bedrock habilitado en tu cuenta"
  type        = string
  default     = "us.anthropic.claude-haiku-4-5-20251001-v1:0"
}
