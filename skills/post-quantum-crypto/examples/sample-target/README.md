# Sample Target (`ledger-api`)

Synthetic demo service used to test `scan-crypto.cjs` and illustrate a complete `post-quantum-crypto` audit run in `../sample-output/`.

Contains intentional, non-secret classical public-key cryptography configurations:
- `src/auth/tokens.js` — RS256 JWT issuance/verification
- `src/exports/envelope.js` — RSA-OAEP-256 asymmetric envelope encryption for 7-year compliance exports
- `deploy/nginx.conf` — classical-only TLS curve configuration
- `deploy/sshd_config` — classical-only SSH key exchange configuration
- `infra/kms.tf` — Terraform AWS KMS `RSA_2048` key spec
