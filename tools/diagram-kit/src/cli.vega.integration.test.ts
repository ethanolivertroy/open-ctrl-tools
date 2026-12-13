import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { tempDir } from "./testFixtures.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const bin = join(root, "bin", "diagram-kit");

// Each CLI call starts a fresh Node process that loads tsx and the icon sets, about half a second apiece.
const CLI_TIMEOUT_MS = 30_000;

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(bin, args, { encoding: "utf8" });
}

function burndown(): { dir: string; chart: string } {
  const dir = tempDir("cli-vega");
  const chart = join(dir, "burndown.vl.json");
  copyFileSync(join(root, "examples", "charts", "sla-burndown.vl.json"), chart);
  return { dir, chart };
}

describe("cli --engine vega", () => {
  it("is listed with what it is for", { timeout: CLI_TIMEOUT_MS }, () => {
    expect(run("engines").stdout).toMatch(/^vega\s+available \(6\.5\.0\)\s+Vega-Lite .*burn-downs/m);
    const vega = JSON.parse(run("engines", "vega", "--json").stdout) as Record<string, unknown>;
    expect(vega).toMatchObject({ id: "vega", inputs: ["text"], features: [], status: { available: true } });
  });

  it("renders a .vl.json to SVG, PNG, and PDF beside it", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, chart } = burndown();
    for (const ext of ["svg", "png", "pdf"]) {
      const result = run("render", chart, "--engine", "vega", "--format", ext);
      expect(result.status, result.stderr).toBe(0);
      expect(existsSync(join(dir, `burndown.${ext}`))).toBe(true);
    }
    expect(readFileSync(join(dir, "burndown.svg"), "utf8")).toContain("<title>Pen test remediation burn-down</title>");
  });

  it("points native users at vega and refuses model-only features", { timeout: CLI_TIMEOUT_MS }, () => {
    const { chart } = burndown();
    const native = run("render", chart);
    expect(native.status).toBe(1);
    expect(native.stderr).toContain("the native engine does not draw Vega-Lite; use --engine vega");
    const audit = run("check", chart, "--engine", "vega", "--for-audit");
    expect(audit.status).toBe(1);
    expect(audit.stderr).toMatch(/does not support GRC metadata and audit checks.*use --engine native/);
  });

  it("checks a spec, reporting brand warnings and refusing remote data", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, chart } = burndown();
    const branded = run("check", chart, "--engine", "vega", "--brand", "northwind", "--strict");
    expect(branded.status).toBe(1);
    expect(branded.stderr).toMatch(/brand-off-palette/);
    const remote = join(dir, "remote.vl.json");
    writeFileSync(remote, JSON.stringify({ data: { url: "https://example.com/findings.csv" }, mark: "bar" }));
    const refused = run("render", remote, "--engine", "vega");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("renders inline data only");
  });
});
