# Algorithms, Risk Classification, and Migration Targets

Use this reference to classify cryptographic assets, assign severity bands, evaluate blast radius, identify applied classical flaws, and select valid post-quantum migration targets. For deep engineering mechanics (exact byte sizes, CSOR OIDs, AEAD nonce reuse, KDFs, seed vs. expanded keys, LMS/XMSS state hazards, MTU fragmentation), consult [ENCRYPTION-DEEP-DIVE.md](ENCRYPTION-DEEP-DIVE.md). When installed runtime documentation or newer official standards supersede a detail here, follow the primary source and cite it in `evidence`.

## 1. Scope of Quantum-Vulnerable Cryptography & Current Standards Landscape

Shor's algorithm breaks public-key cryptography rooted in integer factorization (RSA) and discrete logarithms over finite fields (DH, DSA, ElGamal) or elliptic curves (ECDH, ECDSA, EdDSA, X25519, X448). Larger classical key sizes (e.g., RSA-4096 or P-521) do **not** provide post-quantum protection and remain `vulnerable`.

### Finalized NIST & IETF Post-Quantum Standards
- **FIPS 203 — ML-KEM** (August 2024): Module-Lattice-Based Key-Encapsulation Mechanism replacing RSA key transport, ECDH, X25519, and finite-field DH. Parameter sets: `ML-KEM-512` (Cat 1), **`ML-KEM-768` (Cat 3, recommended default)**, `ML-KEM-1024` (Cat 5, CNSA 2.0).
- **FIPS 204 — ML-DSA** (August 2024): Module-Lattice-Based Digital Signature Algorithm replacing RSA, ECDSA, and EdDSA signatures. Parameter sets: `ML-DSA-44` (Cat 2), **`ML-DSA-65` (Cat 3, recommended default)**, `ML-DSA-87` (Cat 5, CNSA 2.0).
- **FIPS 205 — SLH-DSA** (August 2024): Stateless Hash-Based Digital Signature Algorithm (12 `SHA2`/`SHAKE` parameter sets across Cat 1/3/5, `s`/`f` tradeoffs) providing a conservative non-lattice signature backup for root CAs and release/firmware signing.
- **NIST SP 800-227** (September 2025): *Recommendations for Key-Encapsulation Mechanisms* — operational companion to FIPS 203 covering input validation, implicit rejection, seed handling, and safe KEM deployment.
- **NIST SP 800-208** (October 2020): Stateful hash-based signatures (`LMS` / `XMSS`) for specialized firmware/code signing **only** inside hardware-enforced monotonic-counter HSMs (state reuse is catastrophic).
- **NIST IR 8547** (**Finalized October 27, 2026**): *Transition to Post-Quantum Cryptography Standards* — deprecates classical quantum-vulnerable public-key algorithms after **2030** and disallows them after **2035**; targets **December 31, 2030** (key establishment) and **December 31, 2031** (digital signatures) for federal High-Value Assets (HVAs) and high-impact systems, with mandatory TLS 1.3 support by **January 2030**.
- **IETF RFC 10024** (August 2026): Standardizes TLS 1.3 hybrid key exchange groups **`X25519MLKEM768`**, **`SecP256r1MLKEM768`**, and **`SecP384r1MLKEM1024`**.
- **IETF RFC 9881**: X.509 certificate and CRL algorithm identifiers for **ML-DSA** (LAMPS working group; composite signatures and Merkle Tree Certificates in follow-on tracks).
- **IETF RFC 9370**: Multiple key exchanges in IKEv2/IPsec (pair with RFC 7383 IKEv2 fragmentation).
- **X-Wing (`draft-connolly-cfrg-xwing-kem`)**: General-purpose hybrid KEM combining `X25519` + `ML-KEM-768` for non-TLS protocols, KMS, and envelope encryption.

### Standards in Development (Backup Diversity)
- **HQC (Hamming Quasi-Cyclic):** Selected by NIST in March 2025 as a code-based backup KEM to ML-KEM; FIPS standard in development.
- **FIPS 206 — FN-DSA (Falcon-based):** Compact lattice signatures in development for size-constrained protocols.

### Deprecated / Wire-Incompatible Pre-Standard PQC Drafts
- **`X25519Kyber768Draft00`**, Round-3 **Kyber512/768/1024**, and Round-3 **Dilithium2/3/5** are **wire-incompatible** with finalized FIPS 203/204 and RFC 10024. Never mark them `post_quantum`; record `classical_flaw: "pre_standard_pqc_draft"` and migrate to finalized standards.

---

## 2. Quantum Status Taxonomy

| `quantum_status` | Families | Meaning |
| --- | --- | --- |
| `vulnerable` | `RSA`, `ECDSA`, `ECDH`, `EdDSA`, `X25519`, `X448`, `DH`, `DSA`, `ElGamal` | Classical public-key cryptography broken by Shor's algorithm regardless of key size |
| `hybrid` | `hybrid` | Combines classical + finalized PQC so security holds if either remains unbroken (e.g., `X25519MLKEM768`, `SecP256r1MLKEM768`, `SecP384r1MLKEM1024`, `X-Wing`, `mlkem768x25519-sha256`) |
| `post_quantum` | `ML-KEM`, `ML-DSA`, `SLH-DSA`, `LMS-XMSS`, `HQC`, `FN-DSA` | Pure NIST-standardized post-quantum algorithm |
| `symmetric_review` | `symmetric`, `hash`, `other` | Below 128-bit post-quantum (Grover) margin (`AES-128` for long-term/CNSA 2.0 secrets) **or** classically flawed (`ECB`, unauthenticated `CBC`, `3DES`, `RC4`, `MD5`, `SHA-1`, static GCM nonce, weak KDF/PBKDF2) |
| `not_affected` | `symmetric`, `hash` | Properly used `AES-256-GCM`, `AES-256-GCM-SIV`, `XChaCha20-Poly1305`, `SHA-256/384/512`, `SHA3-256/384/512`, `HMAC-SHA-256+`, `HKDF`, `Argon2id` |
| `unknown` | any | Algorithm not yet confirmed; permitted only on `needs_validation` records |

**Separate operations in one protocol.** A TLS connection uses at least two distinct public-key operations: key exchange (confidentiality / HNDL) and server certificate verification (signature / authentication). Record them separately because their risk profiles and migration timelines differ.

---

## 3. Cryptographic Functions & HNDL Exposure

| `function` | Examples | Harvest-Now-Decrypt-Later (`harvest_now_decrypt_later`) |
| --- | --- | --- |
| `key_exchange` | TLS 1.2/1.3, SSH, IKEv2/IPsec, WireGuard, Noise, QUIC | **`yes`** if traffic traverses public, partner, or observable networks |
| `public_key_encryption` | RSA-OAEP, RSA-PKCS1v15, ECIES, JWE (`RSA-OAEP-*`, `ECDH-ES`), PGP, S/MIME, `age` | **`yes`** if ciphertext can be intercepted or stored externally |
| `encryption_at_rest` | Asymmetric KMS envelope wrapping, sealed backups, client-side encrypted blobs | **`yes`** if ciphertext leaves tightly controlled boundaries (cloud storage, backups, third parties) |
| `signature` | X.509 certificates, JWT (`RS*`/`PS*`/`ES*`/`EdDSA`), SAML, code/container/firmware signing, webhooks, DNSSEC, DKIM | **`not_applicable`** — recorded signatures do not expose confidentiality; risk is forgery once broken |
| `symmetric_encryption`, `hash`, `mac` | AES-GCM, AES-GCM-SIV, XChaCha20-Poly1305, AES-CBC/ECB, HMAC, SHA-2/3 | **`not_applicable`** (unless paired with a `classical_flaw` exposing immediate plaintext/forgery risk) |
| `kdf`, `password_hashing` | Argon2id, scrypt, bcrypt, PBKDF2, HKDF | **`not_applicable`** (flag weak password hashing / broken key derivation via `symmetric_review` + `classical_flaw: "weak_kdf"`) |

### Data & Key Lifetimes
- `ephemeral` — minutes to days (short-lived OAuth access tokens, ephemeral session auth)
- `short` — under 1 year (automated ACME TLS leaf certificates, quarterly signing keys)
- `medium` — 1 to 10 years (standard compliance retention, customer records, intermediate CAs)
- `long` — 10+ years (regulated health/financial/federal records, root CAs, hardware/firmware trust anchors)
- `unknown` — retention or rotation period not found in evidence

---

## 4. Severity Bands (Default `accelerated` Threat Profile)

Keep the `high` band small and disciplined. Every confirmed finding receives one band and a one-sentence `severity.rationale` naming the matching rule.

### `high`
- Classical-only `key_exchange`, `public_key_encryption`, or `encryption_at_rest` protecting primary product traffic or long/medium-lived confidential data in the default configuration.
- Secrets encrypted solely to a classical public key over a channel without additional PQC/hybrid transport protection in the default configuration.
- Long-lived signing keys or trust anchors pinned/distributed to many relying parties (root CAs, firmware/update signing keys, widely pinned OIDC/SAML keys) in generally available features.
- **Immediate classical cryptographic breaks** in default paths: disabled TLS certificate verification (`InsecureSkipVerify: true` / `rejectUnauthorized: false`), JWT `alg: none` / RS256-HS256 confusion, `AES-ECB` / unauthenticated `CBC` on sensitive data, static AES-GCM nonce reuse, `MD5`/`SHA-1` signatures or password hashes, or LMS/XMSS stateful keys deployed outside hardware monotonic counters.

### `medium`
- Any `high` confidentiality case that requires a non-default configuration, optional component, or specific deployment mode.
- Transport that prefers hybrid PQC by default but allows classical fallback; classical-only key exchange on secondary/internal links (database, cache, queue, mail relay, outbound service calls).
- Signatures, certificates, and credentials trusted for months to years that relying parties can rotate in place (JWKS endpoints, automated ACME leaf certs, intermediate signing keys).
- Verification of software downloads, package updates, or third-party supply chain signatures.
- Legacy weaker classical keys still active alongside a stronger default (e.g., RSA-1024, TLS 1.2 without TLS 1.3), `AES-128` on long-lived/CNSA 2.0 data, weak `PBKDF2` iterations, or deprecated pre-standard PQC drafts (`X25519Kyber768Draft00`).

### `low`
- Short-lived authentication and signatures (session cookies, short-lived JWT access tokens, ephemeral handshake authentication, individual developer SSH keys).
- Missing PQC opt-in flag, or a non-default configuration knob that disables hybrid negotiation.
- Offline key-generation utility commands or build-time checksum helpers.

### `informational`
- Already migrated to `hybrid` or `post_quantum` (finalized NIST/IETF standards) or verified `not_affected` strong symmetric cryptography (recorded to prove coverage and populate the CBOM).

---

## 5. Blast Radius Escalation

Evaluate what fails if a key or algorithm is compromised (`blast_radius.reach`):

- `single_system` — compromise affects one service or boundary; no band change.
- `multiple_systems` — compromise breaks trust across several services; raises `low` -> `medium`.
- `organization_wide` — master root CA, SSO/IdP signing root, shared KMS master wrapping key, or org-wide CI/CD release signing key; raises `low` -> `medium` and `medium` -> `high`.
- `unknown` — does not raise severity; create a `needs_validation` item to verify blast radius.

When blast radius raises a band, set `severity.raised_by_blast_radius: true` and explain both the base band and reach in `severity.rationale`.

---

## 6. Threat Profiles

- **`accelerated` (default):** Treats high-blast-radius, long-lived signing trust anchors in the `high` band alongside HNDL confidentiality exposures.
- **`harvest-first`:** Prioritizes confidentiality exposures (`key_exchange`, `public_key_encryption`, `encryption_at_rest`) over signatures by lowering `high` signature findings to `medium` (recording `base_level: "high"` and `adjusted_by_threat_profile: true`). Switch deterministically via `scripts/apply-threat-profile.cjs`.

---

## 7. Key Size & Stopgap Rules

- Always record `asset.key_bits` on confirmed `vulnerable` findings (`2048`, `3072`, `4096` for RSA/DH/DSA; `256`, `384`, `521` for elliptic curves; `null` if unknown).
- **Never list a classical-only upgrade as `migration.target`.** `validate-findings.cjs` rejects classical-only targets like `["RSA-4096"]` or `["ECDSA P-384"]`.
- If a PQC/hybrid target is temporarily blocked by ecosystem support and moving off weak classical keys (e.g., RSA-1024 -> RSA-3072) is a sensible interim step, record the real PQC/hybrid target in `migration.target` and document the interim step in `migration.stopgap`.
- Optional tie-break: pass `--smaller-keys-first` to `merge-findings.cjs` to sort smaller classical key sizes ahead of larger ones within the same severity band.

---

## 8. Ecosystem & Runtime PQC Readiness Matrix (2026)

| Platform / Runtime | Minimum Version for Native PQC | Key Capabilities |
| --- | --- | --- |
| **OpenSSL** | **3.5 LTS** | Native `ML-KEM`, `ML-DSA`, `SLH-DSA`, TLS 1.3 `X25519MLKEM768` by default (no `liboqs` provider required) |
| **Go** | **1.24 / 1.25+** | `crypto/mlkem` stdlib; `crypto/tls` negotiates `X25519MLKEM768` by default unless `CurvePreferences` overrides it |
| **OpenSSH** | **9.9+ (10.0+ default)** | `mlkem768x25519-sha256` default in 10.0+; `WarnWeakCrypto` (10.1+) flags classical-only fallback |
| **Node.js** | **24.7+** | Native `ML-KEM` & `ML-DSA` in `node:crypto` and Web Crypto API; OpenSSL 3.5+ enables TLS hybrid groups |
| **Java (JDK)** | **24+** | JEP 496 (`ML-KEM`) and JEP 497 (`ML-DSA`) in core JDK (`KEM`, `KeyPairGenerator`, `keytool`) |
| **.NET** | **10+** | First-class `MLKem`, `MLDsa`, `SlhDsa`, `CompositeMLDsa` in `System.Security.Cryptography` (OpenSSL 3.5+ / Windows CNG) |
| **Python (`cryptography`)** | **pyca/cryptography (PQC releases)** | Native `ML-KEM` and `ML-DSA`; TLS hybrid support tracks linked OpenSSL 3.5+ |
| **Rust (`rustls`)** | **0.23+ with `aws-lc-rs`** | `prefer-post-quantum` enables `X25519MLKEM768`; RustCrypto `ml-kem` / `ml-dsa` crates for app-layer primitives |
| **Envoy / HAProxy / nginx** | **BoringSSL / OpenSSL 3.5+** | Hybrid TLS 1.3 `X25519MLKEM768` out of the box when linked against OpenSSL 3.5+ or current BoringSSL |
| **AWS KMS** | **GA** | Native `ML-KEM-512/768/1024`, `ML-DSA` in FIPS 140-3 Level 3 HSMs; hybrid PQ TLS on KMS endpoints |
| **Google Cloud KMS** | **GA** | Native `ML-DSA`, `SLH-DSA`, `ML-KEM-768/1024`, and `X-Wing` hybrid KEM |
| **Azure Key Vault / SymCrypt** | **Phased (2026–2027)** | Hybrid ML-KEM in SymCrypt/front-end TLS; track Key Vault/Managed HSM native PQC GA milestones |

---

## 9. Migration Target Quick Reference

| Current Use | Primary Target | Notes |
| --- | --- | --- |
| TLS 1.3 key exchange | `X25519MLKEM768` (or `SecP256r1MLKEM768` / `SecP384r1MLKEM1024` for NIST-curve/FIPS profiles) | RFC 10024; test `ClientHello` fragmentation through edge middleboxes |
| SSH key exchange | `mlkem768x25519-sha256` (fallback `sntrup761x25519-sha512`) | OpenSSH 10.0+ default; enable `WarnWeakCrypto` on 10.1+ |
| VPN (IPsec / WireGuard) | IKEv2 **RFC 9370** + `ML-KEM-768/1024` (with RFC 7383 fragmentation); **WireGuard + Rosenpass** | Verify path MTU before enabling UDP hybrid exchanges |
| Asymmetric envelope / data encryption | `X-Wing` (`X25519` + `ML-KEM-768`) + `HKDF` + `AES-256-GCM` — or symmetric KMS `AES-256-GCM` | Single-party internal encryption should move straight to symmetric AES-256 KMS |
| X.509 / PKI / CA signing | `ML-DSA-65` / `ML-DSA-87` (RFC 9881) or LAMPS Composite; `SLH-DSA` for offline roots | Audit cert chain size and DB/header column widths |
| JWT / OIDC / webhook signing | `ML-DSA-65` (IETF JOSE PQC) or symmetric `HMAC-SHA-256/384` for first-party internal services | Enforce `kid` multi-key JWKS and strict `algorithms` allowlists immediately |
| Code / container / firmware signing | `ML-DSA-65/87`, `SLH-DSA`, or `LMS/XMSS` (SP 800-208, hardware HSM monotonic state only) | Dual-sign during verifier rollout |
| Symmetric / AEAD / Hash / KDF | `AES-256-GCM` / `AES-256-GCM-SIV` / `XChaCha20-Poly1305`, `SHA-384/512`, `HKDF`, `Argon2id` | Eliminate ECB, unauthenticated CBC, static GCM nonces, MD5, SHA-1, weak PBKDF2 |

## Primary Sources

- NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA) — August 2024
- NIST SP 800-227 (Recommendations for Key-Encapsulation Mechanisms) — September 2025
- NIST IR 8547 (Transition to Post-Quantum Cryptography Standards) — finalized October 27, 2026
- NIST SP 800-208 (LMS/XMSS), SP 800-56C (KDFs), SP 800-38D (AES-GCM), SP 800-132 (PBKDF2)
- NSA Commercial National Security Algorithm Suite 2.0 (CNSA 2.0) — January 1, 2027 acquisition gate
- IETF RFC 10024 (TLS 1.3 Hybrid ML-KEM, August 2026), RFC 9881 (ML-DSA in X.509), RFC 9370 (IKEv2), RFC 9106 (Argon2), RFC 8452 (AES-GCM-SIV)
- OWASP CycloneDX 1.6 / 1.7 CBOM Specification
