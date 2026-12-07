output "alb_dns_name" {
  value       = aws_lb.main.dns_name
  description = "Point your trust center DNS CNAME/ALIAS record at this ALB."
}

output "documents_bucket_name" {
  value       = aws_s3_bucket.documents.bucket
  description = "KMS-encrypted S3 bucket for governed documents and branding assets."
}

output "rds_endpoint" {
  value       = aws_db_instance.postgres.endpoint
  description = "Private RDS PostgreSQL endpoint."
}

output "ecs_cluster_name" {
  value = aws_ecs_cluster.main.name
}
