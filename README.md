# Open Control Tools

A monorepo of GRC engineering tools, cloud and identity auditors, agent skills, and reference demos organized into `apps/`, `auditors/`, `tools/`, `skills/`, and `demos/`. Each package owns its own dependencies, configuration, tests, and build setup.

## Apps

| Package | Stack | Description |
| --- | --- | --- |
| [`goog-sec`](./apps/goog-sec) | Astro / Starlight | Community-maintained security guidance for Google Workspace, Google Cloud, and Chrome. |
| [`myctrl`](./apps/myctrl) | Astro / React / Cloudflare Workers | Open-source security & compliance control reference (`myctrl.tools`), crosswalk visualizer, gap analysis demo, and bring-your-own local standards overlay. |
| [`openctrl`](./apps/openctrl) | Astro / Cloudflare Workers | Agent-ready catalog site for this repository (`openctrl.tools`) with Markdown twins of every page, a JSON API, a remote MCP server, an Agent Skills index, and WebMCP tools. |
| [`selfgap`](./apps/selfgap) | Astro / React / Cloudflare Workers | The gap-assessment app behind myctrl's demo: a private-by-default workspace (FedRAMP Rev 5, FedRAMP 20x KSI, CMMC 2.0, DoD SRG) you download and run yourself, with system details, owners, notes, evidence, reports, portable assessments, workspace backup, and a configuration-driven public trust center. |
| [`trust-center-desktop`](./apps/trust-center-desktop) | Rust / Rune | Native GPU-rendered desktop admin client for `trust-me-bro-center`, connecting over `/api/admin/*` and `/mcp` with headless snapshot testing. |
| [`trust-me-bro-center`](./apps/trust-me-bro-center) | TypeScript / Cloudflare Workers / Docker / Kubernetes | Self-hosted trust center with admin UI and MCP server; deploys 1-click on Cloudflare Workers (D1/R2) or self-hosted via Docker Compose, Kubernetes Helm (SQLite or HA Postgres/S3), AWS ECS, and GCP Cloud Run. |

## Auditors

| Package | Stack | Description |
| --- | --- | --- |
| [`azure-cloud-shell-audit`](./auditors/azure-cloud-shell-audit) | PowerShell | Audits Azure subscriptions against FedRAMP High, NIST SP 800-53 Rev 5, and CIA triad impacts. |
| [`duo-audit`](./auditors/duo-audit) | Python | Audits Duo Security settings against FedRAMP 2026 `KSI-IAM`, NIST SP 800-63B, and CISA MFA guidance. |
| [`github-security-audit`](./auditors/github-security-audit) | Bash | Queries GitHub REST and GraphQL APIs for FedRAMP, NIST 800-53, NIST 800-161, SOC 2, HIPAA, ISO 27001, and PCI-DSS checks. |
| [`go-go-okta-inspector`](./auditors/go-go-okta-inspector) | Go | Okta configuration auditor with CLI, TUI, snapshot replay, and MCP server covering FedRAMP, DISA STIG, IRAP, ISMAP, SOC 2, and PCI-DSS. |
| [`google-cloud-shell-audit`](./auditors/google-cloud-shell-audit) | Bash | Runs NIST SP 800-53 Rev 5 and FedRAMP checks plus GCP asset inventory in Cloud Shell or a local shell. |
| [`gws-inspector-py`](./auditors/gws-inspector-py) | JavaScript / Python / Go | Multi-language scripts auditing Google Workspace settings across 12 FedRAMP compliance controls. |
| [`okta-inspector-py`](./auditors/okta-inspector-py) | Python / Bash | Legacy script predecessor to `go-go-okta-inspector` checking Okta settings against FedRAMP, STIG, IRAP, ISMAP, SOC 2, and PCI-DSS. |
| [`slack-audit`](./auditors/slack-audit) | Python | Audits Slack workspace settings against NIST 800-53 Rev 5, FedRAMP, CIS Slack Benchmark, and ISO 27001. |
| [`splunk-audit`](./auditors/splunk-audit) | Python | Audits Splunk configurations against FedRAMP and NIST SP 800-53 baselines. |
| [`wilma`](./auditors/wilma) | Python | Evaluates AWS Bedrock security posture against OWASP LLM/Agentic guidance, NIST AI RMF, and NIST 800-53. |

## Tools

| Package | Stack | Description |
| --- | --- | --- |
| [`cmvp-tui`](./tools/cmvp-tui) | Go | Terminal UI for searching NIST CMVP validated cryptographic modules. |
| [`controlbot`](./tools/controlbot) | TypeScript | Terraform PR compliance reviewer combining Checkov static scans, NIST 800-53 mapping, and optional Cursor review. |
| [`diagram-kit`](./tools/diagram-kit) | TypeScript | Offline diagram-as-code CLI and multi-engine renderer (native JSON, Mermaid/Pele, draw.io, Graphviz, D2, DBML, PlantUML, Vega-Lite) with layout and GRC audit checks, brand profiles, ATT&CK heatmaps, risk/control coverage, access graphs, and infrastructure drift. |
| [`drata-cli`](./tools/drata-cli) | Node.js | Unofficial OpenAPI-driven CLI and agent workflow skill for Drata's public v1/v2 APIs. |
| [`fedramp-browser`](./tools/fedramp-browser) | Go | Terminal UI for browsing FedRAMP requirements, definitions, and Key Security Indicators. |
| [`grclanker`](./tools/grclanker) | TypeScript / Next.js | Local-first AI GRC CLI built on Pi with 241 domain tools, multi-agent SDK adapters, and companion docs site. |
| [`mesh-security`](./tools/mesh-security) | TypeScript | Monorepo toolkit (core library, VS Code extension, MCP server) for checking Istio, Consul, and Linkerd configs. |
| [`mesh-security-trainer`](./tools/mesh-security-trainer) | Node.js | Interactive browser trainer for spotting Istio, Consul, and Linkerd security misconfigurations. |
| [`nist-cmvp-api`](./tools/nist-cmvp-api) | Python | Self-hosted scraper, validator, Modal runner, workflow templates, and agent skill for publishing a NIST CMVP static JSON API. |
| [`oscal-cli`](./tools/oscal-cli) | Go | CLI to validate and convert OSCAL 1.1.3 documents across XML, JSON, and YAML. |
| [`pi-kevin`](./tools/pi-kevin) | TypeScript | Pi extension and skill for browsing and analyzing CISA Known Exploited Vulnerabilities (KEV). |

## Skills

| Package | Stack | Description |
| --- | --- | --- |
| [`emass-skills`](./skills/emass-skills) | Agent Skills | Agent skills for operating the eMASSer CLI across eMASS GET, POST, PUT, DELETE, and artifact workflows. |
| [`nist-cybersecurity-skills`](./skills/nist-cybersecurity-skills) | Agent Skills / Python | NIST cybersecurity publication reference skill and Python lookup utility. |
| [`post-quantum-crypto`](./skills/post-quantum-crypto) | Agent Skills / Node.js | Post-quantum & applied cryptography audit and migration skill with static/runtime/cert scanners, CycloneDX 1.6/1.7 CBOM exporter, NIST/FedRAMP/FIPS 140-3/CNSA 2.0 mappings, validators, deterministic report renderer, and PR playbooks. |
| [`security-skills`](./skills/security-skills) | Agent Skills | Agent skills for scanning service mesh and IaC configurations with NIST 800-53 mappings. |

## Demos

| Package | Stack | Description |
| --- | --- | --- |
| [`bsidesorl-2025-grcengcloud`](./demos/bsidesorl-2025-grcengcloud) | Python | BSides Orlando 2025 talk demo collecting GCP posture against a FedRAMP 20x pilot-era KSI snapshot. |
| [`cmvp-mirror-demo`](./demos/cmvp-mirror-demo) | HTML / Playwright / Python / FFmpeg | 53-second 1080p 60fps video and deterministic renderer showing a local NIST CMVP mirror built with `nist-cmvp-api` and Firecrawl Local, cut to the beat of a rock track. |
| [`codex-grc-agent-demo`](./demos/codex-grc-agent-demo) | Python | Proof-of-concept GRC assessment agent using OpenAI Agents SDK and `codex_tool`. |
| [`databricks-grc-demo`](./demos/databricks-grc-demo) | Python | Reference Databricks Unity Catalog medallion pipeline and ML risk scoring demo for NIST 800-53 controls. |
| [`flue-grc-engineer-demo`](./demos/flue-grc-engineer-demo) | TypeScript / Cloudflare Workers | Flue demo GRC engineering agent running inside Cloudflare Container sandboxes. |
| [`gcp-assured-workload-demo`](./demos/gcp-assured-workload-demo) | Terraform / Bash | Reference Terraform and validation scripts for GCP Assured Workloads FedRAMP High environments. |
| [`mellea-for-grc`](./demos/mellea-for-grc) | Jupyter / Python | Tutorial notebook exploring Mellea generative validation pipelines for SOC 2 and ISO 27001 checks. |
| [`myctrl-new-ui-demo`](./demos/myctrl-new-ui-demo) | HTML / Playwright / FFmpeg | Polished 1080p 60fps launch video and deterministic renderer showcasing the new `myctrl.tools` UI, command search, GRC Explorer, live Grok Voice, and four themes. |
| [`nist-cybersecurity-mlx-pipeline`](./demos/nist-cybersecurity-mlx-pipeline) | Python / Bash | Reproducible scripts for downloading NIST publications, extracting text, and fine-tuning Qwen models with MLX LoRA. |
| [`pcidss-mcp-training`](./demos/pcidss-mcp-training) | Jupyter / Python | Training notebook on building MCP servers over compliance workbooks using TypeScript and Zod. |

## Cloudflare Workers

This repository intentionally omits a root `package.json` or workspace file so Cloudflare Workers projects (`apps/myctrl`, `apps/openctrl`, `apps/selfgap`, `apps/trust-me-bro-center`, and `demos/flue-grc-engineer-demo`) stay self-contained with their own lockfiles and `wrangler.jsonc` configs:

- **Deploy Button:** Point to a standalone Worker tree URL, such as `https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fethanolivertroy%2Fopen-ctrl-tools%2Ftree%2Fmain%2Fapps%2Ftrust-me-bro-center` (use `apps%2Fselfgap` for selfgap).
- **Cloudflare Workers Builds:** Set **Root directory** to `apps/myctrl`, `apps/selfgap`, or `apps/trust-me-bro-center` (or `demos/flue-grc-engineer-demo`) and **Build watch paths** to that directory (e.g. `apps/myctrl/*`) so changes in other packages do not trigger Worker rebuilds. For `apps/myctrl` and `apps/selfgap`, set **Build command** to `npm run build` and **Deploy command** to `npx wrangler deploy`.
- **`apps/openctrl` is the exception to per-package watch paths:** its catalog is generated from the root README tables and every package's `README.md` and `SKILL.md`, so set **Root directory** to `apps/openctrl`, **Build command** to `npm run build`, **Deploy command** to `npx wrangler deploy`, and leave **Build watch paths** at `*`.

`apps/myctrl` is built with Astro, React 19, `@ui-sdk/react` (including `@ui-sdk/react/agent` WebMCP tools), Tailwind CSS, Edge SSR control routes, a dependency-free WebGL2 particle sky on `/`, and GRCLanker Chat + Speech-to-Speech Voice (`/api/voice/session`).

## License

MIT License. See [`LICENSE`](./LICENSE). Embedded public-domain NIST OSCAL schemas in `oscal-cli` retain their attribution in [`tools/oscal-cli/NOTICE`](./tools/oscal-cli/NOTICE), bundled Drata OpenAPI specifications in `drata-cli` retain Drata's terms in [`tools/drata-cli/NOTICE`](./tools/drata-cli/NOTICE), bundled fonts (SIL OFL 1.1 Inter), MITRE ATT&CK subset fixture, and third-party cloud/service icon notices for `diagram-kit` are in [`tools/diagram-kit/NOTICE`](./tools/diagram-kit/NOTICE), third-party notices for `grclanker` (including Pi, SIL OFL 1.1 Helix Mono fonts, vendored `picomatch`, and U.S. federal public-domain NIST OSCAL / FedRAMP materials) are in [`tools/grclanker/NOTICE`](./tools/grclanker/NOTICE), and framework/data notices (public-domain, open-license attributions, SIL OFL 1.1 Geist fonts, and non-redistribution details) for `myctrl` and `selfgap` are in [`apps/myctrl/NOTICE`](./apps/myctrl/NOTICE) and [`apps/selfgap/NOTICE`](./apps/selfgap/NOTICE).
