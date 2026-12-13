import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SvgTooLargeError } from "../render/svgLimit.js";
import { enginesFor, languageFor, registerEngine, renderWithEngine, unregisterEngine } from "./registry.js";
import { defineSvgEngine, type SvgEngineDefinition } from "./svgEngine.js";
import { EngineFeatureError, EngineInputError } from "./types.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "engine-svg");
const d2Svg = readFileSync(join(fixtures, "d2-elk.svg"), "utf8");

/** An engine in the shape a new one takes: a definition and a `draw` that returns SVG. */
function fixtureEngine(overrides: Partial<SvgEngineDefinition> = {}): SvgEngineDefinition {
  return {
    id: "fixture",
    name: "Fixture",
    summary: "Returns a saved D2 drawing.",
    inputs: ["text"],
    languages: [{ id: "fixture-d2", name: "Fixture D2", extensions: [".fixture.d2"] }],
    status: async () => ({ available: true, version: "1" }),
    draw: async () => ({ svg: d2Svg, title: "Fixture" }),
    ...overrides,
  };
}

describe("defineSvgEngine", () => {
  it("normalizes the engine's SVG and writes SVG, PNG, and vector PDF", async () => {
    const engine = defineSvgEngine(fixtureEngine());
    const source = { kind: "text", language: "fixture-d2", text: "a -> b" } as const;
    const svg = await engine.render(source);
    expect(svg.engine).toBe("fixture");
    expect(svg.svg).not.toMatch(/<style|<marker/);
    expect(svg.svg).toMatch(/^<svg[^>]*><rect x="0" y="0" width="1734" height="460" fill="#FFFFFF"\/>/);
    expect([svg.width, svg.height, svg.issues, svg.notes]).toEqual([1734, 460, [], []]);
    const png = await engine.render(source, { format: "png", scale: 1 });
    expect(png.png!.readUInt32BE(16)).toBe(1734);
    const pdf = await engine.render(source, { format: "pdf", background: false });
    expect(pdf.svg).not.toMatch(/^<svg[^>]*><rect x="0" y="0" width="1734"/);
    expect(pdf.pdf!.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.notes).toEqual([]);
  });

  it("falls back to a page image, with a note, when the vector PDF writer fails", async () => {
    const broken = '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20"><path d="M0 0 L 5" stroke="#000"/></svg>';
    const engine = defineSvgEngine(fixtureEngine({ draw: async () => ({ svg: broken }) }));
    const result = await engine.render({ kind: "text", language: "fixture-d2", text: "" }, { format: "pdf" });
    expect(result.pdf!.includes(Buffer.from("/Subtype /Image"))).toBe(true);
    expect(result.notes).toEqual([expect.stringMatching(/^the PDF is a page image because the vector writer failed: .*missing a number/)]);
  });

  it("always draws a page image for an engine that declares raster PDF", async () => {
    const engine = defineSvgEngine(fixtureEngine({ pdf: "raster" }));
    const result = await engine.render({ kind: "text", language: "fixture-d2", text: "" }, { format: "pdf" });
    expect(result.pdf!.includes(Buffer.from("/Subtype /Image"))).toBe(true);
    expect(result.pdf!.includes(Buffer.from("/FontFile2"))).toBe(false);
    expect(result.notes).toEqual([]);
  });

  it("passes the brand's colors and fonts to draw and keeps the engine's notes", async () => {
    let seen: unknown;
    const engine = defineSvgEngine(
      fixtureEngine({
        draw: async (_source, context) => {
          seen = context;
          return {
            svg: '<svg viewBox="0 0 10 10"><rect width="5" height="5" fill="var(--x)"/></svg>',
            variables: { "--x": context.theme.lineColor },
            notes: ["from the engine"],
          };
        },
      }),
    );
    const result = await engine.render({ kind: "text", language: "fixture-d2", text: "" }, { brand: "northwind" });
    expect(seen).toMatchObject({ fontFamily: result.brand!.fonts.stack, maxSvgBytes: 32 * 1024 * 1024 });
    expect(result.svg).toContain(`fill="${result.brand!.theme.lineColor}"`);
    expect(result.notes).toEqual(["from the engine"]);
  });

  it("enforces the SVG size cap on the engine's output", async () => {
    const engine = defineSvgEngine(fixtureEngine());
    await expect(
      engine.render({ kind: "text", language: "fixture-d2", text: "" }, { maxSvgBytes: 1000 }),
    ).rejects.toThrow(SvgTooLargeError);
  });

  it("refuses inputs it does not declare", async () => {
    const engine = defineSvgEngine(fixtureEngine());
    await expect(engine.render({ kind: "diagram", value: {} })).rejects.toThrow(EngineInputError);
    await expect(engine.render({ kind: "mermaid", text: "flowchart LR\n a" })).rejects.toThrow(
      "the fixture engine does not draw Mermaid",
    );
    await expect(engine.render({ kind: "text", language: "dot", text: "" })).rejects.toThrow(
      "the fixture engine does not draw dot",
    );
  });
});

describe("a registered SVG engine", () => {
  it("is found by file extension and language, and refuses model-only features", async () => {
    registerEngine(defineSvgEngine(fixtureEngine()));
    try {
      expect(languageFor("diagrams/flow.FIXTURE.d2")?.id).toBe("fixture-d2");
      expect(languageFor("flow.d2")?.id).toBe("d2");
      expect(enginesFor("text", "fixture-d2").map((engine) => engine.id)).toEqual(["fixture"]);
      await expect(
        renderWithEngine("native", { kind: "text", language: "fixture-d2", text: "" }),
      ).rejects.toThrow("the native engine does not draw Fixture D2; use --engine fixture");
      await expect(
        renderWithEngine("fixture", { kind: "text", language: "fixture-d2", text: "" }, { forAudit: true }),
      ).rejects.toThrow(EngineFeatureError);
      const result = await renderWithEngine("fixture", { kind: "text", language: "fixture-d2", text: "" });
      expect(result.engine).toBe("fixture");
    } finally {
      unregisterEngine("fixture");
    }
  });
});
