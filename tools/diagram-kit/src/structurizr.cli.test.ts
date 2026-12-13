import { spawn, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { locatePlantuml } from "./engines/plantuml.js";
import { tempDir } from "./testFixtures.js";

const here = dirname(fileURLToPath(import.meta.url));
const bin = join(here, "..", "bin", "diagram-kit");
const example = join(here, "..", "examples", "structurizr", "evidence-vault.dsl");

// Each CLI call starts a fresh Node process that loads tsx and the icon sets, about half a second apiece.
const CLI_TIMEOUT_MS = 60_000;

const d2Installed = (() => {
  try {
    createRequire(import.meta.url).resolve("@d2lang/d2");
    return true;
  } catch {
    return false;
  }
})();

const plantumlReady = !("reason" in locatePlantuml());

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(bin, args, { encoding: "utf8" });
}

function workspace(): { dir: string; dsl: string } {
  const dir = tempDir("cli-structurizr");
  const dsl = join(dir, "vault.dsl");
  copyFileSync(example, dsl);
  return { dir, dsl };
}

describe("cli Structurizr DSL", () => {
  it("lists the importer and points the engine listing at it", { timeout: CLI_TIMEOUT_MS }, () => {
    const importers = run("importers");
    expect(importers.status).toBe(0);
    expect(importers.stdout).toMatch(/^structurizr\s+import-structurizr\s+Structurizr DSL \(C4\) \(\.dsl\)/m);
    const one = JSON.parse(run("importers", "structurizr", "--json").stdout) as Record<string, unknown>;
    expect(one).toMatchObject({ id: "structurizr", extensions: [".dsl"], direct: true, emits: ["dot", "d2", "plantuml"] });
    expect(run("engines").stdout).toContain("importers");
    expect(run("engines", "native").stdout).toContain("Also reads: Structurizr DSL (C4) (.dsl)");
  });

  it("lists views, imports one, and emits C4-PlantUML", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, dsl } = workspace();
    const views = run("import-structurizr", dsl, "--list-views");
    expect(views.status).toBe(0);
    expect(views.stdout).toMatch(/^ 3 {2}Containers\s+Container: Evidence Vault$/m);

    const imported = run("import-structurizr", dsl, "--view", "Components", "--render");
    expect(imported.status).toBe(0);
    const diagram = JSON.parse(readFileSync(join(dir, "vault.diagram.json"), "utf8")) as { title: string };
    expect(diagram.title).toBe("Component: Evidence API");
    expect(existsSync(join(dir, "vault.png"))).toBe(true);

    expect(run("import-structurizr", dsl, "--view", "2", "--emit", "plantuml").status).toBe(0);
    expect(readFileSync(join(dir, "vault.puml"), "utf8")).toContain("!include <C4/C4_Context>");
    expect(run("import-structurizr", dsl, "--emit", "dot", "--render").status).toBe(1);
  });

  it("hands a .dsl view to the graphviz engine as DOT, and renders the emitted DOT the same way", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, dsl } = workspace();
    expect(run("engines", "graphviz").stdout).toContain("Also reads: Structurizr DSL (C4) (.dsl)");

    const direct = join(dir, "direct.svg");
    const rendered = run("render", dsl, "--engine", "graphviz", "--view", "Containers", "-o", direct);
    expect(rendered.stderr).not.toMatch(/error/i);
    expect(rendered.status).toBe(0);
    const svg = readFileSync(direct, "utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("Evidence API");
    expect(svg).toContain("cluster_vault");

    expect(run("import-structurizr", dsl, "--view", "Containers", "--emit", "dot").status).toBe(0);
    const viaFile = join(dir, "via-file.svg");
    expect(run("render", join(dir, "vault.dot"), "--engine", "graphviz", "-o", viaFile).status).toBe(0);
    expect(readFileSync(viaFile, "utf8")).toBe(svg);

    const skipped = join(dir, "skipped.dsl");
    writeFileSync(skipped, `workspace {\nmodel {\na = person "A"\n}\nviews {\ndynamic * {\n}\n}\n}\n`);
    const noted = run("render", skipped, "--engine", "graphviz", "-o", join(dir, "skipped.svg"));
    expect(noted.status).toBe(0);
    expect(noted.stderr).toMatch(/^note: .*dynamic/m);
    const emitted = run("import-structurizr", skipped, "--emit", "dot");
    expect(emitted.status).toBe(0);
    expect(emitted.stderr).toMatch(/^note: .*dynamic/m);
  });

  it.skipIf(!d2Installed)("hands a .dsl view to the d2 engine as D2", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, dsl } = workspace();
    const out = join(dir, "containers.svg");
    const rendered = run("render", dsl, "--engine", "d2", "--layout", "elk", "--view", "Containers", "-o", out);
    expect(rendered.status).toBe(0);
    const svg = readFileSync(out, "utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain("External Auditor");
  });

  it.skipIf(!plantumlReady)("hands a .dsl view to the plantuml engine as C4-PlantUML", { timeout: CLI_TIMEOUT_MS }, () => {
    expect(run("engines", "plantuml").stdout).toContain("Also reads: Structurizr DSL (C4) (.dsl)");
    const { dir, dsl } = workspace();
    const out = join(dir, "containers.svg");
    const rendered = run("render", dsl, "--engine", "plantuml", "--view", "Containers", "-o", out);
    expect(rendered.status).toBe(0);
    const svg = readFileSync(out, "utf8");
    expect(svg).toContain("<svg");
    expect(svg).toContain(">Evidence Vault<");
    expect(svg).toContain(">Auditor<");
  });

  it("watch re-renders a .dsl file when a file it includes changes", { timeout: CLI_TIMEOUT_MS }, async () => {
    const dir = tempDir("cli-structurizr-watch");
    mkdirSync(join(dir, "model"));
    const people = join(dir, "model", "people.dsl");
    writeFileSync(people, `alice = person "Alice"\n`);
    const dsl = join(dir, "workspace.dsl");
    writeFileSync(dsl, `workspace {\nmodel {\n!include model/people.dsl\n}\n}\n`);
    const out = join(dir, "workspace.svg");
    const child = spawn(bin, ["watch", dsl, "-o", out], { stdio: ["ignore", "ignore", "pipe"] });
    try {
      let stderr = "";
      child.stderr.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
      const until = async (done: () => boolean, what: string): Promise<void> => {
        for (const started = Date.now(); !done(); await new Promise((settle) => setTimeout(settle, 100)))
          if (Date.now() - started > 30_000) throw new Error(`timed out waiting for ${what}: ${stderr}`);
      };
      await until(() => stderr.includes("watching"), "the first render");
      expect(readFileSync(out, "utf8")).toContain("Alice");
      writeFileSync(people, `alice = person "Alicia"\n`);
      await until(() => readFileSync(out, "utf8").includes("Alicia"), "a render after the include changed");
      rmSync(dsl);
      await until(() => stderr.includes(`${dsl}: ENOENT`), "the failed render of a deleted workspace");
      writeFileSync(dsl, `workspace {\nmodel {\n!include model/people.dsl\nbob = person "Bob"\n}\n}\n`);
      await until(() => readFileSync(out, "utf8").includes("Bob"), "a render after the workspace came back");
      expect(stderr).not.toContain("Unhandled");
    } finally {
      child.kill();
    }
  });

  it("renders, checks, exports, and diffs a .dsl file directly", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir, dsl } = workspace();
    // The Containers view lists a control ID, which a copy outside the repository cannot look up, so stay on Context for --strict.
    const png = join(dir, "context.png");
    const rendered = run("render", dsl, "--view", "Context", "-o", png, "--strict");
    expect(rendered.status).toBe(0);
    expect(readFileSync(png).subarray(1, 4).toString()).toBe("PNG");

    expect(run("check", dsl, "--view", "Context", "--strict").status).toBe(0);
    const branded = run("check", dsl, "--view", "Context", "--brand", "northwind", "--strict");
    expect(branded.status).toBe(0);
    expect(branded.stderr).toContain("the workspace's styles were left out so the northwind brand profile applies");
    const audit = run("check", dsl, "--for-audit");
    expect(audit.status).toBe(1);
    expect(audit.stderr).toContain("audit-not-approved");

    const drawio = join(dir, "context.drawio");
    expect(run("export-drawio", dsl, "--view", "Context", "-o", drawio).status).toBe(0);
    expect(readFileSync(drawio, "utf8")).toContain("<mxfile");

    const after = join(dir, "after.dsl");
    writeFileSync(after, readFileSync(dsl, "utf8").replace('"Ticketing"', '"Request Tracker"'));
    const diff = run("diff", dsl, after, "--view", "Containers", "--exit-code");
    expect(diff.status).toBe(1);
    expect(diff.stdout).toContain("Request Tracker");
  });

  it("refuses --view without a .dsl input, and includes outside the workspace", { timeout: CLI_TIMEOUT_MS }, () => {
    const { dir } = workspace();
    const json = join(dir, "plain.json");
    writeFileSync(json, JSON.stringify({ title: "Plain", elements: [] }));
    const refused = run("render", json, "--view", "Containers");
    expect(refused.status).toBe(1);
    expect(refused.stderr).toContain("none of the inputs is a .dsl file");

    const escape = join(dir, "escape.dsl");
    writeFileSync(escape, "workspace {\n  model {\n    !include ../../etc/passwd\n  }\n}\n");
    const blocked = run("check", escape);
    expect(blocked.status).toBe(1);
    expect(blocked.stderr).toMatch(/outside the workspace's directory|not found beside the workspace/);
  });
});
