# Post-Quantum & Applied Cryptography Agent Skill (`post-quantum-crypto`)

A self-contained [Agent Skills](https://agentskills.io) package and zero-dependency Node.js CLI toolkit for **post-quantum cryptography (PQC) and applied encryption auditing, CycloneDX 1.6/1.7 CBOM generation, NIST/FedRAMP/FIPS 140-3/CNSA 2.0 compliance mapping, and PR-driven cryptographic remediation**.

## What It Does

1. **Read-Only Audit Phase** — Inventories quantum-vulnerable public-key cryptography (`RSA`, `ECDSA`, `ECDH`, `EdDSA`, `X25519`, `X448`, `DH`, `DSA`, `ElGamal`) **and** applied classical encryption flaws (`AES-ECB`, unauthenticated `CBC`, static `AES-GCM` nonces, `3DES`/`RC4`, `MD5`/`SHA-1`, weak KDFs/PBKDF2, weak PRNGs, JWT `alg: none` / confusion, disabled TLS verification, deprecated pre-standard Kyber/Dilithium drafts) across source code, checked-in X.509 certificates & SSH public keys, runtime version pins, IaC, proxies/VPNs, dependencies, and read-only live endpoints.
2. **Applied Cryptography Depth** — Bundles [`ENCRYPTION-DEEP-DIVE.md`](./skills/post-quantum-crypto/references/ENCRYPTION-DEEP-DIVE.md) covering Shor vs. Grover security margins, exact FIPS 203/204/205 byte sizes and CSOR OIDs, TLS `ClientHello` / QUIC / IKEv2 MTU fragmentation, DB & HTTP header sizing, seed vs. expanded key traps, hedged vs. deterministic ML-DSA & `External-μ` vs. `HashML-DSA`, stateful LMS/XMSS state-reuse hazards, AEAD selection (`AES-256-GCM` vs. `AES-256-GCM-SIV` vs. `XChaCha20-Poly1305`), key commitment, Argon2id/HKDF, and crypto-agility patterns.
3. **Deterministic Validation, CBOM & Reporting** — Enforces JSON schemas and semantic rules (rejecting classical-only migration targets and pre-standard PQC drafts marked as finalized), exports deterministic **CycloneDX 1.6 or 1.7 CBOMs** with verified NIST CSOR OIDs, maps **NIST SP 800-53 Rev 5 / CSF 2.0 / FIPS 140-3 (post-Sept 2026 FIPS 140-2 sunset) / NIST IR 8547 (finalized Oct 2026) / CNSA 2.0 (Jan 2027 gate)**, and deterministically renders Markdown deliverables.
4. **Scoped PR Remediation Phase** — Executes user-selected code and configuration migrations via pull requests across nginx, HAProxy, Envoy/Istio, Go 1.24+, Node.js 24.7+, Rust (`rustls`/`aws-lc-rs`), Python (`cryptography`), Java 24, .NET 10, OpenSSH 10.0+, IKEv2 (RFC 9370), WireGuard + Rosenpass, and Cloud KMS — while keeping PR merges, production key rotations, live infra mutations, and vendor outreach strictly human-owned.

## Layout

```text
skills/post-quantum-crypto/
├── package.json
├── README.md
├── LICENSE
├── skills/post-quantum-crypto/
│   ├── SKILL.md                           # Main Agent Skill instructions
│   ├── references/
│   │   ├── ENCRYPTION-DEEP-DIVE.md        # Applied crypto, PQC sizes/OIDs, MTU, AEAD, KDF, pitfalls
│   │   ├── ALGORITHMS.md                  # FIPS 203/204/205, SP 800-227, HQC, FN-DSA, IR 8547, RFC 10024/9881/9370
│   │   ├── WORKLIST.md                    # Default 7-area audit worklist (A–G) & gap pass
│   │   ├── DISCOVERY.md                   # Five-area org scope map & read-only live probes
│   │   ├── REMEDIATION.md                 # Multi-language/protocol PR playbooks & MTU/schema checklist
│   │   ├── COMPLIANCE-MAPPING.md          # NIST 800-53, CSF 2.0, FedRAMP/FIPS 140-3 CMVP, CNSA 2.0
│   │   └── crypto-patterns.json           # Static scan patterns & 6-ecosystem dependencies
│   ├── schemas/
│   │   ├── findings-schema.json           # Canonical schema for findings.json
│   │   └── coverage-ledger-schema.json    # Canonical schema for coverage-ledger.json
│   ├── scripts/
│   │   ├── scan-crypto.cjs                # Static repo, runtime-pin & dependency scanner
│   │   ├── check-certs.cjs                # X.509 certificate & OpenSSH public key inspector
│   │   ├── inspect-crypto-runtime.cjs     # Local Node/OpenSSL/SSH/Go/Python/Java/.NET PQC probe
│   │   ├── merge-findings.cjs             # Deterministic deduplicator, compliance enricher & ranker
│   │   ├── apply-threat-profile.cjs       # Reversible accelerated <-> harvest-first profile switch
│   │   ├── validate-findings.cjs          # Schema & semantic validator for findings.json
│   │   ├── validate-coverage-ledger.cjs   # Schema & semantic validator for coverage-ledger.json
│   │   ├── export-cbom.cjs                # CycloneDX 1.6/1.7 CBOM generator with CSOR OIDs
│   │   ├── render-report.cjs              # Deterministic Markdown report & plan renderer
│   │   └── pqc-lib.cjs                    # Shared helpers, compliance rules & comparators
│   └── templates/                         # Markdown templates for audit reports & handoffs
├── examples/
│   ├── sample-target/                     # Synthetic app/config/IaC fixture for testing
│   └── sample-output/                     # Validated example audit deliverables & cbom.json
└── tests/                                 # Zero-dependency Node.js test suite
```

## Quick Start (CLI Scripts)

Requires **Node.js 18+** with zero external npm dependencies:

```bash
cd skills/post-quantum-crypto

# 1. Static scan (code, IaC, runtime version pins, dependencies)
node skills/post-quantum-crypto/scripts/scan-crypto.cjs examples/sample-target --format markdown

# 2. Inspect checked-in X.509 certificates and SSH public keys (private keys safely skipped)
node skills/post-quantum-crypto/scripts/check-certs.cjs examples/sample-target --format markdown

# 3. Inspect local runtime PQC capabilities (Node, OpenSSL 3.5+, OpenSSH, Go, Python, Java, .NET)
node skills/post-quantum-crypto/scripts/inspect-crypto-runtime.cjs --format markdown

# 4. Validate the example audit artifacts
node skills/post-quantum-crypto/scripts/validate-coverage-ledger.cjs examples/sample-output/coverage-ledger.json
node skills/post-quantum-crypto/scripts/validate-findings.cjs examples/sample-output/findings.json \
  --ledger examples/sample-output/coverage-ledger.json

# 5. Export a deterministic CycloneDX 1.6 or 1.7 CBOM
node skills/post-quantum-crypto/scripts/export-cbom.cjs examples/sample-output/findings.json \
  --target-name ledger-api-sample --spec-version 1.6

# 6. Render deterministic Markdown reports from validated findings
node skills/post-quantum-crypto/scripts/render-report.cjs examples/sample-output/findings.json \
  --ledger examples/sample-output/coverage-ledger.json \
  --metadata examples/sample-output/run-metadata.json

# 7. Switch threat profile without re-auditing
node skills/post-quantum-crypto/scripts/apply-threat-profile.cjs examples/sample-output/findings.json \
  --profile harvest-first
```

## Integration with `open-ctrl-tools`

For regulated FedRAMP / FISMA / DoD workloads where FIPS 140-3 module validation gates library upgrades (especially following the September 21, 2026 FIPS 140-2 sunset), pair this skill with:

- [`tools/cmvp-tui`](../../tools/cmvp-tui) — interactive terminal viewer for NIST CMVP validated modules.
- [`tools/nist-cmvp-api`](../../tools/nist-cmvp-api) — self-hosted NIST CMVP JSON API mirror and agent skill.

## Running Tests

```bash
npm test
```

## Limits

- Passing the schema and semantic validators confirms structural and logical consistency, not cryptographic certification.
- Source and configuration files express intent; live behavior can differ due to runtime defaults, load balancers, or out-of-tree certificates. Every finding is explicitly labeled `live`, `code`, or `stated`.
- Static regex scanning (`scan-crypto.cjs`) is a first-pass map builder only—it cannot detect algorithms selected purely by library defaults. Always execute the full worklist in `references/WORKLIST.md` and run `inspect-crypto-runtime.cjs` and `check-certs.cjs`.
- Standards, library PQC support, and NIST CMVP FIPS 140-3 validations evolve rapidly; always verify installed runtime versions and current upstream documentation.

## License

MIT License. See [`LICENSE`](./LICENSE). Built on the [Agent Skills](https://agentskills.io) standard, OWASP CycloneDX 1.6/1.7 CBOM, NIST FIPS 203/204/205, SP 800-227, and NIST IR 8547.
