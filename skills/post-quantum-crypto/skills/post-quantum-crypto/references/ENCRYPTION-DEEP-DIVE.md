# Applied Encryption & Post-Quantum Engineering Deep Dive

Use this reference during **Guidance**, **Audit**, and **Remediation** modes to evaluate not only *which* cryptographic algorithms are present, but *how* encryption, key derivation, authentication, and post-quantum primitives fail in real production systems. Migrating RSA to ML-KEM while leaving AES-GCM nonce reuse, ECB mode, broken KDFs, or unvalidated key deserialization in place still results in total compromise.

---

## 1. Quantum Threat Physics: Shor vs. Grover (Accurate Security Margins)

| Cryptographic Class | Quantum Algorithm | Real-World Impact | Practical Guidance |
| --- | --- | --- | --- |
| **Factoring & Discrete Log** (RSA, DH, DSA, ElGamal) | **Shor's algorithm** | Polynomial-time break. Larger keys (RSA-4096, DH-4096) add negligible quantum resistance. | **Migrate to FIPS 203/204/205** (or hybrid equivalents). Never treat RSA-4096 as a quantum fix. |
| **Elliptic Curves** (ECDH, ECDSA, Ed25519/448, X25519/448) | **Shor's algorithm (ECDLP)** | Polynomial-time break (actually requires *fewer* logical qubits than RSA-2048). | **Migrate to FIPS 203/204/205** (or hybrid equivalents). P-384/P-521 are still `vulnerable`. |
| **Symmetric Ciphers & AEAD** (AES, ChaCha20) | **Grover's algorithm** | Quadratic speedup ($O(\sqrt{N})$), bounded in practice by NIST `MAXDEPTH` serial circuit-depth limits (Grover does not parallelize cleanly). Idealized security halves: AES-128 → 64-bit, AES-256 → 128-bit. | **Prefer AES-256 / ChaCha20-Poly1305** for long-lived data and CNSA 2.0. Flag AES-128 on long-lived/regulated workloads as `symmetric_review`. |
| **Cryptographic Hashes** (SHA-2, SHA-3, BLAKE2/3) | **Grover (preimage) / BHT & CNS (collision)** | Preimage drops from $2^n$ to $2^{n/2}$; collision resistance in quantum-RAM models can approach $2^{n/3}$, though realistic classical-memory models stay near $2^{n/2}$ (SHA-256 ≈ 128-bit). | **Prefer SHA-384, SHA-512, or SHA3-384/512** for CNSA 2.0 and long-term signatures/KDFs. SHA-256 remains practical for short/medium-term general integrity; **MD5 and SHA-1 are classically broken**. |

---

## 2. Exact NIST PQC Parameter Sizes & CSOR OID Reference

Post-quantum keys, ciphertexts, and signatures are **orders of magnitude larger** than ECC. Always check wire budgets, protocol MTUs, HTTP/JWT header limits, and database column widths before migrating.

### FIPS 203 — ML-KEM (Key Encapsulation, 32-byte Shared Secret)

| Parameter Set | NIST Cat | Public Key | Secret Key (Expanded / Seed) | Ciphertext | CSOR OID |
| --- | :---: | ---: | ---: | ---: | --- |
| `ML-KEM-512` | 1 | 800 B | 1,632 B / 64 B | 768 B | `2.16.840.1.101.3.4.4.1` |
| `ML-KEM-768` *(default)* | 3 | 1,184 B | 2,400 B / 64 B | 1,088 B | `2.16.840.1.101.3.4.4.2` |
| `ML-KEM-1024` *(CNSA 2.0)* | 5 | 1,568 B | 3,168 B / 64 B | 1,568 B | `2.16.840.1.101.3.4.4.3` |
| *Compare: `X25519`* | *0* | *32 B* | *32 B* | *32 B* | `1.3.101.110` |
| *Compare: `X25519MLKEM768` (RFC 10024)* | *3* | *1,216 B* | *2,432 B* | *1,120 B* | *(TLS group `0x11EC`)* |

### FIPS 204 — ML-DSA (General-Purpose Digital Signatures)

| Parameter Set | NIST Cat | Public Key | Secret Key (Expanded / Seed) | Signature | Pure CSOR OID | HashML-DSA OID |
| --- | :---: | ---: | ---: | ---: | --- | --- |
| `ML-DSA-44` | 2 | 1,312 B | 2,560 B / 32 B | 2,420 B | `2.16.840.1.101.3.4.3.17` | `.32` |
| `ML-DSA-65` *(default)* | 3 | 1,952 B | 4,032 B / 32 B | 3,309 B | `2.16.840.1.101.3.4.3.18` | `.33` |
| `ML-DSA-87` *(CNSA 2.0)* | 5 | 2,592 B | 4,896 B / 32 B | 4,627 B | `2.16.840.1.101.3.4.3.19` | `.34` |
| *Compare: `Ed25519`* | *0* | *32 B* | *32 B* | *64 B* | `1.3.101.112` | — |
| *Compare: `RSA-2048`* | *0* | *~294 B (SPKI)* | *~1,192 B* | *256 B* | `1.2.840.113549.1.1.1` | — |

### FIPS 205 — SLH-DSA (Stateless Hash-Based Signatures)

Key and signature byte lengths are identical for `SHA2` and `SHAKE` variants (`s` = small signature / slower sign; `f` = fast sign / larger signature):

| Parameter Set | NIST Cat | Public Key | Secret Key | Signature | `SHA2` OID | `SHAKE` OID |
| --- | :---: | ---: | ---: | ---: | --- | --- |
| `SLH-DSA-*-128s` | 1 | 32 B | 64 B | 7,856 B | `2.16.840.1.101.3.4.3.20` | `.26` |
| `SLH-DSA-*-128f` | 1 | 32 B | 64 B | 17,088 B | `2.16.840.1.101.3.4.3.21` | `.27` |
| `SLH-DSA-*-192s` | 3 | 48 B | 96 B | 16,224 B | `2.16.840.1.101.3.4.3.22` | `.28` |
| `SLH-DSA-*-192f` | 3 | 48 B | 96 B | 35,664 B | `2.16.840.1.101.3.4.3.23` | `.29` |
| `SLH-DSA-*-256s` | 5 | 64 B | 128 B | 29,792 B | `2.16.840.1.101.3.4.3.24` | `.30` |
| `SLH-DSA-*-256f` | 5 | 64 B | 128 B | 49,856 B | `2.16.840.1.101.3.4.3.25` | `.31` |

### Standards in Development (Track for Crypto-Agility, Not Immediate Drop-In)

- **HQC (Hamming Quasi-Cyclic):** Selected by NIST in March 2025 as a code-based backup KEM to diversify away from lattice assumptions (ML-KEM). FIPS specification in development.
- **FIPS 206 — FN-DSA (Falcon-based):** Compact lattice signatures (~666 B for FN-DSA-512, ~1,280 B for FN-DSA-1024), suited for bandwidth-constrained protocols (DNSSEC, embedded). Requires tricky constant-time floating-point arithmetic; FIPS specification in development.

---

## 3. Infrastructure, Wire-Overhead, and Schema Sizing Hazards

1. **TLS 1.3 `ClientHello` Fragmentation & Middlebox Blackholing:**
   - Classical `ClientHello` (~300–500 B) fits in a single TCP segment (MSS ~1,460 B on 1,500 B Ethernet MTU).
   - Adding an `X25519MLKEM768` key share (+1,216 B) pushes `ClientHello` to **~1,550–1,900 B**, spanning **two TCP packets**.
   - Broken firewalls, legacy DPI middleboxes, or naive TLS parsers that assume `ClientHello` arrives in a single `recv()` call can stall or reset connections. Always test hybrid TLS through actual edge load balancers, WAFs, and corporate proxies before global rollout.
2. **UDP Protocols (QUIC & IKEv2/IPsec):**
   - Oversized UDP datagrams trigger IP fragmentation, which many internet routers drop silently (PMTUD black holes).
   - For **IKEv2** with **RFC 9370** (multiple key exchanges), explicitly enable **IKEv2 fragmentation (RFC 7383)** and validate tunnel MTU / TCP MSS clamping.
   - For **WireGuard**, native Noise `IKpsk1` has fixed-size UDP packets; use **Rosenpass** out-of-band to continuously rotate a post-quantum `PresharedKey` into WireGuard without bloating WireGuard's handshake.
3. **X.509 Certificate Chain Explosion:**
   - A 3-cert ML-DSA-65 chain (leaf + intermediate + root) adds ~15–20 KB to the TLS handshake, pushing `ServerHello`/certificate flights across multiple TCP congestion windows.
   - Track **RFC 9881** (ML-DSA in X.509), **IETF LAMPS Composite Signatures**, and **Merkle Tree Certificates (MTCs)** for high-volume web PKI.
4. **Database, Header, and Token Truncation:**
   - Audit schemas and HTTP limits before enabling PQC signatures:
     - An `ML-DSA-65` JWT signature is ~4,412 Base64URL characters (vs. 86 chars for `ES256`), easily exceeding **4 KB cookie limits** or **8 KB default nginx/proxy `Authorization` header buffers**.
     - Audit DB columns like `public_key VARCHAR(512)` or `signature VARCHAR(1024)` — ML-DSA-65 requires ≥2,700+ chars (Base64) for public keys and ≥4,500+ chars for signatures; SLH-DSA signatures reach up to 67 KB Base64.

---

## 4. PQC-Specific Implementation Pitfalls

### ML-KEM (FIPS 203 & NIST SP 800-227)
- **Seed vs. Expanded Key Trap:** An ML-KEM private key is generated from a **64-byte seed `(d, z)`** via a one-way expansion to 1,632–3,168 bytes. You **cannot** recover the seed from an expanded key. Store and back up the **seed** (or seed + expanded key) so keys remain portable across HSMs, PKCS#11 v3.2, and RFC key formats.
- **Validation & Implicit Rejection (SP 800-227):** Implementations must perform FIPS 203 encapsulation-key modulus checks and decapsulation **implicit rejection** (returning a pseudorandom key derived from `z` on invalid ciphertext) in **constant time** — branching on decapsulation failure creates devastating CCA oracles.
- **Hybrid KEM Combiner Pitfall:** Never combine classical + PQC shared secrets via raw XOR or bare `SHA-256(ss_classical || ss_pq)` without binding public keys and ciphertexts. Use standardized combiners:
  - In TLS 1.3: **RFC 10024** (`X25519MLKEM768` binds via TLS 1.3 transcript hash).
  - Outside TLS (general-purpose encryption / KMS / HPKE): **X-Wing** (`draft-connolly-cfrg-xwing-kem`) or **NIST SP 800-56C** KDF incorporating ciphertext and public-key context.
- **Deprecated Pre-Standard Drafts:** `X25519Kyber768Draft00`, `Kyber768` (Round 3), and `Dilithium3` (Round 3) are **wire-incompatible** with finalized FIPS 203/204 and RFC 10024. Flag them as `pre_standard_pqc_draft` and migrate to finalized FIPS 203/204 names.

### ML-DSA (FIPS 204)
- **Seed vs. Expanded Key:** Preserve the **32-byte seed `ξ`** for portable key backup and interoperability.
- **Hedged vs. Deterministic Signing:** Prefer **hedged signing** (FIPS 204 default, mixing fresh RNG entropy with deterministic derivation). Pure deterministic mode increases vulnerability to fault injection and Differential Power Analysis (DPA) on embedded/HSM targets.
- **Context Strings (`ctx`) & `External-μ` vs. `HashML-DSA`:**
  - Always bind an explicit domain-separation `ctx` string (up to 255 bytes) when signing across multi-purpose protocols to prevent cross-protocol replay.
  - Do **not** confuse **`External-μ`** (pre-computing the 64-byte FIPS 204 message representative $\mu = \text{SHAKE256}(tr \| 0x00 \| |ctx| \| ctx \| M)$ outside an HSM for pure ML-DSA) with **`HashML-DSA`** (distinct OIDs `.32`–`.34` with explicit pre-hash domain prefix `0x01`). Mixing them breaks verification and fails ACVP/FIPS validation.

### Stateful Hash-Based Signatures — LMS / XMSS (NIST SP 800-208)
- **Catastrophic State Reuse:** LMS and XMSS rely on one-time signature (OTS) leaves indexed by a strictly monotonic counter. **Signing two different messages with the same index completely exposes the private key** and enables arbitrary forgery.
- **Forbidden Deployment Patterns:** NEVER deploy LMS/XMSS keys in:
  - Virtual machines with snapshot/restore capabilities,
  - Ephemeral containers or auto-scaling / active-active signing clusters,
  - Standard filesystem or cloud-volume backups that can roll back counter state.
- **Required Architecture:** Single-tenant FIPS 140-3 HSM with crash-safe, hardware-enforced monotonic non-volatile state (or choose stateless **ML-DSA** / **SLH-DSA** instead!).

---

## 5. Applied Classical Encryption Failure Modes (Audit Alongside PQC)

A system with hybrid TLS 1.3 is still critically broken if its application-layer encryption misuses AEADs, KDFs, or tokens. Flag these during Areas A, B, and C:

### Symmetric Ciphers & Modes
- **Immediately Broken / Disallowed:**
  - **ECB mode** (`AES-*-ECB`): Deterministic per-block encryption leaks plaintext structure and enables block-reordering attacks.
  - **Unauthenticated CBC / CTR / OFB / CFB:** Vulnerable to **padding oracle attacks** (CBC) and trivial **ciphertext bit-flipping** (CTR/CBC). Always replace with an AEAD cipher (or Encrypt-then-MAC only for legacy interoperability).
  - **Legacy ciphers & hashes:** **DES, 3DES** (64-bit block / Sweet32 birthday collision at 32 GB), **RC4** (statistical biases), **Blowfish** (64-bit block), **MD5** (trivial collisions), **SHA-1** (practical chosen-prefix collisions).

### AEAD Selection & Nonce Hygiene
| AEAD Cipher | Nonce Size | Random Nonce Limit per Key | Misuse Behavior | Best Fit |
| --- | :---: | :---: | --- | --- |
| **AES-256-GCM** | 96-bit (12 B) | **$2^{32}$ msgs** (NIST SP 800-38D birthday bound) | **Catastrophic:** single reuse leaks $P_1 \oplus P_2$ AND exposes GHASH auth key (arbitrary forgery). | Hardware AES-NI + strict monotonic counter, TLS/SSH sessions, or per-object KMS DEKs. |
| **AES-256-GCM-SIV** (RFC 8452) | 96-bit (12 B) | High (misuse-resistant) | **Graceful:** reuse only reveals whether two plaintexts are identical; no XOR leak, no auth break. | Hardware AES-NI + stateless microservices/serverless sharing a key where counter sync is hard. |
| **XChaCha20-Poly1305** | 192-bit (24 B) | Virtually unlimited random nonces ($2^{64}+$ safely) | Standard AEAD on reuse, but 192-bit random collision probability is negligible. | Application-layer encryption, mobile/edge, environments without AES-NI, stateless random nonces. |
| **ChaCha20-Poly1305** (RFC 8439) | 96-bit (12 B) | **$2^{32}$ msgs** random (use counter) | **Catastrophic** on nonce reuse (Poly1305 one-time key recovery). | TLS 1.3 / SSH / WireGuard (strict packet sequence counters). |

- **Never hardcode static IVs/nonces** (e.g., `Buffer.alloc(12, 0)`, `iv = b"\x00"*12`) with a reused key.
- **Enforce Key Commitment & AAD Context Binding:** Standard AES-GCM and ChaCha20-Poly1305 are **not** inherently key-committing ("invisible salamanders" — one ciphertext can occasionally decrypt cleanly under two different keys in multi-recipient or password-encrypted schemes). Always bind contextual metadata (`tenant_id`, `key_id`, `purpose`, `schema_version`, `record_id`) into **Associated Data (AAD)**, and for untrusted-key-selection protocols (e.g., password-encrypted vaults or key-commitment-sensitive envelopes), include an explicit key-commitment tag (derived via HKDF) or use a committing AEAD construction.

### Envelope Encryption & Key Hierarchy
- **Architecture:** Generate a fresh random 256-bit **DEK** per object/record (or bounded shard), encrypt payload with AEAD + AAD, and wrap the DEK under a KMS/HSM **KEK**. Store `{ version, alg, key_id, encrypted_dek, nonce, ciphertext, tag }` together.
- **Single-Party Rule:** If one organization/service both encrypts and decrypts data via Cloud KMS, use **symmetric AES-256 KMS keys** (`SYMMETRIC_DEFAULT` in AWS KMS, `GOOGLE_SYMMETRIC_ENCRYPTION` in GCP KMS) instead of asymmetric RSA KMS keys — it eliminates Shor's algorithm exposure immediately, is faster, cheaper, and FIPS 140-3 validated.
- **Cross-Boundary Rule:** Only use asymmetric wrapping when untrusted/external senders must encrypt using a public key without decrypt capability — there, migrate to **hybrid KEM (`X-Wing` or `ML-KEM-768 + X25519`) + HKDF + `AES-256-GCM`**.

### Key Derivation Functions (KDFs) & Password Hashing
- **Low-Entropy Passwords / Passphrases (Slow, Memory-Hard):**
  - **Primary:** **Argon2id** (RFC 9106 / OWASP recommended — memory-hard + side-channel resistant; e.g., ≥19 MiB–64 MiB RAM, `t>=2`, `p=1`, 16-byte random salt).
  - **Acceptable fallback:** **scrypt** or **bcrypt** (note 72-byte password truncation in bcrypt).
  - **FIPS-constrained fallback:** **PBKDF2-HMAC-SHA256 / SHA512** (NIST SP 800-132, ≥600,000 iterations for SHA-256 per OWASP).
  - **Broken:** Raw SHA-256/SHA-512/MD5/SHA-1 password hashes, unsalted hashes, or PBKDF2 with `<100,000` iterations.
- **High-Entropy Secrets (Fast Key Extraction & Expansion):**
  - Use **HKDF** (RFC 5869 / NIST SP 800-56C) with explicit salt and unique domain-separated `info` labels (`"v1:dek-encrypt"`, `"v1:audit-mac"`) for **strict key separation**. Never reuse one raw secret for both encryption and MAC/signing, and never construct MACs via raw `SHA-256(key || message)` (vulnerable to length-extension attacks on SHA-256/SHA-512).
- **Randomness:** Never use non-cryptographic PRNGs (`Math.random()`, `random.random()`, `rand()`, `math/rand`) for keys, nonces, IVs, salts, or tokens. Use CSPRNGs (`crypto.randomBytes`, `crypto/rand`, `secrets.token_bytes`, `OsRng`).

### JWT, OIDC, and Token Verification Footguns
- **`alg: none` bypass** or trusting the JWT header's `alg` without an explicit server-side algorithm allowlist.
- **Algorithm confusion (RS256 → HS256):** Passing an RSA public key PEM into a verifier that allows symmetric `HS256` lets an attacker sign valid tokens using the public key as the HMAC secret. Always pin allowed algorithms strictly (`algorithms: ['RS256']`, never mixing symmetric and asymmetric).
- **Unpinned `jku` / `x5u` / `jwk` headers:** Verifiers must never fetch untrusted URLs or embedded public keys from token headers.
- **Missing `kid` / Single-Key Pinning:** Blocks zero-downtime rotation and blocks dual-signing migration to `ML-DSA`.

---

## 6. Crypto-Agility Architecture Checklist

Build crypto-agility into every remediation so future algorithm transitions (ML-KEM → HQC, ML-DSA → FN-DSA/SLH-DSA) become configuration changes rather than code rewrites:

1. **Versioned Ciphertext & Token Envelopes:** Prefix or wrap every stored ciphertext/signature with an explicit `{ version, alg, kid }` header.
2. **Decoupled Algorithm Configuration:** Remove hardcoded curve lists (`CurvePreferences`, `ecdhCurve`, `ssl_ecdh_curve`) and single-algorithm JWT verifiers; read allowlists from configuration.
3. **Dual-Verify / Dual-Sign Windows:** Support ≥2 concurrent verification keys (`kid` in JWKS, dual trust anchors in PKI/code signing) before rotating signers.
4. **Automated Short-Lived Credentials:** Shorter certificate and key lifetimes (ACME / cert-manager / SPIFFE-SPIRE / Workload Identity) compress migration windows from years to days.
5. **Continuous CBOM Generation:** Regenerate `cbom.json` in CI whenever dependencies, TLS policies, or KMS IaC change.
