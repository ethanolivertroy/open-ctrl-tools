variable "name_prefix" {
  type        = string
  default     = "trust-center"
  description = "Prefix applied to AWS resource names."
}

variable "aws_region" {
  type        = string
  default     = "us-east-1"
  description = "AWS region for deployment."
}

variable "vpc_id" {
  type        = string
  description = "VPC ID where the ALB, ECS tasks, and RDS instance run."
}

variable "public_subnet_ids" {
  type        = list(string)
  description = "Public subnet IDs for the Application Load Balancer."
}

variable "private_subnet_ids" {
  type        = list(string)
  description = "Private subnet IDs for ECS Fargate tasks and RDS PostgreSQL."
}

variable "container_image" {
  type        = string
  description = "Container image URI for trust-me-bro-center (ECR or GHCR)."
}

variable "public_base_url" {
  type        = string
  description = "Public origin URL (e.g. https://trust.example.com)."
}

variable "acm_certificate_arn" {
  type        = string
  default     = ""
  description = "Optional ACM certificate ARN to enable HTTPS (443) and HTTP->HTTPS redirect on the ALB."
}

variable "desired_count" {
  type        = number
  default     = 2
  description = "Number of ECS Fargate replicas."
}

variable "cpu" {
  type        = number
  default     = 256
  description = "Fargate CPU units (256 = 0.25 vCPU)."
}

variable "memory" {
  type        = number
  default     = 512
  description = "Fargate memory in MiB."
}

variable "db_instance_class" {
  type        = string
  default     = "db.t4g.micro"
  description = "RDS PostgreSQL instance class."
}

variable "db_multi_az" {
  type        = bool
  default     = true
  description = "Enable RDS Multi-AZ high availability."
}

variable "admin_token_secret_arn" {
  type        = string
  description = "Secrets Manager ARN storing the high-entropy ADMIN_TOKEN value."
}

variable "s3_access_key_secret_arn" {
  type        = string
  description = "Secrets Manager ARN storing S3_ACCESS_KEY_ID for the scoped document-bucket IAM user or role bridge."
}

variable "s3_secret_key_secret_arn" {
  type        = string
  description = "Secrets Manager ARN storing S3_SECRET_ACCESS_KEY."
}

variable "email_from" {
  type        = string
  default     = ""
  description = "Verified sender address (e.g. Trust Center <trust@example.com>)."
}

variable "smtp_host" {
  type        = string
  default     = ""
  description = "Optional SMTP relay hostname (e.g. email-smtp.us-east-1.amazonaws.com for SES)."
}

variable "smtp_port" {
  type        = number
  default     = 587
  description = "SMTP port."
}

variable "smtp_user_secret_arn" {
  type        = string
  default     = ""
  description = "Optional Secrets Manager ARN storing SMTP_USER."
}

variable "smtp_pass_secret_arn" {
  type        = string
  default     = ""
  description = "Optional Secrets Manager ARN storing SMTP_PASS."
}

variable "tags" {
  type        = map(string)
  default     = {}
  description = "Common tags applied to AWS resources."
}
