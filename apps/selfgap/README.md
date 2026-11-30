# selfgap

A private-by-default, self-hostable compliance gap-assessment workspace and public trust center, built with Astro, React, and Cloudflare Workers.

> **Status: draft.** selfgap is early, in-progress code and will change soon. Features, the storage format, and how it is packaged and run are all still open, including whether it stays a Cloudflare Worker or becomes something you run as a single local binary. Expect breaking changes.

selfgap grew out of the Gap Analysis section of [`myctrl`](../myctrl) (`myctrl.tools`). The split is about where your data sits. myctrl is a public website, so its `/assess` page is only a demo: FedRAMP 20x and NIST CSF 2.0, status clicks, a readiness score, nothing saved. selfgap is the real thing, an app you download and run yourself for the assessment data you would not type into someone else's site: system details, owners, notes, evidence references, reports, portable assessments, workspace backup, and the trust-center surface. It carries its own copy of the control library because assessments depend on it.

## Product surfaces

- `/assess` creates project-scoped assessments for FedRAMP Rev. 5, FedRAMP 20x KSI, CMMC 2.0, and DoD SRG, plus AIUC-1 when you load a licensed copy into the local overlay.
- `/preferences` manages projects, browser-local storage, provider configuration, backup, and restore.
- `/trust-center` renders reviewed public claims from an explicit configuration file.
- Framework, control, crosswalk, CMVP, guidance, and AI workbench routes support assessment research and remediation.

Assessment workflows include control status, ownership, notes, evidence references, cross-framework suggestions, CMVP inventory, AI-assisted assessment views, readiness scoring, and printable reports.

## Built-in catalog and local overlay

selfgap bundles the same reviewed data set as `apps/myctrl`: 80 public-domain and permissive open-license frameworks and 7 public-domain ID crosswalks. Another 27 standards whose text cannot be redistributed (PCI DSS, ISO/IEC 27001, SOC 2, CIS Controls v8, AIUC-1, HITRUST CSF, and others) are listed as external references that link to their publisher.

To use a standard you hold a license for, drop it into the gitignored overlay:

```bash
cp /path/to/your/aiuc-1.json src/data/local/aiuc-1.json
npm run validate:local
npm run dev
```

See [`src/data/local/README.md`](./src/data/local/README.md) and [`src/data/local/crosswalks/README.md`](./src/data/local/crosswalks/README.md). The overlay format is shared with myctrl, so one file works in both apps.

## Private data boundary

Private workspace records stay in the user's browser through IndexedDB/Dexie:

- projects and assessments
- control statuses, owners, notes, and evidence references
- CMVP inventory and control links
- assessment-scoped AI conversations
- saved assessment views
- whiteboards, preferences, and provider configuration

The Cloudflare `SESSION` Workers KV binding supports Astro session infrastructure. It is not the assessment database.

### Portable assessments

A complete `selfgap-assessment` bundle includes the assessment, control statuses, CMVP inventory, assessment-scoped AI conversations, and saved views. Import creates a new assessment identity in the active project and remaps related record IDs and embedded `assessmentId` references. Persisted user IDs are not exported.

Report-screen JSON is intentionally narrower. It excludes AI conversations and saved working views.

### Workspace backup

The Preferences storage controls export and restore the local workspace. Provider/API keys are excluded unless explicitly selected. Restoring a default sanitized backup preserves provider keys already configured in the destination browser.

Hosted AI requests require the browser's request-scoped BYOK credential. The public generation endpoint does not fall back to server environment keys and does not accept caller-controlled provider endpoints.

### Bringing assessments over from myctrl.tools

myctrl's `/assess` used to be a full workbench that saved assessments in the browser. If you made any there, they are still in that browser's storage:

1. On myctrl, open **Assess** and choose **Export for selfgap** (shown only when saved assessments exist).
2. In selfgap, open **Preferences → Storage** and choose **Import JSON**.

Projects, assessments, control statuses, and crypto-module inventory carry over; nothing else is exported. The backup format (`version: 2`) is shared by both apps. The current myctrl demo saves nothing, so there is nothing to carry over from it.

## Public trust center

Configure reviewed public content in:

```text
src/data/trust-center-profile.ts
```

The trust center never reads assessment records. Runtime validation rejects private assessment structures and unsafe links. Until the profile is configured, `/trust-center` renders a setup state instead of placeholder compliance claims.

## Local development

Requires **Node.js `>=22.23.4`**.

```bash
cd apps/selfgap
npm ci
npm test
npm run dev
```

The development server defaults to <http://localhost:4321>.

## Verification

```bash
npm test
npm run validate:local
npm run build
node scripts/qa_internal_links.mjs
npm audit --omit=dev --audit-level=high
npx wrangler deploy --dry-run
```

## Deploy to Cloudflare

selfgap deploys as an Astro Cloudflare Worker with Workers Static Assets and a provisionable `SESSION` KV namespace.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https%3A%2F%2Fgithub.com%2Fethanolivertroy%2Fopen-ctrl-tools%2Ftree%2Fmain%2Fapps%2Fselfgap)

Or from a checkout:

```bash
cd apps/selfgap
npm ci
npm run deploy
```

Wrangler authenticates the operator and deploys into the selected Cloudflare account. No account-specific KV namespace ID is committed; Wrangler and the Deploy Button provision `SESSION` in the target account.

For **Cloudflare Workers Builds**, connect `ethanolivertroy/open-ctrl-tools` with:

- **Root directory:** `apps/selfgap`
- **Build watch paths:** `apps/selfgap/*`
- **Build command:** `npm run build`
- **Deploy command:** `npx wrangler deploy`

`astro.config.mjs` sets `site` to `https://selfgap.app` for canonical URLs and the sitemap. Change it to your own origin when you self-host.

## Cloudflare for Government boundary

The FedRAMP Marketplace lists Workers, Workers KV, R2, Cloudflare Access, Durable Objects, Hyperdrive, and other named services within the **Cloudflare for Government - High** certified service offering:

<https://www.fedramp.gov/marketplace/products/FR2000863987A/>

That supports deploying selfgap into a customer's correctly provisioned Cloudflare for Government environment. It does not make selfgap FedRAMP authorized, and an ordinary commercial Cloudflare account does not inherit the government authorization boundary. Workers Static Assets is not presented here as an independently named Marketplace service.

## Project structure

```text
src/pages/assess.astro                            Assessment entry point
src/components/assessment/                       Assessment UI and reports
src/lib/assessment-transfer.ts                   Portable transfer contract
src/lib/services/assessment-transfer-service.ts  IndexedDB transfer service
src/lib/storage/                                 Browser persistence stores
src/data/                                        Framework/control data and trust profile
src/data/local/                                  Gitignored overlay for licensed standards
src/pages/trust-center.astro                     Public trust-center route
wrangler.jsonc                                   Portable Worker configuration
```

## Security notes

- API/provider keys are excluded from workspace exports by default.
- Imported assessments are validated and written in one IndexedDB transaction.
- Imports never preserve the source assessment ID.
- Public trust-center configuration is isolated from private browser data.
- No assessment record is written to Workers KV by the application.
- AI features are opt-in and use the provider selected by the operator.

## License & notices

Code in `apps/selfgap` is licensed under the [MIT License](./LICENSE). See [`NOTICE`](./NOTICE) for the public-domain status and open-license attributions of the bundled framework data, and for the list of standards that are not redistributed.
