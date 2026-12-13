import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { STARTER_DIAGRAM } from "./starter.js";
import { tempDir } from "./testFixtures.js";

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

// Each CLI call starts a fresh Node process that loads tsx and the icon sets, about half a second apiece.
const CLI_TIMEOUT_MS = 20_000;

describe("cli", () => {
  const bin = join(packageDir, "bin", "diagram-kit");

  it("renders, checks, and imports from the command line", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(dir, "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    execFileSync(bin, ["render", input, "-o", join(dir, "starter.png")], { stdio: "pipe" });
    expect(existsSync(join(dir, "starter.png"))).toBe(true);
    execFileSync(bin, ["render", input, "-o", join(dir, "starter.svg")], { stdio: "pipe" });
    expect(readFileSync(join(dir, "starter.svg"), "utf8")).toContain("<svg");
    execFileSync(bin, ["render", input, "-o", join(dir, "starter.pdf")], { stdio: "pipe" });
    expect(readFileSync(join(dir, "starter.pdf")).subarray(0, 5).toString("latin1")).toBe("%PDF-");

    const report = JSON.parse(
      execFileSync(bin, ["check", input, "--json"], { encoding: "utf8" }),
    ) as Record<string, unknown[]>;
    expect(report[input]).toEqual([]);

    const dsl = join(dir, "flow.txt");
    writeFileSync(dsl, "A > B: go\nB > C");
    execFileSync(
      bin,
      ["import-eraser", dsl, "--syntax", "flowchart", "-o", join(dir, "flow.json")],
      { stdio: "pipe" },
    );
    const imported = JSON.parse(readFileSync(join(dir, "flow.json"), "utf8")) as {
      elements: unknown[];
    };
    expect(imported.elements).toHaveLength(5);
  });

  it("imports ERD and BPMN syntax and checks the result", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    for (const [syntax, code] of [
      ["erd", "users {\n  id string pk\n  teamId string\n}\nteams {\n  id string pk\n}\nusers.teamId > teams.id"],
      ["bpmn", "Team {\n  Start [type: event]\n  Triage\n}\nStart > Triage"],
    ] as const) {
      const dsl = join(dir, `${syntax}.txt`);
      const out = join(dir, `${syntax}.json`);
      writeFileSync(dsl, code);
      execFileSync(bin, ["import-eraser", dsl, "--syntax", syntax, "-o", out], { stdio: "pipe" });
      const imported = JSON.parse(readFileSync(out, "utf8")) as { source: { syntax: string } };
      expect(imported.source.syntax).toBe(syntax);
      const report = JSON.parse(
        execFileSync(bin, ["check", out, "--strict", "--json"], { encoding: "utf8" }),
      ) as Record<string, unknown[]>;
      expect(report[out]).toEqual([]);
    }
  });

  it("keeps going past a bad input and guards output paths", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const good = join(dir, "good.json");
    const bad = join(dir, "bad.json");
    writeFileSync(good, JSON.stringify(STARTER_DIAGRAM));
    writeFileSync(bad, "{ not json");
    const out = join(dir, "renders", "nested");
    const run = (args: string[]) =>
      spawnSync(bin, args, { encoding: "utf8" }) as {
        status: number;
        stdout: string;
        stderr: string;
      };

    const rendered = run(["render", bad, good, "-o", out]);
    expect(rendered.status).toBe(1);
    expect(rendered.stderr).toContain(`${bad}: `);
    expect(existsSync(join(out, "good.png"))).toBe(true);

    const checked = run(["check", bad, good, "--json"]);
    expect(checked.status).toBe(1);
    const report = JSON.parse(checked.stdout) as Record<string, { code: string }[]>;
    expect(report[bad]?.[0]?.code).toBe("invalid-diagram");
    expect(report[good]).toEqual([]);

    mkdirSync(join(dir, "other"));
    const twin = join(dir, "other", "good.json");
    writeFileSync(twin, JSON.stringify(STARTER_DIAGRAM));
    const clash = run(["render", good, twin, "-o", join(dir, "both")]);
    expect(clash.status).toBe(1);
    expect(clash.stderr).toContain("would both write");

    expect(run(["icons", "lock", "-n", "abc"]).status).not.toBe(0);
  });

  it("refuses to write through a symlink at the output path", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(dir, "note.json");
    const victim = join(dir, "victim.txt");
    const link = join(dir, "note.svg");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    writeFileSync(victim, "keep me");
    symlinkSync(victim, link);

    const rendered = spawnSync(bin, ["render", input, "-o", link], { encoding: "utf8" });
    expect(rendered.status).toBe(1);
    expect(rendered.stderr).toContain(`${link} is a symbolic link; refusing to write through it`);
    expect(readFileSync(victim, "utf8")).toBe("keep me");
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
  });

  it("creates the folders init writes into", { timeout: CLI_TIMEOUT_MS }, () => {
    const target = join(tempDir("cli"), "diagrams", "payments", "payments.json");
    const created = spawnSync(bin, ["init", target], { encoding: "utf8" });
    expect(created.status).toBe(0);
    expect(JSON.parse(readFileSync(target, "utf8"))).toEqual(STARTER_DIAGRAM);

    const again = spawnSync(bin, ["init", target], { encoding: "utf8" });
    expect(again.status).toBe(1);
    expect(again.stderr).toBe(`${target} already exists\n`);
  });

  it("refuses a --format that contradicts the --out extension", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(dir, "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    const png = join(dir, "starter.png");
    const refusal = `--format svg does not match --out ${png}; drop --format or use --out ${join(dir, "starter.svg")}\n`;

    const rendered = spawnSync(bin, ["render", input, "-o", png, "-f", "svg"], {
      encoding: "utf8",
    });
    expect(rendered.status).toBe(1);
    expect(rendered.stderr).toBe(refusal);
    expect(existsSync(png)).toBe(false);

    // A watch that starts instead of refusing never exits; the timeout turns that into a failure.
    const watched = spawnSync(bin, ["watch", input, "-o", png, "-f", "svg"], {
      encoding: "utf8",
      timeout: 10_000,
    });
    expect(watched.status).toBe(1);
    expect(watched.stderr).toBe(refusal);

    const out = join(dir, "renders");
    const intoDirectory = spawnSync(bin, ["render", input, "-o", `${out}/`, "-f", "svg"], {
      encoding: "utf8",
    });
    expect(intoDirectory.status).toBe(0);
    expect(readFileSync(join(out, "starter.svg"), "utf8")).toContain("<svg");
  });

  it("prints nothing for a clean render with --quiet", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(dir, "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    const quiet = spawnSync(bin, ["render", input, "-q"], { encoding: "utf8" });
    expect(quiet.status).toBe(0);
    expect(quiet.stdout + quiet.stderr).toBe("");
    expect(existsSync(join(dir, "starter.png"))).toBe(true);

    const loud = spawnSync(bin, ["render", input], { encoding: "utf8" });
    expect(loud.stderr).toBe(`${input}: no issues\nwrote ${join(dir, "starter.png")}\n`);
  });

  it("exits non-zero when a diagram has errors", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(dir, "broken.json");
    writeFileSync(
      input,
      JSON.stringify({ elements: [{ tag: "Icon", id: "fn", icon: "aws:lamda", x: 0, y: 0 }] }),
    );
    const checked = spawnSync(bin, ["check", input], { encoding: "utf8" });
    expect(checked.status).toBe(1);
    expect(checked.stderr).toContain(
      '"fn" uses unknown icon "aws:lamda"; did you mean aws:lambda?',
    );
  });

  it("fails an icon search that finds nothing, with close names", { timeout: CLI_TIMEOUT_MS }, () => {
    const searched = spawnSync(bin, ["icons", "kubernets"], { encoding: "utf8" });
    expect(searched.status).toBe(1);
    expect(searched.stdout).toBe("");
    expect(searched.stderr).toBe('no icons match "kubernets"; did you mean brand:kubernetes?\n');

    const json = spawnSync(bin, ["icons", "kubernets", "--json"], { encoding: "utf8" });
    expect(json.status).toBe(1);
    expect(JSON.parse(json.stdout)).toEqual([]);
  });

  it("refuses an empty icon search and splits a multi-word miss", { timeout: CLI_TIMEOUT_MS }, () => {
    const empty = spawnSync(bin, ["icons"], { encoding: "utf8" });
    expect(empty.status).toBe(1);
    expect(empty.stdout).toBe("");
    expect(empty.stderr).toContain("pass words to search");
    expect(empty.stderr).toContain("icons okta");

    const missed = spawnSync(bin, ["icons", "identity", "provider"], { encoding: "utf8" });
    expect(missed.status).toBe(1);
    expect(missed.stdout).toBe("");
    expect(missed.stderr).toContain("every word");
    expect(missed.stderr).toContain("identity:");
    expect(missed.stderr).toContain("provider:");
  });

  it("points Mermaid passed to import-eraser at import-mermaid", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const mmd = join(dir, "login.mmd");
    writeFileSync(mmd, "sequenceDiagram\n  Alice->>Bob: hello\n");
    const imported = spawnSync(bin, ["import-eraser", mmd, "-o", join(dir, "login.json")], {
      encoding: "utf8",
    });
    expect(imported.status).toBe(1);
    expect(imported.stderr).not.toContain("drawio");
    expect(imported.stderr).not.toContain("pass --syntax");
    expect(existsSync(join(dir, "login.json"))).toBe(false);

    const hint = /Import it with (.+ import-mermaid .+ --strict)\./.exec(imported.stderr)?.[1];
    expect(hint).toBeDefined();
    const ran = spawnSync("bash", ["-c", hint!], { encoding: "utf8" });
    expect(ran.status).toBe(0);
    expect(existsSync(join(dir, "login.diagram.json"))).toBe(true);

    const eraser = join(dir, "actor.txt");
    writeFileSync(eraser, "actor [icon: user]\n");
    const asCode = spawnSync(bin, ["import-eraser", eraser, "-o", join(dir, "actor.json")], {
      encoding: "utf8",
    });
    expect(asCode.status).toBe(1);
    expect(asCode.stderr).toContain("pass --syntax");
    expect(asCode.stderr).not.toContain("import-mermaid");

    const named = join(dir, "graph.txt");
    writeFileSync(named, "graph\n");
    const nodeName = spawnSync(bin, ["import-eraser", named, "-o", join(dir, "graph.json")], {
      encoding: "utf8",
    });
    expect(nodeName.status).toBe(1);
    expect(nodeName.stderr).toContain("pass --syntax");
    expect(nodeName.stderr).not.toContain("import-mermaid");
  });

  it("says when an icon search shows fewer results than matched", { timeout: CLI_TIMEOUT_MS }, () => {
    const all = spawnSync(bin, ["icons", "user", "--json", "-n", "100000"], { encoding: "utf8" });
    const total = (JSON.parse(all.stdout) as unknown[]).length;
    expect(total).toBeGreaterThan(2);
    expect(all.stderr).toBe("");

    const cut = spawnSync(bin, ["icons", "user", "-n", "2"], { encoding: "utf8" });
    expect(cut.status).toBe(0);
    expect(cut.stdout.trim().split("\n")).toHaveLength(2);
    expect(cut.stderr).toBe(`showing 2 of ${total} icons; pass -n ${total} to list them all\n`);
  });

  it("prints an init hint that runs as printed", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    for (const cwd of [packageDir, join(packageDir, "bin"), dir]) {
      const target = relative(cwd, join(dir, `${basename(cwd)} starter.json`));
      const created = spawnSync(bin, ["init", target], { cwd, encoding: "utf8" });
      expect(created.status).toBe(0);
      expect(created.stderr).toContain("fictional example");
      expect(created.stderr).toContain("do not set audit.status to approved");
      const hint = /render it with: (.+)\n$/.exec(created.stderr)?.[1];
      expect(hint).toMatch(/ render .+ --strict$/);
      expect(hint).not.toMatch(/^diagram-kit /);
      const ran = spawnSync("bash", ["-c", hint!], {
        cwd,
        encoding: "utf8",
        env: { ...process.env, PATH: `${dirname(process.execPath)}:/usr/bin:/bin` },
      });
      expect(ran.stderr).toContain("no issues");
      expect(ran.status).toBe(0);
    }
  });

  it("stops watching when the first render fails", { timeout: CLI_TIMEOUT_MS }, () => {
    const missing = join(tempDir("cli"), "missing.json");
    // A watch that starts anyway never exits; the timeout turns that into a failure.
    const watched = spawnSync(bin, ["watch", missing], { encoding: "utf8", timeout: 10_000 });
    expect(watched.status).toBe(1);
    expect(watched.stderr).toContain("ENOENT");
    expect(watched.stderr).not.toContain("watching");

    // watch never exits on issues, so it does not offer render's --strict.
    const help = (command: string) => spawnSync(bin, [command, "--help"], { encoding: "utf8" });
    expect(help("watch").stdout).not.toContain("--strict");
    expect(help("render").stdout).toContain("--strict");
  });

  it("states the --scale range it accepts", { timeout: CLI_TIMEOUT_MS }, () => {
    const input = join(tempDir("cli"), "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));
    const rejected = spawnSync(bin, ["render", input, "--scale", "0"], { encoding: "utf8" });
    expect(rejected.status).toBe(1);
    expect(rejected.stderr).toContain("scale must be greater than 0 and at most 8");
  });

  it("points diagram-as-code passed to import-eraser at --syntax", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-syntax-hint");
    const dsl = join(dir, "flow.txt");
    writeFileSync(dsl, "A > B: go\n");
    const result = spawnSync(bin, ["import-eraser", dsl], { encoding: "utf8" });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`${dsl} is not JSON`);
    expect(result.stderr).toContain("--syntax");
  });

  it("rejects Mermaid input to import-eraser with the line number", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-mermaid");
    const dsl = join(dir, "flow.txt");
    writeFileSync(dsl, "flowchart TD\nA --> B\n");
    const result = spawnSync(bin, ["import-eraser", dsl, "--syntax", "flowchart"], {
      encoding: "utf8",
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/line 1/);
    expect(result.stderr).toMatch(/Mermaid/);
    expect(existsSync(join(dir, "flow.diagram.json"))).toBe(false);
  });

  it("imports one draw.io page, notes the others, and honors --page and --strict", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli-drawio-pages");
    const page = (name: string, cells: string) =>
      `<diagram id="${name}" name="${name}"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>${cells}</root></mxGraphModel></diagram>`;
    const box = (id: string, label: string, x: number) =>
      `<mxCell id="${id}" value="${label}" style="rounded=0;" vertex="1" parent="1"><mxGeometry x="${x}" y="0" width="120" height="60" as="geometry"/></mxCell>`;
    const input = join(dir, "pages.drawio");
    writeFileSync(
      input,
      `<mxfile>${page("Overview", box("a", "Alpha", 0))}${page("Wide", box("b", "Beta", 0) + box("c", "Gamma", 6000))}</mxfile>`,
    );

    const first = spawnSync(bin, ["import-drawio", input, "-o", join(dir, "first.json")], {
      encoding: "utf8",
    });
    expect(first.status).toBe(0);
    expect(first.stderr).toMatch(/note: .*2 pages/);
    const firstIds = (
      JSON.parse(readFileSync(join(dir, "first.json"), "utf8")) as { elements: { id: string }[] }
    ).elements.map((element) => element.id);
    expect(firstIds).toEqual(["a"]);

    const wide = join(dir, "wide.json");
    const loose = spawnSync(bin, ["import-drawio", input, "--page", "Wide", "-o", wide, "--render"], {
      encoding: "utf8",
    });
    expect(loose.status).toBe(0);
    expect(loose.stderr).toContain("too-wide");
    const wideIds = (
      JSON.parse(readFileSync(wide, "utf8")) as { elements: { id: string }[] }
    ).elements.map((element) => element.id);
    expect(wideIds).toEqual(["b", "c"]);

    const strict = spawnSync(
      bin,
      ["import-drawio", input, "--page", "2", "-o", wide, "--render", "--strict"],
      { encoding: "utf8" },
    );
    expect(strict.status).toBe(1);
  });

  it("imports an incident timeline and checks it", { timeout: CLI_TIMEOUT_MS }, () => {
    const dir = tempDir("cli");
    const input = join(packageDir, "examples", "incidents", "checkout-outage.timeline.yaml");
    const out = join(dir, "checkout.json");
    execFileSync(bin, ["import-incident", input, "-o", out], { stdio: "pipe" });
    const imported = JSON.parse(readFileSync(out, "utf8")) as {
      source: { tool: string; syntax: string };
      title: string;
    };
    expect(imported.source).toMatchObject({ tool: "incident-timeline", syntax: "timeline" });
    expect(imported.title).toContain("Checkout API outage");
    const report = JSON.parse(
      execFileSync(bin, ["check", out, "--strict", "--json"], { encoding: "utf8" }),
    ) as Record<string, unknown[]>;
    expect(report[out]).toEqual([]);
  });
});

