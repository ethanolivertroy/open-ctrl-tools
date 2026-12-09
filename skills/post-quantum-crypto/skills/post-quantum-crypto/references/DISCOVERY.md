# Discovery, Five-Area Scope Map, and Read-Only Live Observation

Use this guide to map an organization or multi-component system, inspect local cryptographic runtimes and checked-in certificates, record complete audit coverage in `coverage-ledger.json`, and gather read-only live observations safely.

## 1. The Five-Area Organizational Map

Every audit maps what exists (and what is unreachable or excluded) across five areas:

| Area (`coverage-ledger.json`) | Typical Assets & Cryptographic Surface |
| --- | --- |
| `product` | Application repositories, APIs, mobile/desktop clients, TLS/SSH/gRPC listeners, JWT/JWE/OIDC, envelope encryption, AEAD/KDF/password hashing, client-side crypto |
| `build_and_release` | CI/CD workflows, artifact/container signing (Cosign, GPG, Sigstore), package registries, deploy SSH keys, release provenance, IaC repos |
| `cloud_infrastructure` | Edge CDNs, load balancers, TLS termination, ACM/KMS/HSM keys, internal PKI/cert-manager, VPN/IPsec/WireGuard/Rosenpass, DNSSEC, database/cache TLS |
| `corporate_systems` | Enterprise IdP (Okta, Entra ID, Google Workspace) SAML/OIDC signing keys, email DKIM/S/MIME/MTA-STS, MDM/SCEP device certs, corporate VPN |
| `vendors` | SaaS providers, payment/auth/mail/storage/observability vendors, hosted KMS/HSMs, public CAs |

Never silently drop an area. If an area has no access or is outside the user's request, add a unit in `coverage-ledger.json` with `status: "blocked"` or `status: "out_of_scope"` and a clear `reason`.

## 2. Automated Local Inspection (Bundled Zero-Dependency Scripts)

Run these read-only tools first (all produce `live: false` local observations):

```bash
# Inspect local Node.js / OpenSSL / Go / SSH / Python / Java / .NET PQC capabilities
node <skill-dir>/scripts/inspect-crypto-runtime.cjs --format markdown

# Inspect checked-in X.509 certificates (.pem/.crt/.cer) and SSH public keys (.pub)
# Never reads private key material; flags private key headers as a security warning
node <skill-dir>/scripts/check-certs.cjs <repo-path> --format markdown
```

## 3. Read-Only Live Observation Commands

When `live_observation.enabled` is `true`, prefer direct, single-shot, read-only queries over assumptions. Record every executed query in `run-metadata.json` (`live_observation.observed`) and on each finding's `evidence[]` (`kind: "observation"`, `live: true`, `method`, `observed_at`).

### TLS 1.3 Hybrid Key Exchange (RFC 10024) & Certificate Chain
Check whether a public TLS endpoint negotiates `X25519MLKEM768` / `SecP256r1MLKEM768` / `SecP384r1MLKEM1024` and inspect its certificate chain:
```bash
# Probe RFC 10024 hybrid ML-KEM support (requires OpenSSL 3.5+ or BoringSSL)
openssl s_client -connect api.example.com:443 -servername api.example.com \
  -groups X25519MLKEM768:SecP256r1MLKEM768:X25519:P-256 -brief </dev/null 2>&1

# Check whether deprecated pre-standard Kyber draft is still advertised
openssl s_client -connect api.example.com:443 -servername api.example.com \
  -tls1_3 -brief </dev/null 2>&1

# Inspect certificate public key type, key size, curve, and signature algorithm
openssl s_client -connect api.example.com:443 -servername api.example.com </dev/null 2>/dev/null \
  | openssl x509 -noout -subject -issuer -dates -text \
  | grep -E "Public Key Algorithm|Public-Key:|Signature Algorithm:|ASN1 OID:"
```

### SSH Key Exchange & Host Keys
```bash
# Inspect client/server KEX capabilities and configured algorithms
ssh -Q kex | grep -E "mlkem|sntrup"
ssh -G host.example.com | grep -E "^(kexalgorithms|hostkeyalgorithms|pubkeyacceptedalgorithms) "
ssh-keyscan -t rsa,ecdsa,ed25519 host.example.com 2>/dev/null | ssh-keygen -lf -
```

### DNS, DKIM, and DNSSEC
```bash
# Check DNSSEC DS/DNSKEY records
dig +short DNSKEY example.com
dig +short DS example.com

# Check DKIM public key algorithm and bit length for known selectors
dig +short TXT selector1._domainkey.example.com
```

### Cloud & Identity (Read-Only CLI Queries)
Run only if read-only credentials/profiles are already configured in the environment:
```bash
# AWS (read-only)
aws acm list-certificates --output json
aws kms list-keys --output json
aws elbv2 describe-listeners --output json

# GCP (read-only)
gcloud kms keys list --location=global --keyring=<keyring> --format=json
gcloud compute ssl-policies list --format=json

# Azure (read-only)
az keyvault key list --vault-name <vault> --output json
```

## 4. Building `coverage-ledger.json`

Every unit discovered gets a stable `unit_id` (e.g., `repo:billing-api`, `system:edge-tls`, `deps:npm`, `vendor:email-provider`):
- `status: "audited"` — fully examined within the chosen path (`worklist` or `thorough`).
- `status: "partial"` — partially examined (must explain what was skipped and why in `reason`).
- `status: "blocked"` — credentials, repo access, or network reachability unavailable (must state what access is needed in `reason`).
- `status: "out_of_scope"` — excluded by user request or `strategy.md` (must state why in `reason`).

Validate before reporting:
```bash
node <skill-dir>/scripts/validate-coverage-ledger.cjs <output-dir>/coverage-ledger.json
```
