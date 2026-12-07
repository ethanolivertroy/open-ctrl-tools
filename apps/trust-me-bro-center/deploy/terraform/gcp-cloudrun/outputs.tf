output "service_uri" {
  value       = google_cloud_run_v2_service.app.uri
  description = "Cloud Run service URL."
}

output "documents_bucket_name" {
  value       = google_storage_bucket.documents.name
  description = "Private GCS bucket for trust center documents."
}

output "cloudsql_connection_name" {
  value       = google_sql_database_instance.postgres.connection_name
  description = "Cloud SQL PostgreSQL connection name."
}
