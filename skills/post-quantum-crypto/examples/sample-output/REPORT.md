# Post-Quantum Cryptography Audit Report — `ledger-api-sample`

- **Target:** `ledger-api-sample`
- **Run ID:** `run-1`
- **Date:** `2026-12-04`
- **Path / Threat Profile:** `worklist` / `accelerated`
- **Verification:** `gap_pass`
- **Live Observation:** `disabled` (synthetic sample fixture)

## Executive Summary

- **4 confirmed quantum-vulnerable findings** (`2 high`, `1 medium`, `1 low`) and **1 `needs_validation` item**.
- **Top HNDL exposures:** Public API TLS termination (`deploy/nginx.conf`) pins classical-only `X25519:prime256v1`, and 7-year compliance exports (`src/exports/envelope.js`, `infra/kms.tf`) are asymmetrically wrapped with `RSA-2048`.
- **Quick wins:** Enabling hybrid TLS (`X25519MLKEM768`) in nginx and hybrid SSH KEX (`mlkem768x25519-sha256`) in `sshd_config` are small configuration PRs once runtime OpenSSL 3.5+ / OpenSSH 9.9+ is confirmed.
- **Compliance alignment:** Findings map directly to NIST SP 800-53 Rev 5 (`SC-8`, `SC-12`, `SC-13`, `SC-23`, `SC-28`, `IA-5`, `CM-6`), NIST CSF 2.0 (`PR.DS-01`, `PR.DS-02`, `PR.AA-01`), and FIPS 203 / FIPS 204. A CycloneDX 1.6 CBOM is exported in `cbom.json`.

## Ranked Findings Summary

| Rank | Severity | Verdict | Evidence | Algorithm (`key_bits`) | Function | HNDL | Blast Radius | NIST 800-53 | Fingerprint |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `high` | `confirmed` | `code` | `X25519 / ECDHE P-256` (`256`) | `key_exchange` | `yes` | `single_system` | `CM-6, SC-8, SC-12, SC-13, SC-23` | `repo:ledger-api:key_exchange:tls-nginx-x25519` |
| 2 | `high` | `confirmed` | `code` | `RSA-OAEP-256` (`2048`) | `encryption_at_rest` | `yes` | `single_system` | `CM-6, SC-12, SC-13, SC-28` | `repo:ledger-api:encryption_at_rest:rsa-2048-export-envelope` |
| 3 | `medium` | `confirmed` | `code` | `curve25519-sha256` (`256`) | `key_exchange` | `yes` | `single_system` | `CM-6, SC-8, SC-12, SC-13, SC-23` | `repo:ledger-api:ssh-kex:classical` |
| 4 | `medium` *(provisional)* | `needs_validation` | `code` | `X.509 TLS leaf certificate` | `signature` | `n/a` | `unknown` | `IA-5, SC-12, SC-13` | `repo:ledger-api:signature:tls-leaf-cert-live` |
| 5 | `low` | `confirmed` | `code` | `RS256` (`null`) | `signature` | `not_applicable` | `single_system` | `CM-6, IA-5, SC-12, SC-13, SI-7` | `repo:ledger-api:signature:jwt-rs256-session` |

## Coverage & Exclusions

- `repo:ledger-api` (`product`): `audited` (code-only)
- `system:corporate-idp` (`corporate_systems`): `out_of_scope` — outside synthetic sample
- `vendor:external-edge-cdn` (`vendors`): `blocked` — no live domain or vendor docs in fixture
