# Default Audit Worklist (Areas A–G)

Use this fixed worklist for the default audit path. It ensures systematic coverage across a repository and its surrounding runtime, infrastructure, and dependencies without relying solely on keyword grep.

## Execution Topology

- **With subagents (recommended for medium/large repos):** One lead agent runs the first-pass scan, builds the ownership map, assigns Areas A–F to helpers (one area per helper, or balanced module slices across A/B/C), runs Area G itself, then merges, runs the gap pass, validates, and renders deliverables.
- **Single session:** Work sequentially through Areas A → B → C → D → E → F → G, writing structured findings and updating `coverage-ledger.json` as each area completes.

## Step 0: Build the Ownership Map

1. Run the bundled static scanner and certificate/key inspector:
   ```bash
   node <skill-dir>/scripts/scan-crypto.cjs <repo-path> --format markdown
   node <skill-dir>/scripts/check-certs.cjs <repo-path> --format markdown
   ```
2. List every top-level module/directory with cryptographic hits plus any directory whose name indicates auth, crypto, TLS, PKI, deploy, VPN, or IaC even if the scanner returned zero hits (defaults often hide cryptography).
3. Review the scanner's detected **runtime version pins** (`Dockerfile`, `go.mod`, `package.json`, `.nvmrc`, `Cargo.toml`, `.csproj`) and **cryptographic dependencies**.
4. Partition first-party modules cleanly across Areas A, B, and C so every module has exactly one owner. Never drop Areas D, E, or F.

## The Seven Audit Areas

### Area A — Keys, Key Generation, Symmetric/AEAD, KDFs, and Signing (First-Party Code)
Inspect every key pair, symmetric cipher, KDF, and signing path:
- Asymmetric algorithm, curve/modulus (`key_bits`), and padding/parameters (flag legacy `RSA-PKCS1v15`).
- Private key storage location (KMS, HSM, env var, file path, secret manager) — **never copy key material**; for PQC keys check **seed vs. expanded key** preservation.
- Key rotation & crypto-agility: can ≥2 public keys be valid concurrently (`kid`/JWKS)? Are versioned envelopes used?
- **Applied classical encryption checks** ([ENCRYPTION-DEEP-DIVE.md](ENCRYPTION-DEEP-DIVE.md)):
  - Flag `AES-ECB`, unauthenticated `CBC`/`CTR`, `3DES`, `RC4`, `MD5`, `SHA-1`.
  - Check AEAD nonce generation (flag static IVs or unbounded random 96-bit AES-GCM nonces without key rotation; verify AAD context binding).
  - Check KDFs & password hashing (`Argon2id` / `scrypt` / high-iteration `PBKDF2` for passwords; `HKDF` with `info` separation for high-entropy secrets; flag `Math.random()` / non-CSPRNG use).
  - For stateful `LMS`/`XMSS`, verify strict single-tenant HSM monotonic state enforcement.

### Area B — Protocols, Identity, and Application Features (First-Party Code)
Walk each owned module directly (not by keyword alone):
- Authentication & federation: JWT/JWS/JWE (`algorithms` allowlist, no `alg: none` or RS256/HS256 confusion, pinned JWKS), OIDC, SAML XML-DSig, WebAuthn/FIDO2, API signing, webhook verification, mTLS client auth.
- Data protection features: envelope encryption (KEK/DEK hierarchy; ask if single-party asymmetric wrapping can move directly to symmetric AES-256 KMS), sealed secrets, PGP/GPG, S/MIME, signed exports, offline license verification.
- **PQC sizing checks:** Inspect DB schemas, cookie usage, and HTTP header size limits where keys, certs, or signatures are stored or transmitted.
- Record each cryptographic role separately (e.g., token issuer vs. verifier, encryption vs. signature) and note legacy/compatibility branches.

### Area C — Transport, Listeners, Proxies, VPNs, and Network Clients (First-Party Code & Config)
Inspect every inbound listener and outbound network client:
- Reverse proxies & gateways: nginx (`ssl_protocols`, `ssl_ecdh_curve`, `ssl_conf_command Groups`), HAProxy (`ssl-default-bind-curves`), Envoy/Istio (`ecdh_curves`, `tls_params`), Caddy, Apache, Ingress controllers, API gateways.
- Application TLS configs: Go `tls.Config` (`CurvePreferences` override trap!, `MinVersion`), Node `tls.createSecureContext` (`ecdhCurve` override trap!), Python `ssl.SSLContext`, Java `SSLContext`, Rust `rustls` (`prefer-post-quantum`).
- SSH servers and clients: `sshd_config` (`KexAlgorithms`, `HostKeyAlgorithms`, `PubkeyAcceptedAlgorithms`, `WarnWeakCrypto`), CI deploy SSH keys, Git over SSH.
- VPNs: IPsec/IKEv2 (RFC 9370 + RFC 7383 fragmentation), WireGuard (+ Rosenpass PSK rotation).
- Secondary links: database TLS, Redis/cache TLS, Kafka/queue TLS, LDAP/AD, SMTP/STARTTLS, internal gRPC/mTLS.
- Flag any certificate verification bypass (`InsecureSkipVerify: true`, `rejectUnauthorized: false`), plaintext fallback, or deprecated pre-standard PQC drafts (`X25519Kyber768Draft00`).

### Area D — Dependencies, Cryptographic Libraries, and Runtimes
Inspect lockfiles, manifests, Dockerfiles, and runtime pins:
- Runtime versions (`go.mod`, `.nvmrc`, `Dockerfile`, `.python-version`, `.csproj`, OpenSSL/BoringSSL/AWS-LC version) — verify default TLS 1.3 hybrid and native PQC API readiness (e.g., OpenSSL 3.5+, Go 1.24+, Node 24.7+, Java 24+, .NET 10+, OpenSSH 10.0+).
- Direct crypto/auth/KMS libraries (`jsonwebtoken`, `jose`, `cryptography`, `golang.org/x/crypto`, `bouncycastle`, `rustls`, `aws-lc-rs`, `ssh2`, `paramiko`, `openpgp`, `xml-crypto`, `@aws-sdk/client-kms`, `@google-cloud/kms`, `@azure/keyvault-keys`).
- Check whether pinned versions block PQC/hybrid migration or lack active FIPS 140-3 CMVP validation for regulated workloads.

### Area E — Build, Release, CI/CD, Containers, and IaC
Inspect `.github/workflows/`, CI pipelines, Terraform/OpenTofu, CloudFormation, Kubernetes/Helm, Dockerfiles, and release scripts:
- Cloud KMS keys (`aws_kms_key` `RSA_*`/`ECC_*` vs. `SYMMETRIC_DEFAULT` or `ML_KEM`/`ML_DSA`, `google_kms_crypto_key`, `azurerm_key_vault_key`).
- Certificate automation (`aws_acm_certificate`, `aws_acmpca_*`, `cert-manager.io` `Certificate`/`Issuer` `privateKey.algorithm`).
- Load balancer TLS policies (`ELBSecurityPolicy-*`, CloudFront security policies, GCP SSL policies).
- Artifact & commit signing (Cosign/Sigstore, GPG release signing, GitHub Actions OIDC tokens, package registries, SBOM attestations).

### Area F — Cloud Infrastructure, Corporate Systems, and Vendors
When organizational infrastructure or vendors are in scope, follow [DISCOVERY.md](DISCOVERY.md):
- Cloud edge/CDN, DNSSEC, email auth (DKIM/DMARC/MTA-STS), VPN/WireGuard/IPsec, internal PKI.
- Corporate IdP (Okta, Entra ID, Google Workspace), MDM/SCEP, code hosting, secrets vaults.
- External SaaS/infrastructure vendors touching confidential data or signing trust boundaries — check public docs/trust centers first; generate questionnaires under `questionnaires/` for unknowns without auto-sending.

### Area G — Runtime Behavior & Read-Only Live Observation (Lead Agent)
- Run `node <skill-dir>/scripts/inspect-crypto-runtime.cjs --format json` to inspect local OpenSSL, Node, Go, SSH, Python, Java, and .NET PQC capabilities (`live: false`).
- If live observation is enabled, run bounded, read-only probes (`DISCOVERY.md`) against in-scope public endpoints, DNS/DKIM records, and read-only cloud/IdP APIs. Label observed results `evidence_level: "live"`.

## Helper Note Format (When Delegating)

Keep helper outputs concise and factual (no severities, no speculation):
- Location (`file:line` or resource ID)
- Algorithm, parameters, key size, and any `classical_flaw` as written
- Cryptographic function & purpose
- `on_by_default` (true/false + enabling flag/condition)
- Data/key lifetime & who pins or trusts the key
- Any PQC/hybrid support observed (distinguish finalized FIPS 203/204/205 & RFC 10024 from pre-standard drafts)
- Tag every item `READ` (directly inspected) or `INFERRED` (requires lead verification)

## Deduplication & Merging Rules

1. **One record per distinct cryptographic fact.** Two locations belong in the **same** finding (as multiple entries in `evidence[]`) unless they differ in scope, cryptographic role/function, deciding code/config, or severity.
2. **Group runtime defaults.** Outbound HTTPS clients that all inherit the same unmodified runtime TLS default form one record listing the destinations, rather than N duplicate records.
3. **Test every record before ranking:** Does this record state a distinct cryptographic fact not already captured? If not, merge its `evidence[]` into the owning record and remove the duplicate.
4. Run `scripts/merge-findings.cjs --enrich-compliance` to combine unit outputs deterministically.

## Mandatory Gap Pass

Before generating prose reports:
1. Confirm every module from Step 0 appears either in `findings.json` or as an explicit exclusion in `coverage-ledger.json`.
2. Re-open the exact cited file and line for the top 10 findings and every `high`/`medium` finding that came from an `INFERRED` observation.
3. Audit every negative claim ("no RSA used", "no TLS downgrade possible") — verify it rests on an explicit search pattern and named files read; otherwise change wording to `"not found in <examined paths>"`.
4. Run `validate-coverage-ledger.cjs`, `validate-findings.cjs`, `export-cbom.cjs`, and `render-report.cjs`. Fix every error before finishing.
