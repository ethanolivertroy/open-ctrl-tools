#!/usr/bin/env python3
"""Build data.json for the demo from a real scraper run.

Everything the video shows as terminal output, a file listing, certificate
JSON, or a query result comes from the run directory; nothing is typed in by
hand. The run directory is a copy of tools/nist-cmvp-api after `scraper.py`
has written `api/`, plus three captures made during that run:

    scrape.tsv    scraper output, one "<elapsed seconds>\t<line>" per row
    serve.log     output of `firecrawl-local serve`
    health.json   body of GET /health

    python3 build_data.py /path/to/run
"""

import json
import re
import subprocess
import sys
import time
from pathlib import Path

RUN = Path(sys.argv[1]).resolve()
API = RUN / "api"
OUT = Path(__file__).resolve().parent / "data.json"
PYTHON = RUN / ".venv-run/bin/python"

PROMPT_PATH = "tools/nist-cmvp-api/AGENTS.md"
PROMPT = (
    f"Follow {PROMPT_PATH} to build a local NIST CMVP mirror with Firecrawl Local. "
    "Validate it and show me where the certificate JSON files are."
)
SAMPLE_CERT = "5586"
LOOKUP_CERT = "4407"
POLICY_BASE = "https://csrc.nist.gov/CSRC/media/projects/cryptographic-module-validation-program/documents/security-policies/"


def load(name):
    return json.loads((API / name).read_text())


def sh(cmd):
    """Run a shell command in the run directory; return (stdout lines, seconds)."""
    start = time.perf_counter()
    proc = subprocess.run(["bash", "-c", cmd], cwd=RUN, capture_output=True, text=True, check=True)
    return proc.stdout.rstrip("\n").split("\n"), time.perf_counter() - start


def read_log():
    rows = []
    for raw in (RUN / "scrape.tsv").read_text().splitlines():
        stamp, _, text = raw.partition("\t")
        rows.append((float(stamp), text))
    return rows


def listed(rows, pattern):
    """A count the scraper reported finding on NIST, e.g. 'Found 771 modules on page'."""
    for _, text in rows:
        match = re.search(pattern, text)
        if match:
            return int(match.group(1))
    raise SystemExit(f"scrape.tsv has no line matching {pattern!r}")


def scrape_lines(rows):
    """Pick the lines worth showing from the real scraper log."""
    notices = sum(t.startswith(("Warning:", "Error")) or "Deferred certificate" in t for _, t in rows)
    notice_every = max(1, notices // 10)
    saved_every = max(1, sum(t.startswith("Saved:") for _, t in rows) // 8)
    keep, notice_seen, saved_seen = [], 0, 0
    for stamp, text in rows:
        if not text.strip() or set(text.strip()) == {"="}:
            continue
        if "fitz" in text or "developer.mozilla.org" in text or "MuPDF error" in text:
            continue
        kind = "out"
        if "Progress:" in text or re.match(r"\s*(Found|Total) ", text) or re.match(r"\s+- ", text):
            kind = "hi"
        elif text.startswith(("Scraping completed", "Output files saved")):
            kind = "ok"
        elif text.startswith(("Warning:", "Error", "Attempt")) or "Deferred certificate" in text:
            # The log repeats these thousands of times; show a steady sample.
            notice_seen += 1
            if notice_seen % notice_every:
                continue
            kind = "warn"
            text = text.replace(POLICY_BASE, "")
        elif text.startswith("Saved:"):
            saved_seen += 1
            if saved_seen % saved_every:
                continue
            kind = "dim"
        elif text.startswith(("Generating", "Note:", "Fetching", "Loaded")):
            kind = "dim"
        keep.append({"text": text.rstrip(), "kind": kind})
    return keep


def tree(meta):
    def size(path):
        n = path.stat().st_size
        return f"{n / 1e6:.1f} MB" if n >= 1e6 else f"{n / 1e3:.0f} KB"

    numbered = sorted((p for p in (API / "certificates").glob("*.json") if p.stem.isdigit()), key=lambda p: int(p.stem))
    return [
        {"kind": "f", "text": "modules.json", "note": f"{meta['total_modules']:,} active"},
        {"kind": "f", "text": "historical-modules.json", "note": f"{meta['total_historical_modules']:,}"},
        {"kind": "f", "text": "modules-in-process.json", "note": f"{meta['total_modules_in_process']:,}"},
        {"kind": "f", "text": "algorithms.json", "note": size(API / "algorithms.json")},
        {"kind": "f", "text": "data-quality.json", "note": "run checks"},
        {"kind": "f", "text": "metadata.json", "note": "source + counts"},
        {"kind": "d", "text": "indexes/", "note": "vendor, status, standard"},
        {"kind": "d", "text": "schemas/", "note": "JSON Schema"},
        {"kind": "d", "text": "certificates/", "note": f"{len(numbered):,} files"},
        {"kind": "f", "text": f"  {numbered[-1].name}", "note": ""},
        {"kind": "f", "text": f"  {numbered[-2].name}", "note": ""},
        {"kind": "n", "text": "  …", "note": ""},
    ]


def sample(cert_number):
    cert = load(f"certificates/{cert_number}.json")["certificate"]
    picked = {
        "certificate_number": cert.get("certificate_number"),
        "vendor_name": cert.get("vendor_name"),
        "module_name": cert.get("module_name"),
        "standard": cert.get("standard"),
        "status": cert.get("status"),
        "overall_level": cert.get("overall_level"),
        "validation_date": cert.get("validation_date"),
        "sunset_date": cert.get("sunset_date"),
        "module_type": cert.get("module_type"),
        "algorithms": cert.get("algorithms"),
        "algorithm_extraction": {"source": (cert.get("algorithm_extraction") or {}).get("source")},
    }
    picked = {k: v for k, v in picked.items() if v not in (None, [], {})}
    text = json.dumps(picked, indent=2)
    if picked.get("algorithms"):
        text = re.sub(r'"algorithms": \[.*?\]', '"algorithms": ' + json.dumps(picked["algorithms"]), text, flags=re.S)
    text = re.sub(r'"algorithm_extraction": \{\s*"source": ("[^"]*")\s*\}', r'"algorithm_extraction": { "source": \1 }', text)
    return {"path": f"api/certificates/{cert_number}.json  (selected fields)", "lines": text.split("\n")}


def wall(count=64):
    """Real rows for the ledger behind the opening number: an even sample across every certificate kept."""
    rows = load("modules.json")["modules"] + load("historical-modules.json")["modules"]
    rows.sort(key=lambda m: -int(m["Certificate Number"]))
    step = max(1, len(rows) // count)
    return [[f"#{m['Certificate Number']}", m["Vendor Name"], m["status"]] for m in rows[::step][:count]]


def questions():
    out = []

    # 1. One product name, every certificate, active or not.
    cmd = (
        "jq -r '.modules[] | select(.module_name==\"OpenSSL FIPS Provider\") | "
        "[.\"Certificate Number\", .\"Vendor Name\", .standard, .status, .sunset_date] | @tsv' "
        "api/modules.json api/historical-modules.json"
    )
    lines, secs = sh(cmd)
    rows = []
    for ln in lines:
        cert, vendor, standard, status, sunset = (ln.split("\t") + [""] * 5)[:5]
        rows.append([f"#{cert}", vendor, standard, {"v": status, "c": "focal" if status == "Active" else "quiet"}, sunset or "—"])
    rows.sort(key=lambda r: (r[3]["v"] != "Active", -int(r[0][1:])))
    active = [r for r in rows if r[3]["v"] == "Active"]
    out.append({
        "q": "Is the <em>OpenSSL FIPS Provider</em> still valid?",
        "cmd": cmd, "secs": secs,
        "cols": ["Certificate", "Vendor", "Standard", "Status", "Sunset"],
        "grid": "210px 1fr 250px 220px 220px", "cls": ["m", "s", "", "", "m"],
        "rows": rows[:6],
        "verdict": f"{len(active)} active: {' and '.join(r[0] for r in active)}. The other {len(rows) - len(active)} are historical.",
        "mood": "good" if active else "warn",
    })

    # 2. A vendor quotes a certificate number: look it up.
    fields = ["vendor_name", "module_name", "standard", "status", "overall_level", "validation_date"]
    cmd = f"jq '.certificate | {{{', '.join(fields)}}}' api/certificates/{LOOKUP_CERT}.json"
    lines, secs = sh(cmd)
    record = json.loads("\n".join(lines))
    status = record["status"]
    rows = [[k, {"v": str(v), "c": "focal" if k == "status" else ""}] for k, v in record.items()]
    out.append({
        "q": f"A vendor cites certificate <em>#{LOOKUP_CERT}</em>. Still good?",
        "cmd": cmd, "secs": secs,
        "cols": ["Field", "Value"],
        "grid": "420px 1fr", "cls": ["m s", ""],
        "rows": rows,
        "verdict": f"#{LOOKUP_CERT} is {status.lower()}. It is {'on' if status == 'Active' else 'off'} NIST's active list.",
        "mood": "good" if status == "Active" else "warn",
    })

    # 3. Algorithm coverage pulled out of the Security Policy PDFs.
    cmd = (
        "jq -r '.modules[] | select(.algorithms // [] | index(\"ML-KEM\")) | "
        "[.\"Certificate Number\", .\"Vendor Name\", .module_name, .sunset_date] | @tsv' api/modules.json"
    )
    lines, secs = sh(cmd)
    lines = [ln for ln in lines if ln]
    rows = []
    for ln in lines[:6]:
        cert, vendor, module, sunset = ln.split("\t")
        rows.append([f"#{cert}", vendor, module, sunset])
    out.append({
        "q": "Who has post-quantum <em>ML-KEM</em> validated?",
        "cmd": cmd, "secs": secs,
        "cols": ["Certificate", "Vendor", "Module", "Sunset"],
        "grid": "200px 470px 1fr 210px", "cls": ["m", "s", "", "m"],
        "rows": rows,
        "verdict": f"{len(lines)} active modules with ML-KEM found.",
        "mood": "good" if lines else "warn",
    })

    for q in out:
        secs = q.pop("secs")
        took = f"{secs * 1000:.0f} ms" if secs < 1 else f"{secs:.1f} s"
        q["timing"] = f"answered in {took} from local JSON"
    return out


def main():
    meta = load("metadata.json")
    quality = load("data-quality.json")
    rows = read_log()
    active = listed(rows, r"Found (\d+) modules on page")
    historical = listed(rows, r"Found (\d+) historical modules on page")
    validate_cmd = "python validate_api.py --root . --require-current-schema --require-supported-algorithm-source"
    validate_out, _ = sh(validate_cmd.replace("python ", f"{PYTHON} ", 1) + " 2>&1")

    data = {
        "generated_at": meta["generated_at"],
        "counts": {
            # What NIST lists, as the scraper found it.
            "active": active,
            "historical": historical,
            "listed": active + historical,
            "inProcess": meta["total_modules_in_process"],
            # What this run wrote, and what it set aside.
            "details": meta["total_certificate_details"],
            "deferred": quality["summary"]["deferred"],
        },
        "prompt": PROMPT,
        "promptPath": PROMPT_PATH,
        "serve": {
            "cmd": "FIRECRAWL_CLOUD=off firecrawl-local serve",
            "out": [{"text": t, "kind": "dim"} for t in (RUN / "serve.log").read_text().splitlines()[:2]],
        },
        "health": {
            "cmd": "curl -fsS http://127.0.0.1:3002/health",
            "out": [{"text": (RUN / "health.json").read_text().strip(), "kind": "ok"}],
        },
        "scrape": {"cmd": "python -u scraper.py", "out": scrape_lines(rows), "seconds": round(rows[-1][0])},
        "validate": {"cmd": validate_cmd, "out": [{"text": t, "kind": "ok"} for t in validate_out if t.strip()]},
        "wall": wall(),
        "tree": tree(meta),
        "sample": sample(SAMPLE_CERT),
        "questions": questions(),
        "note": (
            "Not affiliated with NIST. Confirm a certificate on the official CMVP site before you rely on it."
        ),
    }
    OUT.write_text(json.dumps(data, indent=2) + "\n")
    print(f"Wrote {OUT}: {len(data['scrape']['out'])} log lines from a {data['scrape']['seconds']}s run")
    print(json.dumps(data["counts"]))
    for q in data["questions"]:
        print(f"- {re.sub('<[^>]+>', '', q['q'])} -> {q['verdict']} ({q['timing']})")


if __name__ == "__main__":
    main()
