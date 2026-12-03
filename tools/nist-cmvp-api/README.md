# NIST CMVP API

Self-hosted Python scraper, validator, Modal sharded runner, GitHub Actions workflow templates, and Agent Skill for building a static JSON API mirror of the [NIST Cryptographic Module Validation Program (CMVP)](https://csrc.nist.gov/projects/cryptographic-module-validation-program).

> **Code-only in `open-ctrl-tools`:** This monorepo distributes the MIT-licensed pipeline (`scraper.py`, `validate_api.py`, `modal_scrape.py`, tests, workflow templates, and agent skill) rather than committing a 60 MB frozen scrape snapshot (`api/` and `data/cmvp.db`). Generated datasets contain scraped vendor contact metadata and algorithm extractions parsed from vendor-authored Security Policy PDFs, and CMVP data updates continuously—so running the pipeline yourself (locally, on Modal, or in a dedicated GitHub Pages repo) gives you fresh data on your own schedule.
>
> For quick read-only lookups against the historical archived snapshot, see [`https://ethanolivertroy.github.io/nist-cmvp-api/`](https://ethanolivertroy.github.io/nist-cmvp-api/).

## Features

- Scrapes active FIPS 140-2/140-3 validated modules, historical/revoked modules, and modules in process from `csrc.nist.gov`
- Prefers Firecrawl Local for certificate pages and Security Policy PDFs. The generated API records which extractor supplied each certificate's algorithm data.
- Generates per-certificate detail records (`api/certificates/{certificate}.json`), discovery indexes (`api/certificates/index.json`, `api/indexes/*.json`), OpenAPI 3.0.3 (`openapi.json`), JSON Schemas (`api/schemas/*.schema.json`), `llms.txt` / `llms-full.txt`, `api/docs.md`, `api/examples.json`, `api/data-quality.json`, and `api/changes.json`
- Includes reusable GitHub Actions workflow templates (`workflows/`) and an Agent Skill (`skills/nist-cmvp-pipeline/SKILL.md`) so coding agents can stand up and refresh a mirror automatically

## Agent Skill

From this package directory or the root of a standalone mirror, give your coding agent this prompt.

> Follow `skills/nist-cmvp-pipeline/SKILL.md` to build a local NIST CMVP mirror with Firecrawl Local. Validate the output, show me where the certificate JSON files are, and tell me which extractor read the security policies.

Install or point your coding agent (Pi, Claude Code, Codex, OpenCode, Cursor) at [`skills/nist-cmvp-pipeline/SKILL.md`](skills/nist-cmvp-pipeline/SKILL.md) for end-to-end instructions covering:

- Credential-free lint, pytest, and `pip-audit` verification
- Configuring `CMVP_PUBLIC_BASE_URL` and `CMVP_REPO_URL`
- Running local or Modal sharded scrapes and validating artifacts with `validate_api.py`
- Setting up automated weekly GitHub Actions refreshes + GitHub Pages in a dedicated mirror repository
- Pointing `grclanker` (`CMVP_API_BASE_URL`) or HTTP clients at your self-hosted mirror

## Generated API Surface

Once `scraper.py` runs, it writes the following endpoints relative to your root output directory (with `Base URL` set via `CMVP_PUBLIC_BASE_URL`, defaulting to `https://ethanolivertroy.github.io/nist-cmvp-api`):

| Endpoint | Description |
|----------|-------------|
| `api/modules.json` | Validated cryptographic modules with algorithms and security policy URLs |
| `api/historical-modules.json` | Expired/revoked modules with security policy URLs |
| `api/modules-in-process.json` | Modules currently in validation |
| `api/algorithms.json` | Algorithm summary with usage statistics across all certificates |
| `api/metadata.json` | Dataset info (last update, counts, feature flags, extraction metrics) |
| `api/index.json` | API index with all endpoints, schema links, and feature flags |
| `api/data-quality.json` | Latest run quality report, cache reuse checks, misses, refreshes, fallbacks, and changed certificates |
| `api/changes.json` | Incremental diff feed across recent runs (`max_runs: 26`) |
| `api/examples.json` | `curl`, Python, JavaScript, and agent-oriented lookup examples |
| `api/indexes/vendors.json` | Certificate references keyed by vendor name |
| `api/indexes/algorithms.json` | Certificate references keyed by extracted algorithm category |
| `api/indexes/statuses.json` | Certificate references keyed by status |
| `api/indexes/standards.json` | Certificate references keyed by FIPS standard |
| `api/schemas/*.schema.json` | JSON Schemas (Draft 2020-12) for response validation |
| `api/certificates/index.json` | Compact discovery index for every per-certificate detail file |
| `api/certificates/{certificate}.json` | Structured detail record for one CMVP certificate |
| `api/docs.md` | Markdown endpoint reference with examples |
| `openapi.json` | OpenAPI 3.0.3 schema |
| `llms.txt` / `llms-full.txt` | Compact and complete single-file agent discovery references |

## Local Development & Verification

The checked-in transitive hash locks target **CPython 3.12 on Linux x86_64**.

```bash
python3.12 -m venv .venv
. .venv/bin/activate
python -m pip install --require-hashes -r requirements-dev.lock

# Credential-free checks; these do not scrape or deploy
python -m ruff check .
python -m pytest test_scraper.py -q

# Audit the complete, already-resolved locks; no advisory is excluded
python -m pip_audit --require-hashes --disable-pip -r requirements-dev.lock
python -m pip_audit --require-hashes --disable-pip -r requirements.lock
```

For full runtime verification (Crawl4AI + PyMuPDF + NLTK), install `requirements.lock` into a separate environment:

```bash
python3.12 -m venv .venv-run
. .venv-run/bin/activate
python -m pip install --require-hashes -r requirements.lock
```

Regenerate locks after a reviewed dependency change (verified with `uv`):

```bash
uv pip compile requirements.txt --python-version 3.12 --python-platform x86_64-unknown-linux-gnu --generate-hashes --no-header -o requirements.lock
uv pip compile requirements-dev.txt --python-version 3.12 --python-platform x86_64-unknown-linux-gnu --generate-hashes --no-header -o requirements-dev.lock
```

## Self-Hosting & Live Scraping

Start the Firecrawl service in a separate terminal first. In the scraper terminal, set your mirror URLs and run the first build with the Python environment active. [Firecrawl Local setup](#firecrawl-local)

```bash
export CMVP_PUBLIC_BASE_URL="https://<your-org>.github.io/<your-cmvp-repo>"
export CMVP_REPO_URL="https://github.com/<your-org>/<your-cmvp-repo>"

# Full scraper (automatically selects the available backend)
python -u scraper.py

# Validate the first build
python validate_api.py --root . --require-current-schema --require-supported-algorithm-source
```

Before publishing, validate the cached refresh with `--require-data-quality-pass`. The agent guide covers the initial cache-reuse warning and how to inspect extraction results. [Validate the output and check the extractor](skills/nist-cmvp-pipeline/SKILL.md#4-validate-the-output-and-check-the-extractor)

### Firecrawl Local

Firecrawl Local is the preferred backend. The scraper checks its health endpoint once at startup and selects it when ready. If the service is unavailable, the scraper uses Crawl4AI if installed and PyMuPDF otherwise. Explicit source settings, database imports and catalog-only runs skip the health check.

Firecrawl fetches certificate detail pages as raw HTML and turns linked Security Policy PDFs into Markdown tables. The scraper reads the approved-algorithm columns, including older policies that put the CAVP certificate number first. The CMVP catalog supplies the URLs, so each run fetches only the records that need refreshing.

With Rust and a C compiler installed, start the local service in a separate terminal. Set `FIRECRAWL_CLOUD=off` **on the server** to disable cloud fallback. Local requests work without an API key. See the [Firecrawl Local installation guide](https://github.com/firecrawl/firecrawl/tree/main/apps/local#install).

```bash
cargo install --locked --version 0.1.1 firecrawl-local
FIRECRAWL_CLOUD=off firecrawl-local serve
```

Leave the service running. Return to the scraper terminal where the Python environment is active and the mirror URLs are set.

```bash
python -u scraper.py
```

If Firecrawl cannot read a certificate page, the scraper fetches it directly from NIST. If a PDF scrape fails or yields no usable rows, PyMuPDF gets the next attempt. The certificate's `algorithm_extraction` records the source that supplied the data and the attempts made during a refresh. Routine runs reuse successful cached extractions and retry empty results when switching to Firecrawl Local. For a fresh comparison, run in a separate output directory with `FULL_REFRESH=1`.

### Automated GitHub Pages Mirror

To schedule automated weekly refreshes in your own standalone mirror repository:

1. Copy the tracked contents of `tools/nist-cmvp-api/` into the root of a dedicated mirror repository, including `skills/nist-cmvp-pipeline/` and `workflows/`.
2. Remove the generated-artifact ignores (`api/`, `index.html`, `llms.txt`, `llms-full.txt`, `openapi.json`) from that repository's `.gitignore`.
3. Copy [`workflows/update-cmvp-api.yml.example`](workflows/update-cmvp-api.yml.example) to `.github/workflows/update-cmvp-api.yml` and [`workflows/data-freshness.yml.example`](workflows/data-freshness.yml.example) to `.github/workflows/data-freshness.yml`.
4. Include the strictly validated `api/`, `openapi.json`, `llms.txt`, `llms-full.txt`, and `index.html` for your mirror URL in the initial commit. The refresh workflow checks certificate cache reuse and needs this initial snapshot.
5. Enable GitHub Actions write permissions and GitHub Pages (deploy from `main` root).

The mirror's Actions workflow installs and starts Firecrawl Local with cloud fallback disabled by default. If setup fails, automatic selection uses an available Python extractor. To pin another backend, set the repository variable `CMVP_ALGORITHM_SOURCE`, for example to `crawl4ai` or `security_policy_pdf`.

## Modal Remote Runs

Use [Modal](https://modal.com/) for faster parallel sharded scrapes and cache reuse across thousands of certificates:

New Modal runs use the same automatic selection. The stock image includes Crawl4AI and PyMuPDF. For Firecrawl, set `FIRECRAWL_LOCAL_URL` in the Modal worker environment to a service the catalog and shard workers can reach. Set the mirror URLs in that environment too when generating output for a different origin.

```bash
# One-time local CLI setup
python3 -m venv .venv-modal
.venv-modal/bin/python -m pip install modal
.venv-modal/bin/python -m modal setup

# Check remote execution
.venv-modal/bin/python -m modal run modal_scrape.py::smoke
```

For a fresh checkout and an empty volume, seed the cache once with schema and source validation.

```bash
.venv-modal/bin/python -m modal run modal_scrape.py::sharded \
  --shard-count 8 --no-require-data-quality-pass
```

For a strict refresh, reuse the populated volume. Add `--no-update-cache-volume` for a dry run that keeps the previous cache. For a single-container scrape, use `modal_scrape.py::main` and omit `--shard-count`.

```bash
.venv-modal/bin/python -m modal run modal_scrape.py::sharded --shard-count 8
```

Download the archive using the run ID printed by a successful strict refresh.

```bash
run_id="REPLACE_WITH_PRINTED_RUN_ID"
mkdir -p /tmp/cmvp-run
.venv-modal/bin/python -m modal volume get nist-cmvp-api-cache "/runs/$run_id/artifacts.tar.gz" /tmp/cmvp-run/
tar -xzf /tmp/cmvp-run/artifacts.tar.gz -C /tmp/cmvp-run/
python validate_api.py \
  --root /tmp/cmvp-run \
  --require-current-schema \
  --require-supported-algorithm-source \
  --require-data-quality-pass

```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `CMVP_PUBLIC_BASE_URL` | `https://ethanolivertroy.github.io/nist-cmvp-api` | Base URL embedded in OpenAPI, schemas, docs, and examples |
| `CMVP_REPO_URL` | `https://github.com/ethanolivertroy/nist-cmvp-api` | Repository URL linked in OpenAPI and `index.html` |
| `NIST_SEARCH_PATH` | `/all` | Override the CMVP search path for modules |
| `SKIP_ALGORITHMS` | `0` | Set to `1` to skip algorithm/detail extraction |
| `ALGORITHM_SOURCE` | `auto` | Prefer a running Firecrawl Local server, followed by Crawl4AI and PyMuPDF. Override with `firecrawl_local`, `crawl4ai`, `security_policy_pdf`, `database`, or `none`. The legacy `firecrawl` spelling retains its Crawl4AI/PyMuPDF behavior. |
| `FIRECRAWL_LOCAL_URL` | `http://127.0.0.1:3002` | Origin of the Firecrawl Local server used for detection and scraping |
| `CMVP_DB_PATH` | - | Path to `cmvp.db` for algorithm import (fastest override) |
| `CERT_FETCH_CONCURRENCY` | `8` | Concurrent certificate detail page fetches |
| `PDF_FETCH_CONCURRENCY` | `32` | Concurrent Security Policy PDF fetches/parses |
| `CERT_PROCESS_TIMEOUT` | `900` | Per-certificate processing timeout in seconds |
| `FULL_REFRESH` | `0` | Set to `1` to bypass reuse of previously generated outputs |

## License

MIT License — see [LICENSE](LICENSE).

## Related Projects

- [`cmvp-tui`](../cmvp-tui) - Terminal UI for searching NIST CMVP validated cryptographic modules
- [NIST-CMVP-ReportGen](https://github.com/ethanolivertroy/NIST-CMVP-ReportGen) - Companion CMVP reporting CLI with local PDF indexing and search
