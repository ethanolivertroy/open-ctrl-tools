---
name: openctrl
description: Find, install, and run Open Control Tools — open-source GRC engineering tools (cloud and identity auditors, compliance CLIs and TUIs, agent skills, reference demos) covering FedRAMP, NIST 800-53, SOC 2, ISO 27001, PCI DSS, and more. Use when the user wants to audit Okta, Duo, GitHub, Slack, Splunk, Google Workspace, AWS Bedrock, Azure, or Google Cloud against a compliance framework, collect compliance evidence, work with OSCAL, CMVP, CISA KEV, FedRAMP, eMASS, or Drata data, or asks about openctrl.tools.
license: MIT
---

# Open Control Tools

Open Control Tools is an MIT-licensed monorepo of GRC engineering tools, published at
https://github.com/ethanolivertroy/open-ctrl-tools and catalogued at https://openctrl.tools.
Every package is self-contained: its own dependencies, configuration, and README.

The catalog changes, so this skill does not list packages. Read the live catalog instead.

## Workflow

1. **Understand the job.** Which system (Okta, GitHub, Google Cloud, …) and which framework
   (FedRAMP, NIST 800-53, SOC 2, …)? Is the user after an audit, evidence, a reference lookup, or an example to learn from?
2. **Find the package.** Fetch `https://openctrl.tools/start.md` for the full catalog with a
   "use when" line per package, or search:
   `https://openctrl.tools/.well-known/search?q=<keywords>` (Markdown) or
   `https://openctrl.tools/api/v1/search?q=<keywords>` (JSON).
3. **Read the package page before running anything.** `https://openctrl.tools/<category>/<slug>.md`
   has prerequisites, credentials, a quickstart, caveats, and the package's full README.
4. **Get just that package.** The repository is a monorepo; a sparse checkout avoids downloading the rest:

   ```bash
   git clone --depth 1 --filter=blob:none --sparse https://github.com/ethanolivertroy/open-ctrl-tools.git
   cd open-ctrl-tools
   git sparse-checkout set <category>/<slug>
   cd <category>/<slug>
   ```

5. **Run it with the user.** Follow the package page's quickstart from the package directory, then
   help the user read the output.

If an MCP server named `openctrl` is connected (`https://openctrl.tools/mcp`), use its
`search_catalog`, `list_catalog`, and `get_package` tools instead of fetching pages.

## Rules

- Do not invent commands, flags, file names, or environment variables. Quickstart commands on a
  package page are copied from that package's README. For anything else, read the README section of
  the page or run the tool's `--help`.
- Ask the user before running anything that needs credentials. Prefer read-only, least-privilege API
  tokens. Pass secrets through environment variables or the tool's own prompt; never echo them, write
  them to files in the repository, or include them in commit messages or reports.
- A package page states whether the tool is read-only against its target. When it says the tool can
  change remote state, or that this is not stated, show the user the exact command and get a yes before you run it.
- Audit output often contains sensitive configuration. Keep it on the user's machine and out of
  version control unless they decide otherwise.
- These are community tools, not vendor products. Their output is evidence to support an assessment;
  it is not a compliance determination, certification, or authorization.
- Packages under `demos/` are reference examples. Do not present them as production tooling.

## Useful endpoints

| What | URL |
| --- | --- |
| Agent guide with the full catalog | `https://openctrl.tools/start.md` |
| One package | `https://openctrl.tools/<category>/<slug>.md` |
| Catalog as JSON | `https://openctrl.tools/api/v1/catalog.json` |
| Search (Markdown / JSON) | `https://openctrl.tools/.well-known/search?q=` · `https://openctrl.tools/api/v1/search?q=` |
| Remote MCP server (Streamable HTTP, no auth) | `https://openctrl.tools/mcp` |
| Skills index | `https://openctrl.tools/.well-known/agent-skills/index.json` |
