# Package Guidelines

## Scope

This is the `selfgap` package of the `open-ctrl-tools` monorepo: the assessment workspace people run themselves. `apps/myctrl` is a public website and keeps only a stateless gap analysis demo at `/assess` (FedRAMP 20x and NIST CSF 2.0, no free-text input). Anything that captures detail about a real system belongs here: system names, owners, notes, evidence, remediation, reporting, assessment portability, workspace backup, and the trust center. myctrl can still export assessments saved by its earlier workbench in the backup format this app imports, so keep the assessment table names and record shapes in `src/lib/storage-types.ts` compatible with `apps/myctrl/src/lib/storage-types.ts`.

The package is self-contained: its own `package.json`, lockfile, and `wrangler.jsonc`. Do not add a root workspace file or share `node_modules` with other packages.

## Structure

- `src/pages/`: Astro routes and API endpoints.
- `src/components/assessment/`: Assessment UI, workflows, and reports.
- `src/components/preferences/`: Project, provider, backup, and restore controls.
- `src/lib/storage/` and `src/lib/db-runtime.ts`: Browser-local Dexie persistence.
- `src/lib/assessment-transfer.ts`: Portable assessment contract.
- `src/data/`: Framework/control datasets and public trust-center configuration.
- `src/data/local/`: Gitignored overlay for licensed standards. Never commit JSON placed here.
- `src/layouts/` and `src/styles/`: Shared application shell and presentation.
- `public/`: Static PWA and social assets.

## Commands

Run from `apps/selfgap`:

- `npm ci`: Install the locked dependency graph.
- `npm run dev`: Start Astro locally.
- `npm test`: Run Vitest.
- `npm run validate:local`: Validate optional overlay files in `src/data/local/`.
- `npm run build`: Build the Cloudflare Worker and static assets.
- `node scripts/qa_internal_links.mjs`: Check the built site for broken internal links.
- `npm audit --omit=dev --audit-level=high`: Production dependency gate.
- `npx wrangler deploy --dry-run`: Validate the Worker package without deployment.

## Conventions

- TypeScript uses Astro strict configuration and the `@/*` source alias.
- Use two-space indentation and preserve nearby style.
- Keep assessment imports non-destructive and project-scoped.
- Keep provider/API keys excluded from exports unless the user explicitly opts in.
- Never source public trust-center claims from private browser records.
- Do not commit account-specific Cloudflare resource IDs or credentials.

## Data licensing

- `src/data/` holds only public-domain and permissive open-license datasets, the same reviewed set as `apps/myctrl/src/data/`. Keep the two in step when a dataset is refreshed.
- Do not add control text from commercial, proprietary, `CC BY-ND`, or `CC BY-NC-SA` standards. Those stay external references in `src/data/framework-configs.ts` and load only from the local overlay.
- Update [`NOTICE`](./NOTICE) when a bundled dataset or its license changes.

## Completion gates

Run targeted tests while editing, then the full test suite, production build, dependency audit, Wrangler dry run, and the repository secret scan (`gitleaks dir . --config .gitleaks.toml --redact --no-banner` from the repo root) after the final change.

`tsc --noEmit` is not a gate for this package yet: it reports a known backlog of strict-mode errors. Do not add to it, and report the count precisely if you touch it.

Use Conventional Commit prefixes such as `feat(selfgap):`, `fix(selfgap):`, and `chore(selfgap):`.
