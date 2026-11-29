/**
 * Canonical documentation for the myctrl.tools Static Agent API.
 * Rendered as Markdoc HTML at `/agent-api` and exposed as clean Markdown at `/agent-api.md`
 * alongside the installable skill specification at `/SKILL.md`.
 */

export const AGENT_API_MARKDOC_SOURCE = `---
title: Static Text & Agent API
description: Read public-domain security controls, crosswalks, risk lists, and hardening playbooks over plain HTTP GET — in Markdown or static JSON, with zero API keys or browser scraping.
---

# Static Text & Agent API

myctrl.tools publishes every built-in control framework, crosswalk mapping, risk list, and engineering playbook as static **text/markdown** and **application/json** resources. External coding agents (Claude Code, OpenAI Codex, Cursor, Windsurf, custom CLI tools, or \`curl\`) can fetch exact control IDs, implementation statements, cross-framework mappings, and verification commands directly with \`HTTP GET\`.

{% callout type="tip" title="Zero authentication, zero JS required" %}
All endpoints support plain \`HTTP GET\`, include \`Access-Control-Allow-Origin: *\`, and return UTF-8 text or precompiled static JSON. Start with [\`/SKILL.md\`](/SKILL.md) for a copy-pasteable agent skill or [\`/llms.txt\`](/llms.txt) for a concise site directory.
{% /callout %}

## Quick start for coding agents

Point your agent directly at [\`https://myctrl.tools/SKILL.md\`](/SKILL.md) or install it locally so every compliance, hardening, or security architecture prompt knows how to query exact control IDs instead of guessing from memory.

\`\`\`bash
# Read the portable agent skill definition
curl -s https://myctrl.tools/SKILL.md

# Fetch a single control via Accept: text/markdown negotiation or direct .md URL
curl -s -H "Accept: text/markdown" https://myctrl.tools/frameworks/nist-800-53-r5/ac-2
curl -s https://myctrl.tools/frameworks/nist-800-53-r5/ac-2.md

# Discover all loaded framework IDs, counts, and crosswalk targets
curl -s https://myctrl.tools/data/frameworks/manifest.json | jq '.frameworks[] | {id, controlCount}'
\`\`\`

## Read-only MCP & Skills discovery

Connect any MCP-compatible client directly to the Streamable HTTP endpoint at [\`/mcp\`](/mcp) (read-only tools: \`list_frameworks\`, \`get_control\`, \`get_crosswalk\`, \`search_controls\`) or verify the published skill SHA-256 digest at [\`/.well-known/agent-skills/index.json\`](/.well-known/agent-skills/index.json).

\`\`\`bash
# Inspect MCP server metadata and available tools
curl -s https://myctrl.tools/mcp

# Read the Agent Skills Discovery manifest
curl -s https://myctrl.tools/.well-known/agent-skills/index.json
\`\`\`

## Markdown endpoints (\`.md\`)

Every human-readable page on myctrl.tools has a standalone \`.md\` sibling URL returning \`Content-Type: text/markdown; charset=utf-8\`. Individual control pages (\`/frameworks/{framework}/{control}\`) also honor \`Accept: text/markdown\` with \`Vary: Accept\` and canonical/alternate \`Link\` headers. You can also find the exact Markdown URL in any page's \`<link rel="alternate" type="text/markdown" href="..." />\` tag or the **View as Markdown** button in the page action bar.

| Resource | URL Pattern | Example |
| --- | --- | --- |
| Portable Agent Skill | \`/SKILL.md\` | [\`/SKILL.md\`](/SKILL.md) |
| Skills Discovery Index | \`/.well-known/agent-skills/index.json\` | [\`/.well-known/agent-skills/index.json\`](/.well-known/agent-skills/index.json) |
| Read-Only MCP Endpoint | \`/mcp\` | [\`/mcp\`](/mcp) |
| Static API Guide | \`/agent-api.md\` | [\`/agent-api.md\`](/agent-api.md) |
| Compact Site Index | \`/llms.txt\` | [\`/llms.txt\`](/llms.txt) |
| Full Catalog Digest | \`/llms-full.txt\` | [\`/llms-full.txt\`](/llms-full.txt) |
| Framework Overview | \`/frameworks/{framework}.md\` | [\`/frameworks/nist-800-53-r5.md\`](/frameworks/nist-800-53-r5.md) |
| Control Family List | \`/frameworks/{framework}/family/{family}.md\` | [\`/frameworks/nist-800-53-r5/family/ac.md\`](/frameworks/nist-800-53-r5/family/ac.md) |
| Individual Control | \`/frameworks/{framework}/{control}.md\` | [\`/frameworks/nist-800-53-r5/ac-2.md\`](/frameworks/nist-800-53-r5/ac-2.md) |
| Risk List Overview | \`/risk-lists/{risklist}.md\` | [\`/risk-lists/owasp-llm-top10.md\`](/risk-lists/owasp-llm-top10.md) |
| Individual Risk Entry | \`/risk-lists/{risklist}/{risk}.md\` | [\`/risk-lists/owasp-llm-top10/llm01.md\`](/risk-lists/owasp-llm-top10/llm01.md) |
| Playbooks Directory | \`/playbooks.md\` | [\`/playbooks.md\`](/playbooks.md) |
| Technology Playbook | \`/playbooks/{technology}.md\` | [\`/playbooks/okta.md\`](/playbooks/okta.md) |
| Cloud Playbook & Section | \`/playbooks/cloud/{platform}.md\`, \`.../cloud/{platform}/{section}.md\` | [\`/playbooks/cloud/aws.md\`](/playbooks/cloud/aws.md) |
| AI Playbook & Section | \`/playbooks/ai/{platform}.md\`, \`.../ai/{platform}/{section}.md\` | [\`/playbooks/ai/bedrock.md\`](/playbooks/ai/bedrock.md) |
| Crosswalk Index | \`/crosswalk.md\` | [\`/crosswalk.md\`](/crosswalk.md) |
| Framework Comparison | \`/compare.md\` | [\`/compare.md\`](/compare.md) |

{% callout type="note" title="Control slug convention" %}
Control slugs use lowercase ASCII with parentheses removed and punctuation collapsed to hyphens: \`AC-2\` becomes \`ac-2\`, \`AC-2(1)\` becomes \`ac-2-1\`, \`A.5.1\` becomes \`a-5-1\`, and \`CIS-1.1\` becomes \`cis-1-1\`.
{% /callout %}

## Static JSON datasets

For structured pipelines, CI policy checks, or scriptable lookups, fetch static JSON bundles built directly into the CDN edge:

- **\`/data/frameworks/manifest.json\`** — Catalog metadata for every framework and risk list (\`id\`, \`name\`, \`version\`, \`loaded\`, \`controlCount\`, \`families\`, \`crosswalkTargets\`).
- **\`/data/frameworks/{framework}.json\`** — Full normalized framework payload containing \`controls\`, \`families\`, \`cloudImplementations\`, \`relevantTechnologies\`, and \`stigNistMappings\`.
- **\`/api/search/control-index.json\`** — Compact pre-indexed array of loaded controls and frameworks for client or CLI keyword lookup.
- **\`/api/search/crosswalk-index.json\`** — Precomputed pairwise crosswalk edges plus hub-bridge mappings via NIST 800-53 / CSF.
- **\`/api/search/unified-index.json\`** — Combined index across frameworks, risk lists, and technology playbooks.

## Recommended agent workflow

{% steps %}
1. **Fetch \`/SKILL.md\` once** or install it into your agent's skill directory (\`~/.claude/skills/myctrl/SKILL.md\`, \`~/.codex/skills/myctrl/SKILL.md\`, or \`.cursor/rules/myctrl.mdc\`).
2. **Resolve unknown framework IDs** from \`/llms.txt\` or \`/data/frameworks/manifest.json\`.
3. **Pull exact control context** with \`GET /frameworks/{framework}/{control}.md\` before generating Terraform, OPA/Rego, AWS Config rules, audit evidence checklists, or PR documentation.
4. **Pull concrete commands and RSC baselines** from \`/playbooks/{technology}.md\` or \`/playbooks/cloud/{platform}/{section}.md\` when implementing or verifying controls on real infrastructure.
5. **Preserve canonical citations** (\`https://myctrl.tools/frameworks/{framework}/{control}\`) alongside control IDs in code comments and compliance mappings.
{% /steps %}

## Configure your external agent

{% callout type="warning" title="Commercial standards boundary" %}
Built-in endpoints ship strictly public-domain and open-license frameworks. Commercial standards (such as SOC 2, ISO/IEC 27001, PCI DSS v4.0.1 full controls, or proprietary CSA CCM prose) return official reference metadata and source links unless loaded locally via your own BYO overlay.
{% /callout %}

### Claude Code

\`\`\`bash
claude mcp add --transport http myctrl https://myctrl.tools/mcp
mkdir -p ~/.claude/skills/myctrl && \\
  curl -fsSL https://myctrl.tools/SKILL.md -o ~/.claude/skills/myctrl/SKILL.md
\`\`\`

### OpenAI Codex

\`\`\`bash
codex mcp add myctrl --url https://myctrl.tools/mcp
mkdir -p ~/.codex/skills/myctrl && \\
  curl -fsSL https://myctrl.tools/SKILL.md -o ~/.codex/skills/myctrl/SKILL.md
\`\`\`

### Cursor

\`\`\`bash
mkdir -p .cursor/rules && \\
  curl -fsSL https://myctrl.tools/SKILL.md -o .cursor/rules/myctrl.mdc
\`\`\`
`;

export const SKILL_MD_CONTENT = `---
name: myctrl
description: Query public-domain and open-license cybersecurity compliance frameworks, control crosswalks, risk lists, and technology hardening playbooks from myctrl.tools over static Markdown and JSON HTTP endpoints.
---

# myctrl.tools Static Agent API Skill

Use this skill whenever the user asks about security compliance controls (NIST SP 800-53, NIST CSF 2.0, FedRAMP, GovRAMP, DoD SRG, DISA STIGs, CMMC, EU AI Act, NIST AI RMF, OWASP Top 10 / LLM / ASVS, MITRE ATT&CK), cross-framework control mappings, or technology hardening & verification playbooks.

## Base URL

\`https://myctrl.tools\`

All read endpoints are static GET URLs or the read-only MCP endpoint with CORS enabled (\`Access-Control-Allow-Origin: *\`), zero authentication, and zero HTML scraping required.

## Read-Only MCP & Skills Discovery

- MCP endpoint (Streamable HTTP JSON-RPC 2.0): \`POST https://myctrl.tools/mcp\` (\`GET /mcp\` for metadata)
  - Tools: \`list_frameworks\`, \`get_control\`, \`get_crosswalk\`, \`search_controls\`
- Skills Discovery manifest (with SHA-256 digest): \`GET https://myctrl.tools/.well-known/agent-skills/index.json\`
- HTTP Content Negotiation on control pages: pass \`Accept: text/markdown\` to \`https://myctrl.tools/frameworks/{framework}/{control-slug}\`

## Core Markdown Endpoints (\`text/markdown; charset=utf-8\`)

- Discovery index: \`GET https://myctrl.tools/llms.txt\`
- Full text API docs: \`GET https://myctrl.tools/agent-api.md\`
- Framework summary & families: \`GET https://myctrl.tools/frameworks/{framework}.md\`
- Control family listing: \`GET https://myctrl.tools/frameworks/{framework}/family/{family}.md\`
- Individual control (+ parameters, enhancements, assessment questions, cloud snippets, crosswalks):
  \`GET https://myctrl.tools/frameworks/{framework}/{control-slug}.md\`
- Risk list overview: \`GET https://myctrl.tools/risk-lists/{risklist}.md\`
- Individual risk entry: \`GET https://myctrl.tools/risk-lists/{risklist}/{risk-slug}.md\`
- Playbooks directory: \`GET https://myctrl.tools/playbooks.md\`
- Technology playbook: \`GET https://myctrl.tools/playbooks/{technology}.md\`
- Cloud playbook & section (includes FedRAMP RSC requirements):
  - \`GET https://myctrl.tools/playbooks/cloud/{platform}.md\`
  - \`GET https://myctrl.tools/playbooks/cloud/{platform}/{section}.md\`
- AI platform playbook & section:
  - \`GET https://myctrl.tools/playbooks/ai/{platform}.md\`
  - \`GET https://myctrl.tools/playbooks/ai/{platform}/{section}.md\`
- Crosswalk overview: \`GET https://myctrl.tools/crosswalk.md\`
- Framework comparison matrix: \`GET https://myctrl.tools/compare.md\`

## Static JSON Endpoints (\`application/json\`)

- Framework manifest (all IDs, counts, families, crosswalk targets):
  \`GET https://myctrl.tools/data/frameworks/manifest.json\`
- Complete normalized dataset for one loaded framework:
  \`GET https://myctrl.tools/data/frameworks/{framework}.json\`
- Crosswalk adjacency index:
  \`GET https://myctrl.tools/api/search/crosswalk-index.json\`
- Searchable control index:
  \`GET https://myctrl.tools/api/search/control-index.json\`

## Control Slug Rules

1. Lowercase the control ID.
2. Replace parentheses and periods with hyphens and collapse consecutive hyphens.
3. Trim leading/trailing hyphens.
   - \`AC-2\` -> \`ac-2\`
   - \`AC-2(1)\` -> \`ac-2-1\`
   - \`LLM01:2025\` -> \`llm01-2025\`
   - \`GV.OC-01\` -> \`gv-oc-01\`

## Usage Guidelines for Agents

1. **Always verify control text before citing** — fetch \`/frameworks/{framework}/{control-slug}.md\` instead of guessing wording from memory.
2. **Follow family or manifest indexes first** if unsure of a framework ID (\`curl -s https://myctrl.tools/llms.txt\`).
3. **Prefer \`.md\` URLs over HTML** — every HTML documentation page exposes its \`.md\` twin via \`<link rel="alternate" type="text/markdown" href="..." />\`.
4. **Combine controls with playbooks** — if a control Markdown file lists \`Relevant Playbooks\`, fetch those \`/playbooks/*.md\` URLs for real CLI verification commands and hardening configs.
5. **Respect license boundaries** — commercial standards (ISO 27001, SOC 2, PCI DSS full controls) include official reference metadata only unless the user supplies their own local overlay.

## Example \`curl\` Workflow

\`\`\`bash
# 1. Inspect NIST SP 800-53 Rev 5 AC-2 plus crosswalks & playbooks
curl -fsSL https://myctrl.tools/frameworks/nist-800-53-r5/ac-2.md

# 2. List all Account Management (AC) family controls
curl -fsSL https://myctrl.tools/frameworks/nist-800-53-r5/family/ac.md

# 3. Fetch AWS EC2 FedRAMP RSC & verification commands
curl -fsSL https://myctrl.tools/playbooks/cloud/aws/ec2.md

# 4. Pull OWASP Top 10 for LLM Applications entry LLM01
curl -fsSL https://myctrl.tools/risk-lists/owasp-llm-top10/llm01.md
\`\`\`
`;
