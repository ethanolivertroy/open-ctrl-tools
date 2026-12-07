variable "project_id" {
  type        = string
  description = "GCP project ID."
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "GCP region for Cloud Run, Cloud SQL, and GCS."
}

variable "service_name" {
  type        = string
  default     = "trust-me-bro-center"
  description = "Cloud Run service name and resource prefix."
}

variable "container_image" {
  type        = string
  description = "Artifact Registry or GHCR container image URI for trust-me-bro-center."
}

variable "public_base_url" {
  type        = string
  description = "Public origin URL (e.g. https://trust.example.com)."
}

variable "admin_token_secret_id" {
  type        = string
  description = "Existing Secret Manager secret ID holding ADMIN_TOKEN."
}

variable "min_instances" {
  type        = number
  default     = 1
  description = "Minimum Cloud Run instances (set 0 for scale-to-zero, >=1 for low-latency HA)."
}

variable "max_instances" {
  type        = number
  default     = 10
  description = "Maximum Cloud Run instances."
}

variable "db_tier" {
  type        = string
  default     = "db-f1-micro"
  description = "Cloud SQL PostgreSQL tier (use db-custom-* with REGIONAL availability for production HA)."
}

variable "db_availability_type" {
  type        = string
  default     = "REGIONAL"
  description = "Cloud SQL availability type: REGIONAL (HA) or ZONAL."
}

variable "email_from" {
  type        = string
  default     = ""
  description = "Verified sender address for SMTP."
}

variable "smtp_host" {
  type        = string
  default     = ""
  description = "Optional SMTP relay hostname."
}

variable "smtp_port" {
  type        = number
  default     = 587
  description = "SMTP port."
}

variable "allow_unauthenticated" {
  type        = bool
  default     = true
  description = "Allow public internet visitors to reach the trust center (recommended; /admin and /mcp still require auth)."
}
