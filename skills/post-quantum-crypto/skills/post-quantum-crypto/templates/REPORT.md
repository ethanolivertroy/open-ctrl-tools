# Post-Quantum Cryptography Audit Report

- **Target:** `<org-or-repo>`
- **Run ID:** `<run-id>`
- **Date:** `<YYYY-MM-DD>`
- **Path / Threat Profile:** `<worklist | thorough>` / `<accelerated | harvest-first>`
- **Verification:** `<gap_pass | independent | self_review>`
- **Live Observation:** `<enabled | disabled>`

## Executive Summary

Summarize overall quantum-readiness posture in 3–5 concise bullets:
- Total confirmed findings (`high` / `medium` / `low` / `informational`) and `needs_validation` count.
- Top immediate HNDL (confidentiality) exposure.
- Top high-blast-radius signing/trust anchor exposure.
- Existing hybrid/PQC adoption already observed.
- Key compliance takeaways (NIST SP 800-53 `SC-13`/`SC-12`/`SC-8`, FIPS 140-3/CMVP constraints, CNSA 2.0 / NIST IR 8547).

## Ranked Findings Summary

| Rank | Severity | Verdict | Evidence | Algorithm (`key_bits`) | Function | HNDL | Blast Radius | NIST 800-53 | Fingerprint |
| ---: | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `high` | `confirmed` | `code` | `RSA-OAEP-256` (`2048`) | `encryption_at_rest` | `yes` | `single_system` | `SC-12, SC-13, SC-28` | `repo:app:encryption_at_rest:rsa-oaep` |

## Detailed Findings

For each confirmed finding (ordered by rank):
### `<Rank>. <Title>` (`<severity.level>`)
- **Fingerprint:** `<fingerprint>`
- **Asset:** `<asset.family>` / `<asset.algorithm>` (`key_bits: <N|null>`, `quantum_status: <status>`)
- **Evidence Level:** `<live | code | stated>` — cite exact `file:line` or read-only command
- **Exposure & Blast Radius:** HNDL=`<yes|no|not_applicable>`, data lifetime=`<lifetime>`, reach=`<reach>`
- **Compliance:** NIST 800-53 `<controls>` | CSF 2.0 `<subcategories>` | FIPS `<standards>`
- **Migration Target:** `<migration.target>` (`approach: <approach>`, `effort: <effort>`)
- **Stopgap (if applicable):** `<migration.stopgap.change>` — `<migration.stopgap.reason>`

## Coverage & Exclusions

Summarize `coverage-ledger.json` by area (`product`, `build_and_release`, `cloud_infrastructure`, `corporate_systems`, `vendors`). Explicitly list every `partial`, `blocked`, and `out_of_scope` unit with its reason.

## Assumptions & Limits

- List every assumption recorded in `run-metadata.json`.
- State clearly what was verified `live` versus `code`-only versus `stated`.
- Note any prompt-injection strings or unreachable systems encountered.
