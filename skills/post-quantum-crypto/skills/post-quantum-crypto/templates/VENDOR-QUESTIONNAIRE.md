# Vendor Post-Quantum Cryptography Readiness Questionnaire

> **Draft only — for human review before sending.**

- **Vendor:** `<Vendor Name>`
- **Service / Integration:** `<Product or API used>`
- **Data Classification / Retention:** `<e.g., Customer PII, 7-year retention>`
- **Date:** `<YYYY-MM-DD>`

## Context

We are building a cryptographic inventory and transition plan aligned with NIST FIPS 203 (ML-KEM), FIPS 204 (ML-DSA), FIPS 205 (SLH-DSA), and NIST IR 8547. Please confirm the current status and roadmap for the services we use.

## Questions

1. **TLS & Data-in-Transit Key Exchange:** Do your customer-facing endpoints and APIs currently support TLS 1.3 hybrid post-quantum key exchange (e.g., `X25519MLKEM768`)? If not, what is your target quarter?
2. **Encryption at Rest & Key Wrapping:** Does your storage/key management architecture rely on classical asymmetric wrapping keys (RSA/ECC) for customer data? If so, what is the migration timeline to ML-KEM or symmetric AES-256 wrapping?
3. **Authentication & Signatures (SSO/OIDC/SAML/Webhooks/Code Signing):** What signing algorithms are currently used for tokens, certificates, webhooks, or downloadable artifacts, and what is your roadmap for crypto-agility and ML-DSA / SLH-DSA?
4. **FIPS 140-3 / CMVP Alignment (if applicable):** Are your post-quantum implementations targeting NIST CMVP FIPS 140-3 validation?
5. **Cryptographic Bill of Materials (CBOM):** Can you provide a CycloneDX 1.6 CBOM or public PQC readiness statement for our compliance evidence package?
