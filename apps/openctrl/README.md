# openctrl.tools

The catalog site for [Open Control Tools](../../README.md), built so that any AI agent can find a
package, read how to use it, and run it without a human translating the docs first.

One catalog, generated at build time from this repository, is published in every form an agent might ask for:

| Surface | Where | For |
| --- | --- | --- |
| Agent guide | `/start.md` | Any agent that can read a URL. The site's "copy prompt" points here. |
| Markdown twins | `/<category>/<slug>.md`, `/index.md`, … or `Accept: text/markdown` on any page | Agents fetching pages |
| `llms.txt` | `/llms.txt`, `/llms-full.txt` | LLM crawlers and context loaders |
| JSON API | `/api/v1/catalog.json`, `/api/v1/packages/<slug>.json`, `/api/v1/search?q=`, `/openapi.json` | Scripts and tool-calling agents |
| Search for agents | `/.well-known/search?q=` | One-request Markdown search |
| Remote MCP server | `/mcp` (Streamable HTTP, stateless, no auth) | Claude Code, Codex, Cursor, VS Code, Gemini CLI, any MCP client |
| Agent Skills | `/.well-known/agent-skills/index.json` | Skill-aware agents; every `SKILL.md` in the repository plus the `openctrl` skill in [`skills/openctrl`](./skills/openctrl) |
| WebMCP | `document.modelContext` tools registered on every page | Browser agents |
| Discovery | `robots.txt` with Content Signals, `sitemap.xml`, `Link` headers, `/.well-known/api-catalog`, `/.well-known/mcp/server-card.json`, `/.well-known/ai-catalog.json` | Crawlers and registries |

## How it is put together

- [`scripts/build-catalog.mjs`](./scripts/build-catalog.mjs) reads the root README tables (which packages exist), every
  package's `README.md`, every `SKILL.md`, and the curated metadata in [`catalog/`](./catalog), then writes
  `src/data/generated/catalog.json` and the skill artifacts under `public/.well-known/agent-skills/`. Both are
  gitignored and rebuilt on every `dev`, `build`, and `test`.
- [Astro](https://astro.build) prerenders everything that can be a file: HTML pages and their Markdown, JSON, and text twins.
- [`worker/index.ts`](./worker/index.ts) is a small Cloudflare Worker in front of those static assets. It serves the MCP
  endpoint and search, answers `Accept: text/markdown` with the Markdown twin, and sets `Link`, CORS, and content-type headers.
- [`src/lib/`](./src/lib) holds the code shared by the pages, the Worker, and the browser: catalog access, search,
  Markdown rendering, and the agent-facing documents.
- [`src/art/`](./src/art) holds the illustrations. They were generated with an image model (Higgsfield) as black ink
  and one green on white, then split by [`scripts/art/masks.py`](./scripts/art/masks.py) into three masks that the
  page paints in the theme's colours, so one set of files serves light and dark. The hero also has a short silent
  loop, made from the same drawing with a video model and recoloured per theme by
  [`scripts/art/loop.py`](./scripts/art/loop.py). It takes the still's place while it plays, and does not play at
  all with reduced motion or data saving on. The landscape under the footer is pixel art that
  [`scripts/art/footer.py`](./scripts/art/footer.py) draws from a fixed seed into one sheet of masks: a day sky in the
  light theme, a night sky in the dark one.

## Adding or changing a package

1. Add the package's row to the root [`README.md`](../../README.md) table for its category. That is what puts it in the catalog.
2. Add `catalog/<slug>.json` with the agent-facing metadata (see any existing file for the shape).
   Every line of every `quickstart[].code` value must appear verbatim in the package's `README.md`;
   `npm test` enforces this so the site never shows a command the README does not.
3. Run the tests and build.

## Develop

Requires Node.js 22.23.4 or newer (what Astro 7 needs) and a full checkout of this repository.

```bash
npm install
npm run dev
```

## Test

```bash
npm test
```

The suite checks the catalog against the READMEs, exercises the Worker (Markdown negotiation, search, discovery
documents), and drives the MCP endpoint with the official MCP client.

## Build

```bash
npm run build
```

## Preview

Serves the built `dist/` through the Worker locally, exactly as it runs in production:

```bash
npm run preview
```

## Deploy

```bash
npm run deploy
```

The Worker serves `openctrl.tools` and `www.openctrl.tools` as custom domains, set under `routes` in
[`wrangler.jsonc`](./wrangler.jsonc). `www` redirects to the apex. The zone has to be on the Cloudflare account that
deploys. The Worker also stays on its `workers.dev` URL, which behaves as a preview host.

On any host other than `openctrl.tools` (`npm run preview`, the `workers.dev` URL, or a branch deploy), the Worker rewrites
the site's own links to the host being served and adds `X-Robots-Tag: noindex`, so a preview can be tested end to end
with a real agent (`Read https://<preview-host>/start.md, then …`) before the domain is live.

With Cloudflare Workers Builds, set **Root directory** to `apps/openctrl`, **Build command** to `npm run build`, and
**Deploy command** to `npx wrangler deploy`. Leave **Build watch paths** at `*`: the catalog is built from every
package's README, so a change anywhere in the repository can change the site.

## License

MIT. See [`LICENSE`](./LICENSE). Geist, Geist Mono, and Instrument Serif (`public/fonts/`) are licensed under the SIL Open Font License 1.1.
