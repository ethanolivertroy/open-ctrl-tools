# Post-Quantum Readiness Briefing Memo

- **To:** Engineering, Security, and Compliance Leadership
- **From:** Post-Quantum Audit Run `<run-id>`
- **Date:** `<YYYY-MM-DD>`
- **Scope:** `<org-or-repo>`

## Bottom Line

Write 2–3 plain-English sentences explaining:
- Where data confidentiality is exposed today to harvest-now-decrypt-later interception.
- Which long-lived trust anchors or signing keys carry the widest blast radius.
- What can be fixed right away via code/config PRs versus what depends on vendors or FIPS 140-3/CMVP updates.

## Priority Decisions Needed

1. Approve PR remediation scope (`REMEDIATION-PLAN.md` Section 1).
2. Assign owners for operational key/certificate transitions (`REMEDIATION-PLAN.md` Section 2).
3. Approve outreach for vendor PQC questionnaires (`questionnaires/`).

## Compliance & Audit Posture

- **Machine-Readable CBOM:** `cbom.json` (CycloneDX 1.6) ready for customer, FedRAMP, and OMB M-23-02 evidence requests.
- **Key NIST 800-53 Controls Affected:** `SC-13`, `SC-12`, `SC-8`, `SC-28`, `IA-5`, `SR-3`.
- **Confidence & Gaps:** Clearly distinguish live-verified observations from code-only and stated findings; reference `NEEDS-VALIDATION.md` for open unknowns.
