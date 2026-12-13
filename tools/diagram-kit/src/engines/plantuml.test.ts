import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { loadBrand } from "../brand.js";
import { contrastRatio } from "../contrast.js";
import { tempDir } from "../testFixtures.js";
import {
  PLANTUML_VERSION,
  PlantumlSourceError,
  createPlantumlEngine,
  describePlantumlError,
  findJava,
  locatePlantuml,
  plantumlArgs,
  plantumlTitle,
  preparePlantuml,
  preparePlantumlSvg,
  recolorForBrand,
} from "./plantuml.js";
import { enginesFor, languageFor, renderWithEngine } from "./registry.js";
import { EngineFeatureError, EngineUnavailableError } from "./types.js";

const setup = locatePlantuml();
const ready = !("reason" in setup);
const JVM_TIMEOUT_MS = 60_000;

const C4 = `@startuml
!include <C4/C4_Container>
title Evidence pipeline
Person(auditor, "Auditor", "External assessor")
System_Boundary(grc, "GRC platform") {
  Container(api, "Evidence API", "Node", "Collects evidence")
  ContainerDb(store, "Evidence store", "Postgres")
}
Rel(auditor, api, "Reviews", "HTTPS")
Rel(api, store, "Writes")
@enduml
`;

function fakeJava(): string {
  const dir = tempDir("plantuml-java");
  const java = join(dir, "java");
  writeFileSync(java, "#!/bin/sh\nexit 0\n");
  chmodSync(java, 0o755);
  return dir;
}

describe("plantuml source checks", () => {
  it("wraps bare source and keeps a @start block as written", () => {
    expect(preparePlantuml("A -> B")).toEqual({ source: "@startuml\nA -> B\n@enduml\n", offset: 1, kind: "uml" });
    expect(preparePlantuml("\uFEFF@startmindmap\r\n* root\r\n@endmindmap\r\n")).toEqual({
      source: "@startmindmap\n* root\n@endmindmap\n",
      offset: 0,
      kind: "mindmap",
    });
  });

  it("refuses files, URLs, remote themes, and external images before a JVM starts", () => {
    const refused: [string, RegExp][] = [
      ["!include https://example.com/x.puml", /includes a URL/],
      ["!includeurl http://example.com/x.puml", /includes a URL/],
      ["!include ../secrets.puml", /local file.*!include <C4\/C4_Container>/],
      ["!include_many /etc/passwd", /local file/],
      ["!import lib.zip", /local file/],
      ["!theme cerulean from https://example.com/themes", /theme from a folder or URL/],
      ["!theme cerulean from stdlib", /bundled themes load with `!theme <name>` and no `from`/],
      ["A -> B : <img:https://example.com/x.png>", /external image/],
      ["sprite $logo https://example.com/logo.png", /external image/],
    ];
    for (const [line, reason] of refused) {
      expect(() => preparePlantuml(`@startuml\n${line}\n@enduml`), line).toThrow(PlantumlSourceError);
      expect(() => preparePlantuml(`@startuml\n${line}\n@enduml`), line).toThrow(reason);
    }
    expect(() => preparePlantuml("@startuml\n!include ../x\n@enduml")).toThrow(/^line 2 /);
    expect(preparePlantuml("@startuml\n!include <C4/C4_Container>\n' !include ../x\n@enduml").kind).toBe("uml");
    expect(preparePlantuml("@startuml\n!theme cerulean\n@enduml").kind).toBe("uml");
  });

  it("refuses several diagrams, a missing @end, ditaa, empty, and oversized source", () => {
    expect(() => preparePlantuml("@startuml\nA->B\n@enduml\n@startuml\nC->D\n@enduml")).toThrow(/2 @start blocks \(lines 1, 4\)/);
    expect(() => preparePlantuml("@startuml\nA -> B")).toThrow(/no matching @enduml/);
    expect(() => preparePlantuml("@startuml\nA -> B\n@endmindmap")).toThrow(/no matching @enduml/);
    expect(() => preparePlantuml("@enduml\n@startuml\nA -> B")).toThrow(/@startuml on line 2 has no matching @enduml/);
    expect(preparePlantuml("@startMindmap\n* root\n@endmindmap").kind).toBe("mindmap");
    expect(() => preparePlantuml("@startditaa\n+--+\n@endditaa")).toThrow(/PNG only/);
    expect(() => preparePlantuml("  \n")).toThrow(/empty/);
    expect(() => preparePlantuml("A -> B\n".repeat(200_000))).toThrow(/over 1 MB/);
  });

  it("maps PlantUML's zero-based error line back to the author's file", () => {
    const stderr = "ERROR\n2\nSyntax Error? (Assumed diagram type: sequence)\nSome diagram description contains errors\n";
    expect(describePlantumlError(stderr, 0)).toBe("PlantUML error on line 3: Syntax Error?");
    expect(describePlantumlError(stderr, 1)).toBe("PlantUML error on line 2: Syntax Error?");
    expect(describePlantumlError("Exception in thread main\n", 0)).toBe("PlantUML failed: Exception in thread main");
    expect(describePlantumlError("", 0)).toBe("PlantUML failed without a message");
  });

  it("runs headless in the sandbox with no metadata and no error image", () => {
    const args = plantumlArgs("/x/plantuml.jar");
    expect(args).toEqual(
      expect.arrayContaining([
        "-Djava.awt.headless=true",
        "-DPLANTUML_SECURITY_PROFILE=SANDBOX",
        "-nometadata",
        "--no-error-image",
        "-pipe",
        "--svg",
        "-Playout=smetana",
      ]),
    );
    expect(args.indexOf("-DPLANTUML_SECURITY_PROFILE=SANDBOX")).toBeLessThan(args.indexOf("-jar"));
  });
});

describe("plantuml setup", () => {
  it("finds java only on PATH", () => {
    const dir = fakeJava();
    expect(findJava(dir)).toBe(join(dir, "java"));
    expect(findJava("")).toBeUndefined();
    expect(findJava(tempDir("plantuml-empty"))).toBeUndefined();
  });

  it("says how to install Java, fetch the jar, or replace a jar that is not the pinned one", () => {
    const noJava = locatePlantuml({ path: tempDir("plantuml-empty") });
    expect("reason" in noJava && noJava.reason).toMatch(/no `java` was found on PATH/);
    const path = fakeJava();
    const missing = locatePlantuml({ path, jar: join(path, "none.jar") });
    expect("reason" in missing && missing.reason).toMatch(/is missing from .*npm run fetch-plantuml/);
    const wrong = join(path, "wrong.jar");
    writeFileSync(wrong, "not plantuml");
    const mismatch = locatePlantuml({ path, jar: wrong });
    expect("reason" in mismatch && mismatch.reason).toMatch(/SHA-256 mismatch.*npm run fetch-plantuml/);
  });

  it("reports unavailable and refuses to render when the setup is missing", async () => {
    const engine = createPlantumlEngine({ locate: () => ({ reason: "no java" }) });
    expect(await engine.status()).toEqual({ available: false, reason: "no java" });
    const render = engine.render({ kind: "text", language: "plantuml", text: "A -> B" });
    await expect(render).rejects.toThrow(EngineUnavailableError);
    await expect(render).rejects.toThrow("the plantuml engine is not available: no java");
  });

  it("is registered for .puml and .plantuml and has no model features", async () => {
    expect(languageFor("docs/flow.PUML")?.id).toBe("plantuml");
    expect(languageFor("flow.plantuml")?.id).toBe("plantuml");
    expect(enginesFor("text", "plantuml").map((engine) => engine.id)).toEqual(["plantuml"]);
    await expect(
      renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: "A -> B" }, { forAudit: true }),
    ).rejects.toThrow(EngineFeatureError);
  });
});

describe("plantuml SVG handling", () => {
  const raw =
    `<?xml version="1.0" encoding="us-ascii" standalone="no"?><svg xmlns="http://www.w3.org/2000/svg" style="width:200px;height:100px;background:#FFFFFF;" width="200px" height="100px" viewBox="0 0 200 100">` +
    `<?plantuml-src SoWkIImgAStDuNBAJrBGjLDmpCbCJbMmKiX8pSd9vt98pKi1IW80?>` +
    `<g class="title" data-source-line="1"><text x="5" y="20">Access &amp; review</text><text x="5" y="40">Q3</text></g>` +
    `<rect fill="#1168BD" stroke="#3C7FC0" x="0" y="50" width="100" height="40" data-source-line="2"/>` +
    `<text fill="#FFFFFF" x="10" y="70">Auditor</text>` +
    `<polygon fill="#181818" stroke="#181818" points="0,0 1,1 2,0"/>` +
    `</svg>`;

  it("keeps one SVG document, drops the embedded source and line numbers, and adds a title", () => {
    const { svg, title } = preparePlantumlSvg(raw);
    expect(title).toBe("Access & review Q3");
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain("<title>Access &amp; review Q3</title>");
    expect(svg).not.toMatch(/plantuml-src|<\?|data-source-line|background:/);
    expect(plantumlTitle("<svg></svg>")).toBeUndefined();
    expect(() => preparePlantumlSvg("no svg")).toThrow(PlantumlSourceError);
    expect(() => preparePlantumlSvg(`${raw}${raw}`)).toThrow(/more than one/);
  });

  it("recolors onto the brand palette with readable text on dark fills", () => {
    const brand = loadBrand("northwind");
    const svg = recolorForBrand(raw, brand);
    const palette = new Set(Object.values(brand.palette).map((color) => color.hex.toUpperCase()));
    const colors = [...svg.matchAll(/(?:fill|stroke)="(#[0-9A-Fa-f]{6})"/g)].map((match) => match[1]!.toUpperCase());
    expect(colors.length).toBeGreaterThan(0);
    for (const color of colors) expect(palette.has(color), color).toBe(true);
    const boxFill = /<rect fill="(#[0-9A-F]{6})"/.exec(svg)![1]!;
    const textFill = /<text fill="(#[0-9A-F]{6})"/.exec(svg)![1]!;
    expect(contrastRatio(boxFill, textFill)).toBeGreaterThanOrEqual(4.5);
    const arrow = /<polygon fill="(#[0-9A-F]{6})" stroke="(#[0-9A-F]{6})"/.exec(svg)!;
    expect(arrow[1]).toBe(arrow[2]);
  });

  it("keeps dark text readable on mid-tone fills, whatever shape carries it", () => {
    const brand = loadBrand("northwind");
    const shapes = [
      `<rect fill="#808080" x="0" y="0" width="100" height="40"/>`,
      `<rect fill="#6A8CAF" x="0" y="0" width="100" height="40" rx="5"/>`,
      `<path fill="#999999" d="M0,0 L100,0 L100,40 C50,50 50,50 0,40 Z"/>`,
      `<path fill="#8C8C8C" d="M0,0 H100 V40 H0 Z"/>`,
      `<ellipse fill="#7F9F7F" cx="50" cy="20" rx="50" ry="20"/>`,
      `<polygon fill="#A0A0A0" points="0,0 100,0 100,40 0,40"/>`,
    ];
    for (const shape of shapes) {
      const svg = recolorForBrand(`<svg>${shape}<text fill="#000000" x="10" y="20">Owner</text></svg>`, brand);
      const box = /<(?:rect|path|ellipse|polygon) fill="(#[0-9A-F]{6})"/.exec(svg)![1]!;
      const text = /<text fill="(#[0-9A-F]{6})"/.exec(svg)![1]!;
      expect(contrastRatio(box, text), shape).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("moves text that still clashes with its box, and leaves boxes without text to their own darkness", () => {
    const brand = loadBrand("northwind");
    const svg = recolorForBrand(
      `<svg><rect fill="#808080" x="0" y="0" width="100" height="40"/>` +
        `<text fill="#000000" x="10" y="15">dark</text><text fill="#FFFFFF" x="10" y="30">light</text>` +
        `<rect fill="#1168BD" x="0" y="60" width="100" height="40"/></svg>`,
      brand,
    );
    const [mixed, empty] = [...svg.matchAll(/<rect fill="(#[0-9A-F]{6})"/g)].map((match) => match[1]!);
    for (const [, text] of svg.matchAll(/<text fill="(#[0-9A-F]{6})"/g)) {
      expect(contrastRatio(mixed!, text!)).toBeGreaterThanOrEqual(4.5);
    }
    expect(contrastRatio(empty!, brand.theme.background)).toBeGreaterThanOrEqual(4.5);
  });
});

describe.skipIf(!ready)(`the plantuml engine with Java and plantuml-mit ${PLANTUML_VERSION}`, () => {
  it("draws C4 from the bundled library offline, with no embedded source", { timeout: JVM_TIMEOUT_MS }, async () => {
    const result = await renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: C4 }, { format: "png" });
    expect(result.engine).toBe("plantuml");
    expect(result.svg).toContain("<title>Evidence pipeline</title>");
    expect(result.svg).toContain(">Auditor<");
    expect(result.svg).not.toMatch(/plantuml-src|<\?plantuml|data-source-line|<!--/);
    expect(result.png!.subarray(1, 4).toString()).toBe("PNG");
    expect(result.width).toBeGreaterThan(100);
  });

  it("writes a vector PDF with the C4 person icon", { timeout: JVM_TIMEOUT_MS }, async () => {
    const result = await renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: C4 }, { format: "pdf" });
    const pdf = result.pdf!.toString("latin1");
    expect(pdf.startsWith("%PDF-")).toBe(true);
    expect(pdf).toContain("/Subtype /Image");
    expect(result.notes.join(" ")).not.toMatch(/page image/);
  });

  it("does not expose environment variables or local files to the diagram", { timeout: JVM_TIMEOUT_MS }, async () => {
    const dir = tempDir("plantuml-sandbox");
    mkdirSync(join(dir, "sub"));
    process.env.DIAGRAM_KIT_PLANTUML_CANARY = "canary-7f3a";
    try {
      const source = `@startuml\ntitle %getenv("DIAGRAM_KIT_PLANTUML_CANARY")-%getenv("HOME")\nA -> B : %load_json("${join(dir, "x.json")}")\n@enduml`;
      const result = await renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: source });
      expect(result.svg).not.toContain("canary-7f3a");
      if (process.env.HOME) expect(result.svg).not.toContain(process.env.HOME);
    } catch (error) {
      expect(String(error)).not.toContain("canary-7f3a");
    } finally {
      delete process.env.DIAGRAM_KIT_PLANTUML_CANARY;
    }
  });

  it("loads a bundled theme inside the sandbox", { timeout: JVM_TIMEOUT_MS }, async () => {
    const result = await renderWithEngine("plantuml", {
      kind: "text",
      language: "plantuml",
      text: "!theme cerulean\nA -> B : hi\n",
    });
    expect(result.svg.toUpperCase()).toContain("#2FA4E7");
  });

  it("reports a syntax error on the author's line", { timeout: JVM_TIMEOUT_MS }, async () => {
    const render = renderWithEngine("plantuml", { kind: "text", language: "plantuml", text: "A -> B\nnot (( valid\n" });
    await expect(render).rejects.toThrow(PlantumlSourceError);
    await expect(render).rejects.toThrow(/^PlantUML error on line 2:/);
  });

  it("recolors for a brand profile", { timeout: JVM_TIMEOUT_MS }, async () => {
    const result = await renderWithEngine(
      "plantuml",
      { kind: "text", language: "plantuml", text: C4 },
      { brand: "northwind" },
    );
    expect(result.brand?.id).toBe("northwind");
    expect(result.svg).not.toContain("#1168BD");
  });
});
