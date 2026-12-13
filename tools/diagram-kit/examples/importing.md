# Importing a diagram

diagram-kit imports Eraser, Mermaid flowcharts and sequence diagrams, Structurizr DSL, incident timelines, data inventories, infrastructure exports, and draw.io.

| You have | Command |
| --- | --- |
| Eraser `get_diagram` JSON | `diagram-kit import-eraser eraser.json -o diagram.json` |
| Eraser diagram-as-code (`.txt`) | `diagram-kit import-eraser file.txt --syntax flowchart -o diagram.json` (also `cloud-architecture`, `sequence`, `erd`, `bpmn`, `attack-tree`) |
| Mermaid `flowchart` or `sequenceDiagram` (`.mmd`) | `diagram-kit import-mermaid diagram.mmd -o diagram.json` (add `--syntax flowchart` or `--syntax sequence` when the file has no header) |
| A `.drawio` file | `diagram-kit import-drawio diagram.drawio -o diagram.json` |
| A data-inventory JSON file (Vanta-shaped) | `diagram-kit import-privacy-map inventory.json -o diagram.json` (`--view subprocessors` for the vendor picture) |
| Okta group and app assignments, plus IAM `get-account-authorization-details` JSON | `diagram-kit access-graph --aws account.json --okta okta.json --target <arn> -o diagram.json` |

Passing a `.mmd` file to `import-eraser` exits 1 and names `import-mermaid`. There, `--syntax` is Eraser diagram-as-code only; it rejects Mermaid instead of converting it. To render other Mermaid diagram types (ER, class, state, gantt, C4, pie), use `diagram-kit render file.mmd --engine pele`.

Worked files: [eraser/](eraser/), [mermaid/](mermaid/), and [fixtures/privacy-inventory.json](fixtures/privacy-inventory.json). The privacy map reads a saved file; it does not call Vanta or any external API.

## Audit-ready

`diagram-kit check <file>.json --for-audit` fails a draft, a missing approver, and an expired review on purpose. Leave `audit.status` as `draft` until a person approves the diagram. Do not set `approved`, and do not invent an approver, to make the check pass.

If you need to hand-edit a diagram in draw.io (diagrams.net), export the JSON with `diagram-kit export-drawio diagram.json -o diagram.drawio` (or `render --engine drawio`).
