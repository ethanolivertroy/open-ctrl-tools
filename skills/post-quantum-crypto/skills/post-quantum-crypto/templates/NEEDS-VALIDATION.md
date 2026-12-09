# Items Requiring Validation

Every item below has `verdict: "needs_validation"` in `findings.json`. None are claimed as confirmed live vulnerabilities; each requires an owner with access to confirm or close it.

| Provisional Band | Fingerprint | Scope | What Is Unknown | Validation Steps | Owner |
| --- | --- | --- | --- | --- | --- |
| `high` | `<fingerprint>` | `<scope>` | `<e.g., Live TLS key exchange at external CDN edge>` | `<Run openssl s_client -groups X25519MLKEM768 ...>` | `<Platform / SecOps>` |
