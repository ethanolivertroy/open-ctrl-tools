# Local Crosswalk Overlays

Drop self-licensed crosswalk JSON files here as `src/data/local/crosswalks/<filename>.json`.

- **Gitignored:** every `*.json` file in this directory is ignored by git.
- **Auto-loaded:** [`src/data/crosswalk.ts`](../../crosswalk.ts) loads the recognized files below through `import.meta.glob('./local/crosswalks/*.json')`.
- **Used by assessments:** a loaded bridge file extends Crosswalk Auto-Fill on `/assess` beyond the built-in NIST SP 800-53 and NIST CSF 2.0 sources, for example to pre-fill a FedRAMP assessment from SOC 2, PCI DSS, ISO 27001, CIS, or CJIS.
- **Recognized filenames:**
  - `ccf-crosswalks.json`
  - `ccf-extended-crosswalks.json`
  - `hipaa-ccf-crosswalk.json`
  - `gdpr-ccf-crosswalk.json`
  - `nis2-ccf-crosswalk.json`
  - `ccpa-ccf-crosswalk.json`
  - `cjis-fedramp-crosswalk.json`
  - `soc2-crosswalk.json`
  - `ai-rmf-iso42001-crosswalk.json`
  - `ai-rmf-iso23894-crosswalk.json`
  - `aiuc-1-airmf-crosswalk.json`
  - `aiuc-1-owasp-llm-crosswalk.json`
- **Validation:** run `npm run validate:local`. The JSON key schema for each file is documented in the [`myctrl-local-standards` Agent Skill](../../../../../myctrl/skills/myctrl-local-standards/SKILL.md); the format is shared with `apps/myctrl`.
