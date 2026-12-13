import { describe, expect, it } from "vitest";

import { MermaidError } from "../mermaidError.js";
import { type LoadedPele, PELE_VERSION, type PeleModule, createPeleEngine, fromPeleError, peleVariables } from "./pele.js";
import {
  enginesFor,
  enginesWith,
  enginesWriting,
  getEngine,
  languageFor,
  listEngines,
  registerEngine,
  renderWithEngine,
  unregisterEngine,
} from "./registry.js";
import { EngineFeatureError, EngineInputError, EngineUnavailableError, UnknownEngineError } from "./types.js";

const FLOW = "flowchart LR\n  A[Start] --> B{Ok}\n  B -->|yes| C";
const PIE = 'pie title Spend\n  "Cloud": 3\n  "People": 5';

function standIn(module: Partial<PeleModule>, version = PELE_VERSION): () => Promise<LoadedPele> {
  return async () => ({
    version,
    module: {
      detectType: () => "flowchart-v2",
      render: () => ({ svg: "<svg/>", width: 1, height: 1, type: "flowchart", mermaidType: "flowchart-v2" }),
      ...module,
    },
  });
}

describe("the engine registry", () => {
  it("lists native, pele, drawio, graphviz, and d2, and finds engines by input, Mermaid kind, and format", () => {
    expect(listEngines().map((engine) => engine.id)).toEqual(expect.arrayContaining(["native", "pele", "drawio", "graphviz", "d2"]));
    expect(enginesFor("diagram").map((engine) => engine.id)).toEqual(["native", "drawio"]);
    expect(enginesFor("mermaid", "sequence").map((engine) => engine.id)).toEqual(["native", "pele", "drawio"]);
    expect(enginesFor("mermaid", "c4").map((engine) => engine.id)).toEqual(["pele"]);
    expect(enginesFor("text", "drawio").map((engine) => engine.id)).toEqual(["drawio"]);
    expect(enginesFor("text", "dot").map((engine) => engine.id)).toEqual(["graphviz"]);
    expect(enginesFor("text", "d2").map((engine) => engine.id)).toEqual(["d2"]);
    expect(enginesWith("audit").map((engine) => engine.id)).toEqual(["native"]);
    expect(enginesWriting("drawio").map((engine) => engine.id)).toEqual(["drawio"]);
    expect(languageFor("vendor.DRAWIO")?.id).toBe("drawio");
    expect(languageFor("tm.GV")?.id).toBe("dot");
  });

  it("rejects unknown names, bad ids, and duplicate registration", () => {
    expect(() => getEngine("not-an-engine")).toThrow(UnknownEngineError);
    expect(() => getEngine("not-an-engine")).toThrow(/native, pele, drawio, graphviz, d2, dbml, plantuml/);
    expect(() => registerEngine({ ...getEngine("pele"), id: "Bad Id" })).toThrow(/lower-case/);
    expect(() => registerEngine(getEngine("pele"))).toThrow(/already registered/);
    registerEngine({ ...getEngine("pele"), id: "pele-copy" });
    expect(unregisterEngine("pele-copy")).toBe(true);
  });

  it("refuses model-only options on engines without the feature, naming native", async () => {
    const source = { kind: "mermaid", text: FLOW } as const;
    for (const options of [{ forAudit: true }, { reroute: true }, { page: "letter" as const }]) {
      const refusal = renderWithEngine("pele", source, options);
      await expect(refusal).rejects.toThrow(EngineFeatureError);
      await expect(refusal).rejects.toThrow(/native/);
    }
  });

  it("refuses diagram JSON on pele and points to native", async () => {
    await expect(renderWithEngine("pele", { kind: "diagram", value: {} })).rejects.toThrow(
      "the pele engine does not draw diagram JSON; use --engine native",
    );
  });
});

describe("the native engine", () => {
  it("draws a Mermaid flowchart through the model and keeps the model result", async () => {
    const result = await renderWithEngine("native", { kind: "mermaid", text: FLOW });
    expect(result).toMatchObject({ engine: "native", mermaidType: "flowchart" });
    expect(result.width).toBeGreaterThan(0);
    expect(result.model?.layout.nodes.length).toBe(3);
  });

  it("names pele for Mermaid kinds it does not import, with a caret on the header", async () => {
    const refusal = renderWithEngine("native", { kind: "mermaid", text: `%% spend\n${PIE}` });
    await expect(refusal).rejects.toThrow(MermaidError);
    await expect(refusal).rejects.toMatchObject({
      code: "unsupported-diagram",
      line: 2,
      message: expect.stringMatching(/not pie; try --engine pele$/),
    });
  });
});

describe("the pele engine", () => {
  it(`draws Mermaid with the installed pele ${PELE_VERSION} into self-contained SVG`, async () => {
    const result = await renderWithEngine("pele", { kind: "mermaid", text: PIE }, { format: "pdf" });
    expect(result).toMatchObject({ engine: "pele", mermaidType: "pie", notes: [], issues: [] });
    expect(result.svg).not.toMatch(/<style|var\(|<marker|<script|data-source/);
    expect(result.svg).toContain("Inter");
    expect(result.pdf!.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(result.model).toBeUndefined();
  });

  it("reports Mermaid errors with the line, column, and caret", async () => {
    const refusal = renderWithEngine("pele", { kind: "mermaid", text: "flowchart LR\n  A --> B\n  B -->>> [[[" });
    await expect(refusal).rejects.toMatchObject({
      name: "MermaidError",
      code: "syntax",
      line: 3,
      column: 8,
      snippet: "  B -->>> [[[\n       ^",
    });
  });

  it("applies the same input limits as the native importer", async () => {
    const long = `flowchart LR\n  A --> B\n  B --> ${"C".repeat(4001)}`;
    await expect(renderWithEngine("pele", { kind: "mermaid", text: long })).rejects.toMatchObject({
      code: "limit",
      line: 3,
    });
    await expect(renderWithEngine("pele", { kind: "mermaid", text: "flowchart LR\n  A\0 --> B" })).rejects.toMatchObject({
      code: "syntax",
      line: 2,
      column: 4,
    });
  });

  it("notes that --syntax is ignored", async () => {
    const result = await renderWithEngine("pele", { kind: "mermaid", text: FLOW, syntax: "sequence" });
    expect(result.notes).toEqual([expect.stringMatching(/--syntax only applies to the native engine/)]);
  });

  it("is unavailable, with the install command, when pele is missing or a different version", async () => {
    const missing = createPeleEngine({
      load: async () => {
        throw new EngineUnavailableError("pele", 'the optional "pele" package is not installed');
      },
    });
    expect(await missing.status()).toEqual({ available: false, reason: 'the optional "pele" package is not installed' });
    const drifted = createPeleEngine({ load: standIn({}, "1.10.0") });
    expect(await drifted.status()).toMatchObject({ available: false, reason: expect.stringMatching(/pinned to pele 1\.9\.0 but 1\.10\.0/) });
    await expect(drifted.render({ kind: "mermaid", text: FLOW })).rejects.toThrow(EngineUnavailableError);
  });

  it("retries loading after a failure", async () => {
    let calls = 0;
    const engine = createPeleEngine({
      load: async () => {
        calls += 1;
        if (calls === 1) throw new Error("transient");
        return standIn({})();
      },
    });
    expect((await engine.status()).available).toBe(false);
    expect((await engine.status()).available).toBe(true);
  });

  it("passes Inter metrics, the size cap, and safe link schemes to pele", async () => {
    let seen: Parameters<PeleModule["render"]>[1];
    const engine = createPeleEngine({
      load: standIn({
        render: (_text, options) => {
          seen = options;
          return { svg: '<svg width="4" height="2"/>', width: 4, height: 2, type: "flowchart", mermaidType: "flowchart-v2" };
        },
      }),
    });
    await engine.render({ kind: "mermaid", text: FLOW }, { maxSvgBytes: 5000 });
    expect(seen).toMatchObject({ outputLimit: 5000, images: false, linkSchemes: ["https", "http", "mailto"] });
    expect(seen!.measurer!.width("Wide", 10, 1)).toBeGreaterThan(seen!.measurer!.width("Wide", 10, 0));
  });

  it("refuses text input", async () => {
    await expect(getEngine("pele").render({ kind: "text", language: "dot", text: "" })).rejects.toThrow(EngineInputError);
  });
});

describe("fromPeleError", () => {
  it("keeps what went wrong and drops pele's own position and snippet", () => {
    const error = Object.assign(new Error("Parse error on line 2:\n...A -->\n------^\nExpecting 'NODE'"), {
      name: "PeleError",
      code: "syntax",
      line: 2,
      column: 7,
    });
    const converted = fromPeleError(error, "flowchart LR\n  A -->") as MermaidError;
    expect(converted).toBeInstanceOf(MermaidError);
    expect(converted.message).toBe("line 2, column 7: parse error: Expecting 'NODE'");
    expect(converted.snippet).toBe("  A -->\n      ^");
  });

  it("passes other errors through", () => {
    const other = new TypeError("boom");
    expect(fromPeleError(other, "")).toBe(other);
  });
});

describe("peleVariables", () => {
  it("sets pele's colors and fonts from the house theme or a brand", () => {
    expect(peleVariables(undefined)).toMatchObject({ "--pele-bg": expect.any(String), "--pele-font": expect.stringContaining("Inter") });
    expect(peleVariables(undefined)["--pele-accent"]).toBeUndefined();
  });
});
