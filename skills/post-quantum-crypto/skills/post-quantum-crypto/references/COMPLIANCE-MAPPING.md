# GRC & Compliance Control Mapping for Post-Quantum Cryptography

This reference maps post-quantum and applied encryption findings to federal, defense, and enterprise compliance frameworks, and connects directly to sibling tools in `open-ctrl-tools`.

## 1. NIST SP 800-53 Rev 5 Control Mapping

| Control | Title | PQC & Applied Cryptography Relevance |
| --- | --- | --- |
| **SC-13** | Cryptographic Protection | Primary control requiring FIPS 140-3 validated / NSA-approved cryptography; tracks transition from RSA/ECC/DH to FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA), plus elimination of broken symmetric/hash primitives (ECB, 3DES, RC4, MD5, SHA-1) |
| **SC-12** | Cryptographic Key Establishment and Management | Key generation, distribution, rotation, crypto-agility, dual-key/hybrid rollover, SP 800-227 KEM hygiene, SP 800-56C KDFs, seed vs. expanded key backup, and hardware monotonic state for LMS/XMSS |
| **SC-8** | Transmission Confidentiality and Integrity | TLS 1.3 hybrid key exchange (`X25519MLKEM768` per RFC 10024), SSH (`mlkem768x25519-sha256`), IPsec/IKEv2 (RFC 9370), WireGuard+Rosenpass protection against HNDL |
| **SC-23** | Session Authenticity | Protection of authenticated sessions, mTLS handshakes, certificate chain validation (no `InsecureSkipVerify`), and server/client authentication keys |
| **SC-28** | Protection of Information at Rest | Asymmetric envelope encryption, KMS wrapping keys, AEAD nonce hygiene (SP 800-38D), encrypted backups, sealed archives subject to HNDL |
| **IA-5** | Authenticator Management | X.509 PKI certificates (RFC 9881), OIDC/SAML/JWT signing keys, SSH host/user keys, password hashing (`Argon2id` / SP 800-132 `PBKDF2`), hardware authenticators |
| **SI-7** | Software, Firmware, and Information Integrity | Code signing, container signing, release provenance, firmware/update signature verification (`ML-DSA`, `SLH-DSA`, `LMS/XMSS`) |
| **CM-6** | Configuration Settings | Hardened TLS/SSH/proxy/KMS configurations preventing classical-only downgrades, weak cipher fallback, or deprecated pre-standard drafts (`X25519Kyber768Draft00`) |
| **RA-3** | Risk Assessment | HNDL exposure analysis, data lifetime evaluation, blast radius modeling, threat profile prioritization |
| **SR-3 / SR-6** | Supply Chain Controls / Supplier Assessments | Third-party cryptographic libraries, SaaS vendor PQC roadmaps, vendor questionnaires, CycloneDX 1.6/1.7 CBOM tracking |
| **PM-31** | Continuous Monitoring Strategy | Ongoing CBOM refreshes and re-audits as PQC standards and CMVP FIPS 140-3 validations evolve |

## 2. NIST CSF 2.0 Mapping

| Subcategory | Focus | Audit Deliverable Mapping |
| --- | --- | --- |
| **ID.AM-02** | Inventories of software, services, and systems | `cbom.json` (CycloneDX 1.6/1.7) + `coverage-ledger.json` |
| **ID.RA-01** | Vulnerabilities in assets are identified and documented | `findings.json` + `REPORT.md` |
| **PR.AA-01** | Identities and credentials are managed | Asymmetric signing keys, certificates, JWT/SAML/SSH, password hashing findings |
| **PR.DS-01** | Confidentiality, integrity, and availability of data-at-rest | Asymmetric envelope/KMS encryption and AEAD/symmetric-at-rest findings |
| **PR.DS-02** | Confidentiality, integrity, and availability of data-in-transit | TLS/SSH/VPN key exchange findings |
| **GV.SC-03** | Cybersecurity supply chain risk management integrated | `VENDOR-STATUS.md` + `questionnaires/` + dependency findings |

## 3. FedRAMP, FIPS 140-3, ACVP, and NIST CMVP Verification

### Post-FIPS 140-2 Era (Critical 2026 Milestone)
- **FIPS 140-2 Sunset (September 21, 2026):** All remaining FIPS 140-2 certificates moved to the **Historical List** on September 22, 2026. **FIPS 140-3 is now the sole active CMVP standard** for new federal and FedRAMP procurements and authorizations.
- **ACVP vs. CMVP:** Passing **ACVP** (Automated Cryptographic Validation Protocol) algorithm testing for ML-KEM / ML-DSA verifies mathematical correctness, but regulated workloads require an active **CMVP FIPS 140-3 module certificate** listing those approved algorithms/hybrids.
- **Early FIPS 140-3 PQC Modules:** Initial FIPS 140-3 certificates covering PQC primitives (e.g., AWS-LC, Go Cryptographic Module, select HSMs) have begun issuing, but ecosystem-wide module coverage lags upstream library releases.

### Mandatory CMVP Verification Workflow for Regulated Systems
When auditing or planning remediation for a FedRAMP / FISMA / DoD / NSS system:
1. Verify whether the target cryptographic module (OpenSSL FIPS provider, AWS-LC FIPS, Go Cryptographic Module, Bouncy Castle FIPS, Windows CNG/SymCrypt, HSM firmware) holds an active **NIST CMVP FIPS 140-3** certificate covering `ML-KEM` / `ML-DSA` / `SLH-DSA` or approved hybrid key establishment (`SP 800-56C` / `SP 800-227`).
2. Within `open-ctrl-tools`, use sibling tools to verify live CMVP certificate posture before recommending a module switch:
   - `tools/cmvp-tui` — interactive terminal lookup for NIST CMVP validated modules.
   - `tools/nist-cmvp-api` — self-hosted NIST CMVP static JSON mirror & agent skill.
3. For findings where `compliance.cmvp_check_needed` is `true`, document both:
   - Whether hybrid/PQC is technically available in the library/runtime today, and
   - Whether an active **FIPS 140-3** validated module version exists yet (if not, track the CMVP status in `migration.blockers` and `NEEDS-VALIDATION.md` for POA&M tracking).

## 4. Federal & Defense PQC Timelines (Updated Late 2026)

| Mandate / Standard | Scope | Key Milestones & Deadlines |
| --- | --- | --- |
| **FIPS 140-2 Sunset** | Federal & FedRAMP modules | **September 21, 2026** — FIPS 140-2 modules transitioned to Historical; FIPS 140-3 required for new procurements |
| **NSA CNSA 2.0** | National Security Systems (NSS) & DIB | **January 1, 2027** acquisition gate (newly acquired NSS must comply); software/firmware exclusive **2030**; web/cloud/TLS transition through **2033**. Requires **`ML-KEM-1024`**, **`ML-DSA-87`**, **`LMS/XMSS`**, **`AES-256`**, **`SHA-384/512`** inside **FIPS 140-3** modules |
| **NIST IR 8547 (Final, Oct 27, 2026)** | U.S. Federal & industry guidance | Mandatory TLS 1.3 support by **January 2030**; federal HVA/high-impact targets **Dec 31, 2030** (key establishment) and **Dec 31, 2031** (digital signatures); classical quantum-vulnerable public-key algorithms **deprecated after 2030** and **disallowed after 2035** |
| **OMB M-23-02 / NSM-10 / EO 14144** | Federal Civilian Executive Branch (FCEB) | Annual cryptographic inventories (prioritizing HNDL / HVAs), PQC migration budgeting, and hybrid/TLS 1.3 adoption |
| **NIST SP 800-227 / SP 800-56C / SP 800-38D / SP 800-132** | Cryptographic engineering standards | KEM deployment rules (2025), hybrid KDF derivation, AES-GCM $2^{32}$ random-nonce limits, and FIPS password-based KDF requirements |

## 5. POA&M & Audit Evidence Readiness

Each finding in `findings.json` maps cleanly to a FedRAMP / RMF Plan of Action and Milestones (POA&M) entry:
- **Weakness ID:** `fingerprint`
- **Controls:** `compliance.nist_800_53`
- **Risk Rating:** `severity.level` + `blast_radius.reach` + `asset.classical_flaw` (when applicable)
- **Detection Source:** `evidence_level` + `evidence[]`
- **Milestone / Remediation:** `migration.target`, `migration.steps`, `migration.stopgap`, `migration.blockers`
- **Machine-Readable Inventory:** `cbom.json` (CycloneDX 1.6 / 1.7)
