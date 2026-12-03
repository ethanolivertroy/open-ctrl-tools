---
name: nist-cmvp-pipeline
description: Build, refresh, or validate a self-hosted NIST CMVP mirror with Firecrawl Local and Python. Use for local scrapes, Modal or GitHub Actions refreshes, GitHub Pages hosting, or connecting cmvp-tui, grclanker, and HTTP clients to the generated API.
---

# NIST CMVP API Pipeline

Run and automate the open-source NIST Cryptographic Module Validation Program (CMVP) scraper, validator, and static JSON API generator in `tools/nist-cmvp-api/` without relying on pre-baked third-party snapshots.

## Why run your own pipeline

NIST CMVP active, historical, and in-process lists change frequently as new validations publish and older certificates sunset. Because `open-ctrl-tools` distributes MIT-licensed pipeline code rather than a 60 MB frozen snapshot containing scraped vendor contact details and Security Policy PDF extractions, agents and operators generate fresh `api/` outputs directly from NIST (`csrc.nist.gov`) into their own local workspace or dedicated GitHub Pages mirror repository.

## 1. Prepare the scraper terminal

The pinned dependencies target **CPython 3.12 on Linux x86_64**. From the `open-ctrl-tools` root, open a terminal for the scraper. In a standalone mirror, start in the directory containing `scraper.py` and skip the `cd` line.

```bash
cd tools/nist-cmvp-api
python3.12 -m venv .venv-run
. .venv-run/bin/activate
python -m pip install --require-hashes -r requirements.lock
```

If you are changing the scraper, the package README also has the lint, test, and dependency audit commands. [Local development and verification](../../README.md#local-development--verification)

## 2. Configure mirror URLs

Set the URL for generated links in the scraper terminal. For a local mirror served on port 8080, use `export CMVP_PUBLIC_BASE_URL=http://127.0.0.1:8080`. For GitHub Pages, substitute the owner's name and repository in both values below.

```bash
export CMVP_PUBLIC_BASE_URL="https://<your-org>.github.io/<your-cmvp-repo>"
export CMVP_REPO_URL="https://github.com/<your-org>/<your-cmvp-repo>"
```

If omitted, `scraper.py` defaults to `https://ethanolivertroy.github.io/nist-cmvp-api` and `https://github.com/ethanolivertroy/nist-cmvp-api`.

## 3. Choose a scrape mode

**Firecrawl Local is the default for a full scrape.** On the same machine, open a separate terminal for the service. With Cargo and a C compiler installed, run the following commands. The server runs locally without an API key.

```bash
cargo install --locked --version 0.1.1 firecrawl-local
FIRECRAWL_CLOUD=off firecrawl-local serve
```

Leave the server running. Back in the **original scraper terminal**, check that `/health` reports `"engine": "firecrawl-local"` and `"status": "ok"`, then start the scrape.

```bash
curl -fsS http://127.0.0.1:3002/health
python -u scraper.py
```

The scraper detects Firecrawl automatically and uses it for certificate pages and Security Policy PDFs. For an existing server at another address, set `FIRECRAWL_LOCAL_URL` in the scraper terminal and check that server's `/health`. If the service is unavailable, the scraper uses Crawl4AI if installed and PyMuPDF otherwise.

For a different kind of run, choose the corresponding command in the scraper terminal.

| Run | Command |
| --- | --- |
| Catalog only, skipping PDF extraction | `SKIP_ALGORITHMS=1 python -u scraper.py` |
| Parse PDFs locally with PyMuPDF | `ALGORITHM_SOURCE=security_policy_pdf python -u scraper.py` |
| Use Crawl4AI | `ALGORITHM_SOURCE=crawl4ai python -u scraper.py` |

For a sharded scrape on Modal, the catalog and shard workers need a reachable Firecrawl Local service to select it. The package README covers worker setup, the reusable volume, and downloading the generated archive. [Modal remote runs](../../README.md#modal-remote-runs)

## 4. Validate the output and check the extractor

The scraper writes to `api/` in its working directory. After the first scrape, check the schema and source, then inspect the run metadata and quality checks.

```bash
python validate_api.py --root . --require-current-schema --require-supported-algorithm-source
jq '{algorithm_source, total_certificate_details}' api/metadata.json
jq '.update_monitor.checks[] | select(.status != "pass")' api/data-quality.json
```

The run's `algorithm_source` shows which backend was selected. In each `api/certificates/<number>.json`, `.certificate.algorithm_extraction.source` identifies the extractor that supplied that record, including cached and fallback results.

A first run starts with an empty cache. The `html_cache_reuse_rate` check expects a refresh to reuse at least 90% of certificate pages. If this is the only warning, keep `api/` and repeat the same scrape command once in the same directory with `FULL_REFRESH` unset. Check any other warnings individually. Before publishing, run the strict validator on the refreshed output.

```bash
python validate_api.py \
  --root . \
  --require-current-schema \
  --require-supported-algorithm-source \
  --require-data-quality-pass
```

For Modal downloads unpacked into `/tmp/cmvp-run`, pass `--root /tmp/cmvp-run`.

## 5. Automate weekly refreshes on GitHub Pages

To host a continuously refreshed mirror in a separate data repository, use the following setup.

1. Copy the tracked contents of `tools/nist-cmvp-api/` into the mirror repository root. Keep `skills/nist-cmvp-pipeline/` so its users get this guide.
2. Ensure `.gitignore` in that mirror repository does **not** ignore `api/`, `openapi.json`, `llms.txt`, `llms-full.txt`, or `index.html`.
3. Copy the two workflow templates into `.github/workflows/`:
   - `workflows/update-cmvp-api.yml.example` -> `.github/workflows/update-cmvp-api.yml`
   - `workflows/data-freshness.yml.example` -> `.github/workflows/data-freshness.yml`
4. Include the strictly validated `api/`, `openapi.json`, `llms.txt`, `llms-full.txt`, and `index.html` for the mirror's own URL in its initial commit. The first Actions refresh uses this cache for the same quality checks as subsequent refreshes.
5. Enable GitHub Actions write permissions and GitHub Pages on `main` (root `/`). Run **Update NIST CMVP Data** to refresh the snapshot, or let the weekly schedule run it.

The workflow provisions Firecrawl Local by default. A mirror operator can pin another backend with the GitHub Actions repository variable `CMVP_ALGORITHM_SOURCE`.

## 6. Connect downstream tools

For local lookups, run `python3 -m http.server 8080 --bind 127.0.0.1` from the directory **containing** `api/`. In the client terminal, use `export CMVP_API_BASE_URL=http://127.0.0.1:8080/api`. For a hosted mirror, use its public API URL.

- **grclanker** (`cmvp_*` tools):

  ```bash
  export CMVP_API_BASE_URL="https://<your-org>.github.io/<your-cmvp-repo>/api"
  ```

- **Direct `curl` / `jq` lookups:**

  ```bash
  curl -s "${CMVP_API_BASE_URL}/modules.json" | jq '.modules[] | select(."Vendor Name" | contains("OpenSSL"))'
  curl -s "${CMVP_API_BASE_URL}/certificates/index.json" | jq '.certificates[:5]'
  curl -s "${CMVP_API_BASE_URL}/data-quality.json" | jq '{status: .update_monitor.status, summary}'
  ```
