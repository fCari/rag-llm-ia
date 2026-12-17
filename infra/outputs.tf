output "site_url" { value = "https://${aws_cloudfront_distribution.site.domain_name}" }
output "api_url" { value = aws_lambda_function_url.rag.function_url }
output "github_connection_arn" { value = aws_codestarconnections_connection.github.arn }
output "pipeline_name" { value = aws_codepipeline.main.name }
output "docs_bucket" { value = aws_s3_bucket.docs.bucket }
output "api_key" {
  value     = random_password.api_key.result
  sensitive = true
}
