resource "aws_kms_key" "export_wrapping" {
  description              = "Synthetic export wrapping key for sample PQC audit"
  customer_master_key_spec = "RSA_2048"
  key_usage                = "ENCRYPT_DECRYPT"
}
