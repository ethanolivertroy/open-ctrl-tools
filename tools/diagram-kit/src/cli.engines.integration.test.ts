import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { locatePlantuml } from "./engines/plantuml.js";
import { tempDir } from "./testFixtures.js";

const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "diagram-kit");

// Each CLI call starts a fresh Node process that loads tsx and the icon sets, about half a second apiece.
const CLI_TIMEOUT_MS = 30_000;

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(bin, args, { encoding: "utf8" });
}

function pieFile(): { dir: string; pie: string } {
  const dir = tempDir("cli-engines");
  const pie = join(dir, "spend.mmd");
  writeFileSync(pie, 'pie title Spend\n  "Cloud": 3\n  "People": 5\n');
  return { dir, pie };
}

describe("cli --engine", () => {
  it("lists engines and shows one as JSON", { timeout: CLI_TIMEOUT_MS }, () => {
    const list = run("engines");
    expect(list.status).toBe(0);
    expect(list.stdout).toMatch(/^native\s+available/m);
    expect(list.stdout).toMatch(/^pele\s+available \(1\.9\.0\)/m);
    const pele = JSON.parse(run("engines", "pele", "--json").stdout) as Record<string, unknown>;
    expect(pele).toMatchObject({ id: "pele", inputs: ["mermaid"], features: [], status: { available: true } });
    expect(run("engines", "not-an-engine").status).toBe(1);
  });

  it("renders Mermaid with pele and points native users at it", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, pie } = pieFile();
    for (const ext of ["svg", "png", "pdf"]) {
      const out = join(dir, `spend.${ext}`);
      expect(run("render", pie, "--engine", "pele", "-o", out).status).toBe(0);
      expect(existsSync(out)).toBe(true);
    }
    expect(readFileSync(join(dir, "spend.svg"), "utf8")).not.toMatch(/<style|var\(/);
    const native = run("render", pie, "-o", join(dir, "native.svg"));
    expect(native.status).toBe(1);
    expect(native.stderr).toContain("not pie; try --engine pele [unsupported-diagram]\n  pie title Spend\n  ^");
  });

  it("renders .dbml with the dbml engine and points native users at it", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-engines");
    const schema = join(dir, "inventory.dbml");
    writeFileSync(schema, "Table users {\n  id int [pk]\n  email varchar [pii: 'contact']\n}\n");
    for (const ext of ["svg", "png", "pdf"]) {
      const out = join(dir, `inventory.${ext}`);
      expect(run("render", schema, "--engine", "dbml", "-o", out).status).toBe(0);
      expect(existsSync(out)).toBe(true);
    }
    expect(readFileSync(join(dir, "inventory.svg"), "utf8")).toContain(">PII</text>");
    const native = run("render", schema, "-o", join(dir, "native.svg"));
    expect(native.status).toBe(1);
    expect(native.stderr).toContain("the native engine does not draw DBML; use --engine dbml");
    const audit = run("check", schema, "--engine", "dbml", "--for-audit");
    expect(audit.status).toBe(1);
    expect(audit.stderr).toMatch(/dbml engine does not support GRC metadata and audit checks.*use --engine native/);
  });

  it("prints pele's Mermaid errors with a caret", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-engines");
    const bad = join(dir, "bad.mmd");
    writeFileSync(bad, "flowchart LR\n  A --> B\n  B -->>> [[[\n");
    const result = run("render", bad, "--engine", "pele", "-o", join(dir, "bad.svg"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("bad.mmd: line 3, column 8: parse error:");
    expect(result.stderr).toContain("[syntax]\n    B -->>> [[[\n         ^");
    expect(existsSync(join(dir, "bad.svg"))).toBe(false);
  });

  it("refuses model-only features on pele instead of skipping them", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, pie } = pieFile();
    for (const args of [
      ["check", pie, "--engine", "pele", "--for-audit"],
      ["render", pie, "--engine", "pele", "--audit-sidecar", "-o", join(dir, "x.svg")],
      ["render", pie, "--engine", "pele", "--reroute", "-o", join(dir, "x.svg")],
      ["diff", pie, pie, "--engine", "pele"],
      ["export-drawio", pie, "--engine", "pele"],
    ]) {
      const result = run(...args);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr, args.join(" ")).toMatch(/the pele engine does not support .*; use --engine native/);
    }
    expect(existsSync(join(dir, "x.svg"))).toBe(false);
  });

  it("checks that Mermaid compiles with pele and says layout checks do not apply", { timeout: CLI_TIMEOUT_MS }, () => {
    const { pie } = pieFile();
    const result = run("check", pie, "--engine", "pele");
    expect(result.status).toBe(0);
    expect(result.stderr + result.stdout).toContain("the pele engine has no layout checks");
  });

  it("names the engines it knows for an unknown one", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, pie } = pieFile();
    const result = run("render", pie, "--engine", "not-an-engine", "-o", join(dir, "x.svg"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown engine "not-an-engine"; available: native, pele, drawio, graphviz, d2, dbml, plantuml');
  });
});

describe("cli --engine drawio", () => {
  function flowFile(): { dir: string; flow: string } {
    const dir = tempDir("cli-drawio");
    const flow = join(dir, "change.mmd");
    writeFileSync(flow, "flowchart LR\n  A[Request] --> B[Approve]\n  B --> C[Deploy]\n");
    return { dir, flow };
  }

  it("is listed with what it is for and the formats it writes", { timeout: CLI_TIMEOUT_MS }, () => {
    expect(run("engines").stdout).toMatch(/^drawio\s+available\s+.*edit the diagram by hand in draw\.io/m);
    const drawio = JSON.parse(run("engines", "drawio", "--json").stdout) as Record<string, unknown>;
    expect(drawio).toMatchObject({ id: "drawio", formats: ["drawio", "svg", "png", "pdf"], status: { available: true } });
    expect(run("engines", "drawio").stdout).toContain("Writes: .drawio, SVG, PNG, PDF (default .drawio)");
  });

  it("writes a .drawio by default and draws a .drawio back to SVG", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, flow } = flowFile();
    expect(run("render", flow, "--engine", "drawio").status).toBe(0);
    const written = join(dir, "change.drawio");
    expect(readFileSync(written, "utf8")).toContain('value="Approve"');
    const svg = join(dir, "back.svg");
    expect(run("render", written, "--engine", "drawio", "-o", svg).status).toBe(0);
    expect(readFileSync(svg, "utf8")).toContain("Approve");
  });

  it("refuses to overwrite a .drawio source file in place", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, flow } = flowFile();
    const written = join(dir, "change.drawio");
    expect(run("render", flow, "--engine", "drawio", "-o", written).status).toBe(0);
    const original = `${readFileSync(written, "utf8")}<!-- keep -->`;
    writeFileSync(written, original);

    const implicit = run("render", written, "--engine", "drawio");
    expect(implicit.status).toBe(1);
    expect(implicit.stderr).toContain("refusing to overwrite input file");
    expect(readFileSync(written, "utf8")).toBe(original);

    const explicit = run("render", written, "--engine", "drawio", "-o", written);
    expect(explicit.status).toBe(1);
    expect(explicit.stderr).toContain("refusing to overwrite input file");
    expect(readFileSync(written, "utf8")).toBe(original);
  });

  it("reads .dio files wherever it reads .drawio", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, flow } = flowFile();
    const dio = join(dir, "change.dio");
    expect(run("render", flow, "--engine", "drawio", "-o", join(dir, "change.drawio")).status).toBe(0);
    writeFileSync(dio, readFileSync(join(dir, "change.drawio")));
    const diff = run("diff", dio, dio, "--page", "1");
    expect(diff.stderr).toBe("");
    expect(diff.status).toBe(0);
    expect(run("check", dio, "--engine", "drawio").status).toBe(0);
    expect(run("render", dio, "--engine", "drawio", "-o", join(dir, "dio.svg")).status).toBe(0);
  });

  it("points native users at drawio for .drawio in or out", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, flow } = flowFile();
    const out = run("render", flow, "-o", join(dir, "x.drawio"));
    expect(out.status).toBe(1);
    expect(out.stderr).toContain("use --engine drawio");
    expect(existsSync(join(dir, "x.drawio"))).toBe(false);
  });

  it("refuses --for-audit, naming native", { timeout: CLI_TIMEOUT_MS }, () => {
    const { flow } = flowFile();
    const result = run("check", flow, "--engine", "drawio", "--for-audit");
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/the drawio engine does not support .*; use --engine native/);
  });
});

describe("cli --engine graphviz", () => {
  const example = join(dirname(fileURLToPath(import.meta.url)), "..", "examples", "graphviz", "pytm-dfd.gv");

  it("is listed as available at the pinned version, reading .dot and .gv", { timeout: CLI_TIMEOUT_MS }, () => {
    expect(run("engines").stdout).toMatch(/^graphviz\s+available \(1\.30\.0\)\s+.*terraform graph/m);
    const graphviz = JSON.parse(run("engines", "graphviz", "--json").stdout) as Record<string, unknown>;
    expect(graphviz).toMatchObject({
      id: "graphviz",
      inputs: ["text"],
      languages: [{ id: "dot", name: "Graphviz DOT", extensions: [".dot", ".gv"] }],
      features: [],
      status: { available: true, version: "1.30.0" },
    });
  });

  it("renders DOT to SVG, PNG, and PDF and points native users at it", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-graphviz");
    for (const ext of ["svg", "png", "pdf"]) {
      const out = join(dir, `dfd.${ext}`);
      const result = run("render", example, "--engine", "graphviz", "--brand", "northwind", "-o", out);
      expect(result.status, result.stderr).toBe(0);
      expect(existsSync(out)).toBe(true);
    }
    expect(readFileSync(join(dir, "dfd.svg"), "utf8")).toContain("Northwind payroll: data flow (fictional)");
    const native = run("render", example, "-o", join(dir, "native.svg"));
    expect(native.status).toBe(1);
    expect(native.stderr).toContain("the native engine does not draw Graphviz DOT; use --engine graphviz");
  });

  it("checks that DOT compiles and prints the line of a syntax error", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-graphviz");
    const bad = join(dir, "bad.dot");
    writeFileSync(bad, "digraph {\n  a -> b\n  b -> [\n}\n");
    const ok = run("check", example, "--engine", "graphviz");
    expect(ok.status).toBe(0);
    expect(ok.stderr).toContain("the graphviz engine has no layout checks");
    const result = run("check", bad, "--engine", "graphviz", "--json");
    expect(result.status).toBe(1);
    expect(JSON.parse(result.stdout)[bad][0].message).toContain("DOT syntax error in line 3 near '['");
  });

  it("refuses the features that need diagram-kit's JSON model", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-graphviz");
    for (const args of [
      ["check", example, "--engine", "graphviz", "--for-audit"],
      ["render", example, "--engine", "graphviz", "--audit-sidecar", "-o", join(dir, "x.svg")],
      ["render", example, "--engine", "graphviz", "--reroute", "-o", join(dir, "x.svg")],
      ["diff", example, example, "--engine", "graphviz"],
      ["export-drawio", example, "--engine", "graphviz"],
    ]) {
      const result = run(...args);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr, args.join(" ")).toMatch(/the graphviz engine does not support .*; use --engine native/);
    }
    const drawio = run("render", example, "--engine", "graphviz", "-o", join(dir, "x.drawio"));
    expect(drawio.stderr).toContain("the graphviz engine does not write .drawio; use --engine drawio");
    expect(existsSync(join(dir, "x.svg"))).toBe(false);
  });
});

const d2Installed = (() => {
  try {
    createRequire(import.meta.url).resolve("@d2lang/d2");
    return true;
  } catch {
    return false;
  }
})();

describe("cli --engine d2", () => {
  function d2File(): { dir: string; file: string } {
    const dir = tempDir("cli-d2");
    const file = join(dir, "access.d2");
    writeFileSync(file, "user: Employee {shape: person}\napp: App\nidp: Okta\nuser -> app: HTTPS\napp -> idp: OIDC\n");
    return { dir, file };
  }

  it("refuses --layout on an engine without layouts, naming the engine that has it", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, pie } = pieFile();
    const result = run("render", pie, "--engine", "pele", "--layout", "elk", "-o", join(dir, "x.svg"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('the pele engine takes no --layout; --engine d2 has "elk"');
  });

  it("leaves a .d2 file to native unless --engine d2 is given, and native names d2", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, file } = d2File();
    const result = run("render", file, "-o", join(dir, "x.png"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("the native engine does not draw D2; use --engine d2");
  });

  it.skipIf(d2Installed)("names the install command when @d2lang/d2 is missing", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, file } = d2File();
    const result = run("render", file, "--engine", "d2", "-o", join(dir, "x.png"));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("npm run install-d2");
  });

  it.skipIf(!d2Installed)("draws a .d2 file with --engine d2 as SVG, PNG, and PDF", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, file } = d2File();
    for (const ext of ["svg", "png", "pdf"]) {
      const out = join(dir, `access.${ext}`);
      const result = run("render", file, "--engine", "d2", "--layout", "elk", "-o", out);
      expect(result.status, result.stderr).toBe(0);
      expect(existsSync(out)).toBe(true);
    }
    expect(readFileSync(join(dir, "access.svg"), "utf8")).not.toMatch(/<style|<mask|CDATA/);
    const bad = run("render", file, "--engine", "d2", "--layout", "neato", "-o", join(dir, "x.svg"));
    expect(bad.stderr).toContain('the d2 engine has no "neato" layout; use one of dagre, elk, tala');
    const shown = JSON.parse(run("engines", "d2", "--json").stdout) as Record<string, unknown>;
    expect(shown).toMatchObject({ id: "d2", layouts: ["dagre", "elk", "tala"], status: { available: true, version: "0.1.34" } });
    const check = run("check", file, "--engine", "d2");
    expect(check.status).toBe(0);
    expect(check.stderr).toContain("the d2 engine has no layout checks");
  });
});

describe("cli --engine plantuml", () => {
  const plantumlReady = !("reason" in locatePlantuml());

  function sequenceFile(name = "access.puml"): { dir: string; file: string } {
    const dir = tempDir("cli-plantuml");
    const file = join(dir, name);
    writeFileSync(file, "@startuml\ntitle Access review\nManager -> IdP : Revoke access\nIdP --> Manager : Done\n@enduml\n");
    return { dir, file };
  }

  it("is listed, with Java and the jar named when it is off", { timeout: CLI_TIMEOUT_MS }, () => {
    const shown = JSON.parse(run("engines", "plantuml", "--json").stdout) as Record<string, unknown>;
    expect(shown).toMatchObject({ id: "plantuml", inputs: ["text"], features: [], formats: ["png", "svg", "pdf"] });
    expect(shown.languages).toEqual([{ id: "plantuml", name: "PlantUML", extensions: [".puml", ".plantuml"] }]);
    const status = shown.status as { available: boolean; reason?: string };
    if (!status.available) expect(status.reason).toMatch(/java|fetch-plantuml/);
  });

  it("refuses diff and .drawio export on PlantUML files", { timeout: CLI_TIMEOUT_MS }, () => {
    const { file } = sequenceFile();
    for (const args of [["export-drawio", file], ["diff", file, file]]) {
      const result = run(...args);
      expect(result.status, args.join(" ")).toBe(1);
      expect(result.stderr, args.join(" ")).toContain("is PlantUML.");
      expect(result.stderr, args.join(" ")).toContain("diagram JSON");
    }
  });

  it.skipIf(!plantumlReady)("draws .puml and .plantuml, and points native users at it", { timeout: CLI_TIMEOUT_MS }, () => {
    for (const name of ["access.puml", "access.plantuml"]) {
      const { dir, file } = sequenceFile(name);
      const out = join(dir, "access.svg");
      const result = run("render", file, "--engine", "plantuml", "-o", out);
      expect(result.status, result.stderr).toBe(0);
      const svg = readFileSync(out, "utf8");
      expect(svg).toContain("<title>Access review</title>");
      expect(svg).not.toMatch(/plantuml-src|<\?/);
    }
    const { file } = sequenceFile();
    expect(run("render", file, "-o", join(tempDir("cli-plantuml"), "x.svg")).stderr).toContain(
      "the native engine does not draw PlantUML; use --engine plantuml",
    );
  });

  it.skipIf(!plantumlReady)("prints PlantUML errors with the author's line", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-plantuml");
    const bad = join(dir, "bad.puml");
    writeFileSync(bad, "Alice -> Bob\nthis is (( not plantuml\n");
    const result = run("check", bad, "--engine", "plantuml");
    expect(result.status).toBe(1);
    expect(result.stdout + result.stderr).toContain("PlantUML error on line 2");
  });
});
