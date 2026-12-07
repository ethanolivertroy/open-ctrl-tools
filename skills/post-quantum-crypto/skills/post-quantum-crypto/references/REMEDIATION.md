# Remediation Workflow and Migration Playbooks

Follow this guide when operating in **Remediation mode** after the user selects work items from `REMEDIATION-PLAN.md` (or asks for a scoped cryptographic migration PR). Always cross-check [ENCRYPTION-DEEP-DIVE.md](ENCRYPTION-DEEP-DIVE.md) for wire sizes, nonce hygiene, seed storage, and network MTU hazards before editing code or configs.

## 1. Strict Boundaries

- **Agent-owned (PR-delivered):** Source code changes, TLS/SSH/proxy/VPN configuration files, IaC templates (Terraform, Kubernetes/cert-manager, CloudFormation), dependency upgrades, CI pipeline signing config, DB schema migrations for PQC artifact sizes, and automated test coverage.
- **Human-owned (task handoff only):** Merging pull requests, generating/rotating/deleting/disabling production keys or certificates, applying production infrastructure changes, updating external DNS/IdP consoles, and sending questionnaires to vendors.

## 2. Four Mandatory Fix Rules

Apply these four rules to every work item before writing a single line of code:

1. **Test the unchanged baseline first.** Run `scripts/inspect-crypto-runtime.cjs` and existing tests to verify whether the target runtime/configuration already satisfies the requirement on every supported runtime version. **If the requirement is already met, make no code change and document the passing evidence.** Propose optional hardening separately as a reviewer note—never bundle unasked changes.
2. **Change only what the work item specifies.** Keep each PR tightly scoped to one remediation item (or one tightly coupled file set) for clean review and rollback.
3. **Test beyond the happy path.** Verify classical-only peer interoperability during hybrid rollout, test non-default algorithm configs, verify dual-key verification during rotation, test invalid ciphertext/signature rejection, and ensure TLS 1.2 / `alg: none` / classical downgrade paths cannot silently bypass policy.
4. **Apply everywhere the mechanism is configured.** Update all listeners, clients, Helm values, Terraform modules, Envoy/nginx overlays, and staging/prod config templates controlling the same cryptographic setting.

## 3. Pre-Flight Network MTU & Schema Sizing Checklist

Before rolling out hybrid TLS, VPNs, or PQC signatures:
- **TCP/TLS `ClientHello` (~1,550–1,900 B with `X25519MLKEM768`):** Verify edge WAFs, load balancers, and corporate inspection proxies handle multi-packet `ClientHello` cleanly (RFC 10024).
- **UDP (QUIC / IKEv2):** Verify Path MTU Discovery and enable **IKEv2 fragmentation (RFC 7383)** when deploying **RFC 9370** hybrid key exchanges.
- **HTTP Headers & Cookies:** An `ML-DSA-65` JWT signature is ~4.4 KB Base64URL — verify reverse proxy header buffers (e.g., nginx `large_client_header_buffers`) and avoid stuffing ML-DSA JWTs into 4 KB browser cookies.
- **Database Columns:** Widen fixed-width columns storing public keys (`≥2,700` chars Base64 for ML-DSA-65 / `≥1,600` for ML-KEM-768) and signatures (`≥4,500` chars for ML-DSA-65; `TEXT` for SLH-DSA).

## 4. Protocol & Platform Migration Recipes

### TLS 1.3 Hybrid Key Exchange (RFC 10024: `X25519MLKEM768`)
- **nginx (OpenSSL 3.5+):**
  ```nginx
  ssl_protocols TLSv1.3;
  ssl_conf_command Groups X25519MLKEM768:SecP256r1MLKEM768:X25519:prime256v1;
  ```
  *(If TLS 1.2 fallback is still required for legacy clients, document the fallback and restrict ciphers to ECDHE + AEAD.)*
- **HAProxy (OpenSSL 3.5+):**
  ```haproxy
  global
      ssl-default-bind-options ssl-min-ver TLSv1.3
      ssl-default-bind-curves X25519MLKEM768:X25519:P-256
      ssl-default-server-curves X25519MLKEM768:X25519:P-256
  ```
- **Envoy / Istio (BoringSSL):** Ensure Envoy builds include BoringSSL ML-KEM support and remove any explicit classical-only `ecdh_curves` override (`X25519:P-256`) in `CommonTlsContext.tls_params`, or explicitly list `X25519MLKEM768:X25519:P-256`.
- **Go (`crypto/tls`, Go 1.24+):** Go 1.24+ negotiates `tls.X25519MLKEM768` by default when `CurvePreferences` is unset. **Audit for explicit `CurvePreferences`** pinning classical-only curves (`tls.X25519`, `tls.CurveP256`) and either remove the override or prepend `tls.X25519MLKEM768`.
- **Node.js (v24.7+ / OpenSSL 3.5+):** Verify `process.versions.openssl` via `scripts/inspect-crypto-runtime.cjs`. Remove classical-only `ecdhCurve` overrides in `https.createServer` / `tls.createSecureContext`. For app-layer primitives, Node 24.7+ exposes native `ML-KEM` and `ML-DSA` via `node:crypto` and `globalThis.crypto.subtle`.
- **Rust (`rustls` + `aws-lc-rs`):** Enable the `prefer-post-quantum` Cargo feature on `rustls` with the `aws-lc-rs` crypto provider so TLS 1.3 negotiates `X25519MLKEM768` by default.
- **Java 24+ (JEP 496 / JEP 497):** Use native `KEM.getInstance("ML-KEM")`, `KeyPairGenerator.getInstance("ML-KEM-768")`, and `Signature.getInstance("ML-DSA")` (plus `keytool` PQC support) without third-party providers.
- **.NET 10+:** Use native `System.Security.Cryptography` types (`MLKem`, `MLDsa`, `SlhDsa`, `CompositeMLDsa`) backed by OpenSSL 3.5+ (Linux) or Windows CNG.
- **Python (`pyca/cryptography`):** Upgrade to current `cryptography` wheels bundled with OpenSSL 3.5+ for native `ML-KEM`/`ML-DSA` and hybrid TLS support.
- **Cloud Load Balancers / CDNs:** Upgrade AWS ALB/NLB/CloudFront, GCP Cloud Load Balancing, Azure Front Door/App Gateway, or Cloudflare TLS policies to current hybrid PQC-enabled profiles (verify exact policy names against live provider docs before editing IaC).

### SSH Hybrid Key Exchange (`mlkem768x25519-sha256`)
- **OpenSSH 9.9 / 10.0+ (`sshd_config` & `ssh_config`):**
  ```text
  KexAlgorithms mlkem768x25519-sha256,sntrup761x25519-sha512,curve25519-sha256
  ```
  - OpenSSH 10.0+ makes `mlkem768x25519-sha256` the default; audit configs for explicit classical-only `KexAlgorithms` overrides that accidentally disable it!
  - On OpenSSH 10.1+, check `WarnWeakCrypto` to surface classical-only fallbacks in logs.
  - Always validate syntax with `sshd -t -f <file>` before committing.

### VPNs: IPsec/IKEv2 and WireGuard
- **IPsec / IKEv2 (strongSwan, enterprise gateways):** Implement **RFC 9370** additional key exchanges (`ML-KEM-768` / `ML-KEM-1024`) paired with classical ECDH, and explicitly enable **RFC 7383 IKEv2 fragmentation** to prevent UDP PMTUD drops.
- **WireGuard:** Pair WireGuard with **Rosenpass** to continuously negotiate post-quantum symmetric keys out-of-band and inject them into WireGuard's `PresharedKey` without altering WireGuard's fixed packet sizes.

### Asymmetric Envelope Encryption & Cloud KMS
- **First ask:** Does this workflow actually require asymmetric public-key encryption?
  - **Single-party / internal encryption** (same org/service encrypts and decrypts backups, exports, or secrets): migrate AWS KMS `RSA_2048` → **`SYMMETRIC_DEFAULT` (`AES-256-GCM`)** (or GCP `GOOGLE_SYMMETRIC_ENCRYPTION`). This eliminates Shor exposure immediately with full FIPS 140-3 validation.
  - **Cross-boundary public-key encryption** (untrusted/external senders encrypting to a public key): migrate to **hybrid KEM (`X-Wing` or `ML-KEM-768` + `X25519`) + `HKDF-SHA-256/384` + `AES-256-GCM`**, using versioned envelopes (`v1:rsa-oaep` vs. `v2:xwing-aes256gcm`) so historical ciphertexts remain decryptable until re-encrypted.
  - **Cloud KMS Native PQC:**
    - **AWS KMS:** Supports native `ML-KEM-512/768/1024` and `ML-DSA` in FIPS 140-3 Level 3 HSMs; configure AWS SDKs for hybrid PQ TLS to KMS endpoints.
    - **Google Cloud KMS:** GA support for `ML-DSA`, `SLH-DSA`, `ML-KEM-768/1024`, and `X-Wing`.
    - **Azure Key Vault / Managed HSM:** Track phased native `ML-KEM`/`ML-DSA` availability alongside SymCrypt updates.
  - **Seed Preservation:** When generating ML-KEM or ML-DSA keys in software or HSMs, preserve the 64-byte (ML-KEM) / 32-byte (ML-DSA) seed for backup and portability.

### Applied Classical Encryption Hardening (Fix Alongside PQC)
- **Replace broken modes/ciphers:** Migrate `AES-ECB`, unauthenticated `AES-CBC`/`CTR`, `3DES`, `RC4` → **`AES-256-GCM`** (strict counter or per-object KMS DEK), **`AES-256-GCM-SIV`** (stateless/nonce-misuse-resistant with AES-NI), or **`XChaCha20-Poly1305`** (192-bit random nonces, software/mobile).
- **Bind AAD context:** Pass `{ tenant_id, key_id, purpose, version }` as Associated Data (AAD) in every AEAD call to prevent cross-context replay and enforce key-binding discipline.
- **Upgrade password hashing & KDFs:** Replace raw hashes / weak PBKDF2 with **`Argon2id`** (RFC 9106) for passwords (or `PBKDF2-HMAC-SHA256` ≥600k iterations only where strict FIPS 140-3 mandates SP 800-132), and **`HKDF`** (RFC 5869 / SP 800-56C) with domain-separated `info` labels for sub-key derivation.
- **Replace weak PRNGs:** Replace `Math.random()` / `random.random()` / `math/rand` with OS CSPRNGs (`crypto.randomBytes`, `crypto/rand`, `secrets.token_bytes`, `OsRng`).

### JWT, OIDC, PKI, and Code/Firmware Signing
- **Internal first-party tokens:** Evaluate symmetric `HMAC-SHA-256`/`HMAC-SHA-384` with rotated KMS-backed secrets, or adopt `ML-DSA-65` as JOSE library support lands.
- **Federated tokens (OIDC/JWKS/SAML):** Enforce crypto-agility immediately:
  - Require explicit `algorithms` allowlists (never mix `HS*` and `RS*`/`ES*`; reject `alg: none`).
  - Support multiple concurrent `kid` keys in JWKS for zero-downtime rotation and future `ML-DSA` dual-signing.
- **X.509 PKI & Code/Firmware Signing:**
  - Track **RFC 9881** (`ML-DSA` in X.509) and LAMPS Composite Signatures; automate short-lived certs via ACME / `cert-manager`.
  - Use **hedged signing** (FIPS 204 default) and explicit `ctx` strings for ML-DSA; do not mix `External-μ` and `HashML-DSA`.
  - Dual-sign packages/containers/firmware during verifier migration. **Never deploy stateful `LMS`/`XMSS` outside single-tenant HSMs with hardware monotonic counters.**

## 5. PR Lifecycle & Re-Audit

For each approved work item:
1. Create a focused branch (`pqc/<short-item-id>`).
2. Run existing unit/integration tests and baseline runtime checks before editing (Rule 1).
3. Implement the minimal change plus targeted tests covering PQC/hybrid negotiation, backward compatibility, and negative/downgrade cases.
4. Open a pull request referencing the finding `fingerprint`, severity band, NIST 800-53 / CSF 2.0 controls, verification steps, MTU/schema impact check, and rollback plan.
5. Stay with the PR through CI failures, merge conflicts, and review comments.
6. **Never merge the PR yourself.** Once a human merges it (or after validating the branch), update `remediation_status` and `remediation_evidence` in `findings.json`, re-run `validate-findings.cjs`, regenerate `cbom.json`, and re-render reports with `render-report.cjs`.
