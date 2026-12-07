# Post-Quantum Cryptography Remediation Plan — `ledger-api-sample`

## Remediation Decision

Reply with one option:
1. Remediate all PR-deliverable items (`WI-01` through `WI-04`).
2. Remediate selected item IDs only.
3. Audit only — no code changes for now.

## Section 1: Code & Configuration Work Items (PR-Deliverable)

### `WI-01`: Enable TLS 1.3 hybrid `X25519MLKEM768` in `deploy/nginx.conf`
- **Linked Findings:** `repo:ledger-api:key_exchange:tls-nginx-x25519`
- **Severity / Effort:** `high` / `small`
- **Compliance:** `SC-8`, `SC-12`, `SC-13`, `SC-23`, `CM-6`
- **Steps:** Confirm OpenSSL 3.5+ in target image, configure `ssl_conf_command Groups X25519MLKEM768:X25519:prime256v1;`, verify hybrid & classical-fallback handshakes.

### `WI-02`: Replace RSA-2048 export envelope wrapping with symmetric AES-256 KMS (or ML-KEM-768 hybrid)
- **Linked Findings:** `repo:ledger-api:encryption_at_rest:rsa-2048-export-envelope`
- **Severity / Effort:** `high` / `medium`
- **Compliance:** `SC-12`, `SC-13`, `SC-28`, `CM-6`
- **Steps:** Update `infra/kms.tf` and `src/exports/envelope.js` with versioned envelope format so historical RSA-wrapped archives remain readable during re-encryption.

### `WI-03`: Prepend `mlkem768x25519-sha256` to SSH `KexAlgorithms` in `deploy/sshd_config`
- **Linked Findings:** `repo:ledger-api:ssh-kex:classical`
- **Severity / Effort:** `medium` / `small`
- **Compliance:** `SC-8`, `SC-12`, `SC-13`, `CM-6`
- **Steps:** Prepend `mlkem768x25519-sha256,sntrup761x25519-sha512` and verify with `sshd -t`.

### `WI-04`: Add `kid`-based key agility to JWT session helper in `src/auth/tokens.js`
- **Linked Findings:** `repo:ledger-api:signature:jwt-rs256-session`
- **Severity / Effort:** `low` / `small`
- **Compliance:** `IA-5`, `SC-12`, `SC-13`, `SI-7`
- **Steps:** Support concurrent verification keys via `kid` and evaluate switching internal-only session tokens to KMS-rotated `HMAC-SHA-256` or future JOSE `ML-DSA`.

## Section 2: Human-Owned Operational Tasks

| Task ID | Linked Finding | Owner Role | Action Required |
| --- | --- | --- | --- |
| `OP-01` | `repo:ledger-api:signature:tls-leaf-cert-live` | Platform / SecOps | Inspect live `/etc/tls/api.crt` algorithm & rotation cadence |
| `OP-02` | `repo:ledger-api:encryption_at_rest:rsa-2048-export-envelope` | Security Engineering | Re-wrap historical 7-year compliance exports after `WI-02` merges |
