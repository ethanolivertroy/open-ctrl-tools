# Local Licensed Standards Overlay

selfgap bundles only public-domain and permissive open-license control catalogs. Standards whose text cannot be redistributed (PCI DSS, ISO/IEC 27001, SOC 2, CIS Controls, AIUC-1, and others listed in [`NOTICE`](../../../NOTICE)) appear in the catalog as external references that link to their publisher.

If you hold a licensed copy, drop it here as `src/data/local/<framework-id>.json` to use it in your own deployment.

- **Gitignored:** every `*.json` file in this directory is ignored by git and is never committed or redistributed.
- **Auto-loaded:** Vite (`import.meta.glob('./local/*.json')`) picks the files up during `npm run dev`, `npm run build`, and `npm test`. A local file takes precedence over a built-in dataset with the same ID.
- **Unlocks assessments:** AIUC-1 becomes available as an assessment framework on `/assess` once `src/data/local/aiuc-1.json` is present.
- **Validation:** run `npm run validate:local` before building. It checks the schema, the required control fields (`control_id`, `title`, `family`, `description`), and slug uniqueness.

## Schema

```json
{
  "framework": {
    "id": "iso-27001-2022",
    "name": "ISO/IEC 27001:2022",
    "version": "2022",
    "description": "Information security management systems requirements"
  },
  "families": { "5": "Organizational controls" },
  "controls": [
    {
      "control_id": "5.1",
      "title": "Policies for information security",
      "family": "5",
      "description": "…your licensed text…"
    }
  ]
}
```

The `framework.id` must match the file name and one of the catalog IDs in [`../framework-configs.ts`](../framework-configs.ts).

## Shared format with myctrl

The overlay format is identical to the one used by [`apps/myctrl`](../../../../myctrl). An overlay file prepared for myctrl works unchanged here. The [`myctrl-local-standards` Agent Skill](../../../../myctrl/skills/myctrl-local-standards/SKILL.md) documents the full schema for every control type, and `apps/myctrl/scripts/` holds parsers for common publisher workbooks (PCI DSS, AIUC-1, NIST OLIR crosswalks).
