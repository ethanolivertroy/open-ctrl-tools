# Post-Quantum Cryptography Remediation Plan

- **Target:** `<org-or-repo>`
- **Run ID:** `<run-id>`
- **Generated:** `<YYYY-MM-DD>`

## Remediation Decision

Choose one option to begin Remediation mode:
1. **Remediate all code-fixable items** listed in Section 1 (one focused PR per work item).
2. **Remediate selected items only** (reply with item IDs, e.g., `WI-01, WI-02`).
3. **Audit only — no code changes for now.**

*(Note: Pull requests are never auto-merged. Key rotations, production changes, and vendor emails always remain human-owned tasks in Section 2.)*

## Section 1: Code & Configuration Work Items (PR-Deliverable)

### `WI-01`: `<Short Work Item Title>`
- **Linked Findings:** `<fingerprint-1>`
- **Severity / Effort:** `<high|medium|low>` / `<small|medium|large>`
- **Compliance Controls:** `<SC-8, SC-13, ...>`
- **Target State:** `<e.g., X25519MLKEM768 enabled in TLS 1.3>`
- **Baseline Verification (Rule 1):** `<How to test unchanged behavior first>`
- **Implementation Steps:**
  1. `<Step 1>`
  2. `<Step 2>`
- **Verification Plan:** `<Unit/integration/interop checks>`
- **Rollback Plan:** `<Exact revert procedure>`

## Section 2: Human-Owned Operational & Vendor Tasks

| Task ID | Linked Finding | Owner Role | Action Required | Prerequisite / Blocker |
| --- | --- | --- | --- | --- |
| `OP-01` | `<fingerprint>` | Infrastructure / Security Eng | Rotate production KMS / CA keys after dual-key support deploys | PR `WI-01` merged |
| `VN-01` | `<fingerprint>` | Vendor Management / GRC | Send `questionnaires/<vendor>.md` and track PQC timeline | Draft questionnaire reviewed |
