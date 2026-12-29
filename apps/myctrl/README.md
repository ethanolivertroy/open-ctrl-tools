# My Ctrl Tools (`myctrl.tools`)

Open-source, local-first security & compliance framework reference and crosswalk explorer, with a gap analysis demo, built with Astro, React, and Cloudflare Workers.

**Live hosted reference:** [myctrl.tools](https://myctrl.tools)

`/assess` is a demo, not a workspace: it shows how a gap assessment works against FedRAMP 20x KSIs and NIST CSF 2.0, takes no system details, and saves nothing beyond the browser tab. Real assessments belong in [`selfgap`](../selfgap), the app in this repository that you run yourself. Assessments saved by the earlier workbench stay in the browser and can be exported from `/assess` in a format selfgap imports.

## Built-In Open Catalog vs. Bring-Your-Own Local Overlay

To respect copyright and license terms without gatekeeping your local workflow, this repository separates **built-in open datasets** from **external publisher directories**:

- **80 built-in public-domain & permissive open-license frameworks** (`67` public-domain + `13` permissive open-license datasets including NIST SP 800-53, NIST CSF 2.0, NIST SP 800-171, FedRAMP Rev 5 & 20x KSI, CMMC 2.0, DoD SRG, EU AI Act, GDPR, NIS2, OWASP Top 10 series, ITSG-33, UK Cyber Essentials, BSI C5, Australia ISM/Essential Eight, OCSF, and MITRE ATT&CK).
- **7 built-in public-domain / NIST OLIR ID crosswalks** (`csf-nist`, `csf-pci`, `csf-iso`, `cis-csf`, `cci-nist`, `cmmc-nist171`, `eu-ai-act-airmf`).
- **27 external publisher entries** (`PCI DSS`, `ISO/IEC 27001/27002/27701/42001/23894`, `SOC 2`, `CIS Controls v8`, `AIUC-1`, `Adobe CCF`, `HITRUST CSF`, `COBIT`, `CSA CCM`, `TISAX`, etc.): their control text is **not redistributed** here. Each framework page links directly to the official publisher and supports loading your own licensed copies locally.
- **Gitignored Local Overlay (`src/data/local/`):** Drop your own licensed framework JSONs (`src/data/local/<id>.json`) or crosswalk maps (`src/data/local/crosswalks/<file>.json`) to unlock full search, control views, and crosswalk bridges locally without ever committing third-party content. The same files work in `apps/selfgap` for AIUC-1 and enterprise assessments.

## Connect Grok Bot

Send **“Add https://myctrl.tools/mcp as a custom remote MCP connector named My Ctrl Tools”** in a Grok Bot chat. The public server needs no API key. In your next message, select My Ctrl Tools with `@` and ask “What does NIST AC-2 require? Link to the control.”

The connector can list frameworks, search controls, retrieve a control, and look up its crosswalks. [Grok Bot setup on myctrl.tools](https://myctrl.tools/agent-api#grok-bot)

## Agent Skill for AI Coding Agents (Grok Build, T3 Code, Codex, Antigravity CLI, Pi)

See [`skills/myctrl-local-standards/SKILL.md`](./skills/myctrl-local-standards/SKILL.md) for an agent-agnostic skill explaining:
- Exact JSON schemas (`FrameworkData` and every local crosswalk file key)
- Built-in parsers in `scripts/` (e.g., `parse_pci_excel.py`, `parse_nist_iso_crosswalk.py`, `transform_aiuc1.py`, `extract_strm_frameworks.py`)
- Schema validation (`npm run validate:local`) and local HTTP API endpoints (`/api/v1/*`)

## Quick Start

Requires **Node.js `>=22.23.4`**.

```bash
cd apps/myctrl
npm install
npm run dev
```

### Useful Commands

```bash
npm run validate:local              # Validate optional JSON files in src/data/local/
npm run typecheck                   # Astro sync + TypeScript check
npm test                            # Run Vitest unit & data integrity suite
npm run build                       # Build static site, search indexes, and Worker bundle
node scripts/qa_static_routes.mjs   # Verify built static routes in dist/
node scripts/qa_internal_links.mjs  # Verify internal hrefs in dist/
python3 scripts/validate_mappings.py # Validate built-in framework/crosswalk ID integrity
```

## Optional Local Standards Workflow

```bash
# 1. Place licensed framework or crosswalk JSONs in gitignored src/data/local/
cp /path/to/your/iso-27001-2022.json src/data/local/iso-27001-2022.json

# 2. Validate overlay schema and unique URL slugs
npm run validate:local

# 3. Run or build locally — Vite auto-discovers src/data/local/*.json
npm run dev
```

See [`src/data/local/README.md`](./src/data/local/README.md) and [`src/data/local/crosswalks/README.md`](./src/data/local/crosswalks/README.md) for quick reminders.

## Deployment (Cloudflare Workers Builds)

Connect `ethanolivertroy/open-ctrl-tools` in **Cloudflare Dashboard → Workers & Pages → Builds** with:

- **Path (Root directory):** `/apps/myctrl`
- **Build watch paths (Include):** `apps/myctrl/*`
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`

Built with Astro, React 19, `@ui-sdk/react` (`@ui-sdk/react/agent` WebMCP tools), Tailwind CSS, Edge SSR control routes, and GRCLanker Chat + Speech-to-Speech voice (OpenAI Realtime WebRTC, xAI Grok Voice WebSocket, Gemini Live WebSocket, and Browser Speech).

On browsers with speech recognition, open **Voice → Connect OpenRouter** and approve access with your OpenRouter account. My Ctrl Tools returns to the original page with Voice open. New connections use `openrouter/free`. Paid models and realtime providers use the caller’s own credentials.

For Grok to return directly to My Ctrl Tools after approval, supply `PUBLIC_XAI_OAUTH_CLIENT_ID` at build time. Use a public xAI client authorized for `openid offline_access api:access` with authorization code, S256 PKCE, and the exact redirect URI `https://myctrl.tools/api/oauth/xai/callback/` (use your own origin when self-hosting). With the variable empty, My Ctrl Tools uses device-code approval. Close the xAI tab after approving to finish connecting in the original tab.

You can verify Worker bundle sizing and Wrangler configuration locally before pushing with `npx wrangler deploy --dry-run`.

## License & Notices

Code in `apps/myctrl` is licensed under the [MIT License](./LICENSE).
See [`NOTICE`](./NOTICE) for framework/data public-domain status, open-license attributions (CC BY-SA 4.0, CC BY 4.0, OGL, Apache-2.0, SIL OFL 1.1), and non-redistribution details.
