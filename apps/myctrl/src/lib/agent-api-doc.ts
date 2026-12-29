import {
  ANTIGRAVITY_SETUP,
  CODEX_SETUP,
  GROK_BOT_SETUP_MESSAGE,
  GROK_BOT_SETUP_URL,
  GROK_BUILD_DESKTOP_CONFIG,
  GROK_BUILD_SETUP,
  MYCTRL_MCP_TITLE,
  MYCTRL_MCP_URL,
  T3_CODE_SETUP_MESSAGE,
  T3_CODE_SETUP_URL,
  VSCODE_SETUP,
} from './site-links';

/**
 * Canonical documentation for the myctrl.tools Static Agent API.
 * Rendered as Markdoc HTML at `/agent-api` and exposed as clean Markdown at `/agent-api.md`
 * alongside the installable skill specification at `/SKILL.md`.
 */

export const AGENT_API_MARKDOC_SOURCE = `---
title: Agent API
description: Static Markdown, JSON, and read-only MCP endpoints for security controls, crosswalks, risk lists, and playbooks.
---

Read built-in frameworks, crosswalks, risk lists, and playbooks over plain HTTP GET as \`text/markdown\` or \`application/json\`, or connect via read-only MCP at [\`/mcp\`](/mcp). No authentication required; CORS is enabled (\`Access-Control-Allow-Origin: *\`).

## Quick start

Point an agent at [\`/SKILL.md\`](/SKILL.md) or query endpoints directly with \`curl\`:

\`\`\`bash
# Read the portable agent skill definition
curl -s https://myctrl.tools/SKILL.md

# Fetch a single control via Accept: text/markdown or direct .md URL
curl -s -H "Accept: text/markdown" https://myctrl.tools/frameworks/nist-800-53-r5/ac-2
curl -s https://myctrl.tools/frameworks/nist-800-53-r5/ac-2.md

# List framework IDs, counts, and crosswalk targets
curl -s https://myctrl.tools/data/frameworks/manifest.json | jq '.frameworks[] | {id, controlCount}'
\`\`\`

## MCP & Skills discovery

Streamable HTTP MCP runs at [\`/mcp\`](/mcp) (read-only tools: \`list_frameworks\`, \`get_control\`, \`get_crosswalk\`, \`search_controls\`), and the skill SHA-256 manifest is at [\`/.well-known/agent-skills/index.json\`](/.well-known/agent-skills/index.json).

\`\`\`bash
# Inspect MCP server metadata and available tools
curl -s https://myctrl.tools/mcp

# Read the Agent Skills Discovery manifest
curl -s https://myctrl.tools/.well-known/agent-skills/index.json
\`\`\`

## Markdown endpoints

Every page exposes a sibling \`.md\` URL (\`Content-Type: text/markdown; charset=utf-8\`); control pages also honor \`Accept: text/markdown\`, \`Link\` alternate headers, and a **Copy Markdown** option under **Control actions**.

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
| Cloud Playbook & Section | \`/playbooks/cloud/{platform}[/{section}].md\` | [\`/playbooks/cloud/aws.md\`](/playbooks/cloud/aws.md) |
| AI Playbook & Section | \`/playbooks/ai/{platform}[/{section}].md\` | [\`/playbooks/ai/bedrock.md\`](/playbooks/ai/bedrock.md) |
| Crosswalk Index | \`/crosswalk.md\` | [\`/crosswalk.md\`](/crosswalk.md) |
| Framework Comparison | \`/compare.md\` | [\`/compare.md\`](/compare.md) |

**Control slugs:** lowercase ASCII with parentheses removed and punctuation collapsed to hyphens (\`AC-2\` → \`ac-2\`, \`AC-2(1)\` → \`ac-2-1\`, \`A.5.1\` → \`a-5-1\`, \`CIS-1.1\` → \`cis-1-1\`).

## Static JSON

- [\`/data/frameworks/manifest.json\`](/data/frameworks/manifest.json) — Catalog metadata for every framework and risk list (\`id\`, \`name\`, \`version\`, \`loaded\`, \`controlCount\`, \`families\`, \`crosswalkTargets\`).
- \`/data/frameworks/{framework}.json\` — Normalized framework dataset (\`controls\`, \`families\`, \`cloudImplementations\`, \`relevantTechnologies\`, \`stigNistMappings\`).
- [\`/api/search/control-index.json\`](/api/search/control-index.json) — Compact search index of controls and frameworks.
- [\`/api/search/crosswalk-index.json\`](/api/search/crosswalk-index.json) — Pairwise crosswalk edges and hub mappings via NIST 800-53 / CSF.
- [\`/api/search/unified-index.json\`](/api/search/unified-index.json) — Combined search index across frameworks, risk lists, and playbooks.

## Agent setup

Built-in endpoints serve public-domain and open-license catalogs. Commercial standards (SOC 2, ISO 27001, PCI DSS v4.0.1) return publisher references unless overlaid locally.

### Grok Build

\`\`\`bash
${GROK_BUILD_SETUP}
\`\`\`

In the desktop app (formerly Cursor), add this to \`~/.cursor/mcp.json\` instead. The CLI reads that file too.

\`\`\`json
${GROK_BUILD_DESKTOP_CONFIG}
\`\`\`

### Grok Bot

[Open the setup message in your primary Grok Bot](${GROK_BOT_SETUP_URL}) and send it, or paste this message into any Bot chat.

\`\`\`text
${GROK_BOT_SETUP_MESSAGE}
\`\`\`

For manual setup in the desktop app, open **Connect apps → Add a custom connector**. Name it **${MYCTRL_MCP_TITLE}**, choose **Remote HTTPS**, enter \`${MYCTRL_MCP_URL}\` as the **Server URL**, and select **Add plugin**. Leave the headers and OAuth fields empty. [Grok Bot connector guide](https://docs.grok.com/grok-bot/computer-and-apps#connect-an-app)

In your next message, type \`@\` to select ${MYCTRL_MCP_TITLE} and ask “What does NIST SP 800-53 Rev. 5 AC-2 require? Link to the control.”

### T3 Code

[Open the setup message in T3 Code](${T3_CODE_SETUP_URL}) and send it, or paste this message to any agent there.

\`\`\`text
${T3_CODE_SETUP_MESSAGE}
\`\`\`

For manual setup, open **Settings → Tools** and add a server named **myctrl** with the URL \`${MYCTRL_MCP_URL}\`. Every agent you run in T3 Code gets it when its next session starts.

### OpenAI Codex

\`\`\`bash
${CODEX_SETUP}
\`\`\`

### Antigravity CLI

\`\`\`bash
${ANTIGRAVITY_SETUP}
\`\`\`

### VS Code

\`\`\`text
${VSCODE_SETUP}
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
