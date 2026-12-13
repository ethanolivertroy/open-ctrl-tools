import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { loadBrand } from "../brand.js";
import { measureText } from "../fonts.js";
import { DEFAULT_THEME } from "../measure.js";
import {
  GRAPHVIZ_VERSION,
  LAYOUT_FONT_SCALE,
  MAX_DOT_BYTES,
  MAX_DOT_ELEMENTS,
  type LoadedGraphviz,
  createGraphvizEngine,
  graphvizPalette,
  prepareDot,
} from "./graphviz.js";
import { renderWithEngine } from "./registry.js";
import { EngineFeatureError, EngineInputError, EngineUnavailableError } from "./types.js";

const examples = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "examples", "graphviz");
const example = (name: string): string => readFileSync(join(examples, name), "utf8");
const dot = (text: string) => ({ kind: "text", language: "dot", text }) as const;

const HOUSE = graphvizPalette({ theme: DEFAULT_THEME });

describe("the graphviz engine", () => {
  for (const name of ["pytm-dfd.gv", "terraform-graph.dot", "access-review-states.dot"])
    it(`draws ${name} offline as self-contained SVG, PNG, and vector PDF`, async () => {
      const svg = await renderWithEngine("graphviz", dot(example(name)));
      expect(svg).toMatchObject({ engine: "graphviz", issues: [], notes: [] });
      expect(svg.svg).not.toMatch(/<style|<!DOCTYPE|<\?xml|<!--|<image/);
      expect(svg.svg).toMatch(/<desc id="gv-[0-9a-f]+-desc">[^<]*fictional\): a directed graph with \d+ nodes/);
      expect(svg.svg).toContain(`fill="${DEFAULT_THEME.background}"`);
      for (const family of svg.svg.matchAll(/font-family="([^"]*)"/g)) expect(family[1]).toMatch(/^Inter,/);
      const png = await renderWithEngine("graphviz", dot(example(name)), { format: "png", scale: 1 });
      expect(png.png!.subarray(1, 4).toString("latin1")).toBe("PNG");
      expect(png.png!.readUInt32BE(16)).toBe(Math.ceil(svg.width));
      const pdf = await renderWithEngine("graphviz", dot(example(name)), { format: "pdf" });
      expect(pdf.pdf!.subarray(0, 5).toString("latin1")).toBe("%PDF-");
      expect(pdf.notes).toEqual([]);
    });

  it("leaves room for Inter in every box Graphviz sizes for Helvetica", async () => {
    const { svg } = await renderWithEngine("graphviz", dot(example("terraform-graph.dot")));
    const nodes = [...svg.matchAll(/<g id="node\d+" class="node">([\s\S]*?)<\/g>/g)].map((match) => match[1]!);
    expect(nodes.length).toBe(7);
    for (const node of nodes) {
      const label = /<text[^>]*font-size="([\d.]+)"[^>]*>([^<]*)<\/text>/.exec(node)!;
      const xs = /points="([^"]*)"/.exec(node)![1]!.trim().split(/\s+/).map((point) => Number(point.split(",")[0]));
      const text = label[2]!.replaceAll("&quot;", '"');
      expect(Number(label[1])).toBe(14);
      expect(measureText(text, 14), text).toBeLessThan(Math.max(...xs) - Math.min(...xs));
    }
  });

  it("sizes text as Helvetica with headroom, then draws it at the size asked for", async () => {
    const source = 'digraph { fontsize = 20; a [fontname="Inter Bold" fontsize=10 label=<<FONT POINT-SIZE="16" FACE="Inter">x</FONT>>] }';
    const { dot: prepared, htmlSizes } = prepareDot(source, HOUSE);
    expect(prepared).toContain(`fontsize = "${20 * LAYOUT_FONT_SCALE}"`);
    expect(prepared).toContain('fontname="Helvetica-Bold" fontsize="11"');
    expect(prepared).toContain('<FONT POINT-SIZE="18" FACE="Helvetica">');
    expect(htmlSizes).toEqual(new Map([[18, 16]]));
    expect(prepared).toMatch(/^digraph \{ graph \[fontname="Helvetica" fontsize="15.4" fontcolor="#[0-9A-Fa-f]{6}"/);
    expect(prepared).toMatch(/ graph \[bgcolor="transparent"\] \}$/);
    const { svg } = await renderWithEngine("graphviz", dot(source));
    expect([...svg.matchAll(/font-size="([\d.]+)"/g)].map((match) => Number(match[1]))).toEqual([16]);
  });

  it("keeps Graphviz's line numbers in syntax errors", async () => {
    await expect(renderWithEngine("graphviz", dot("digraph {\n  a -> b\n  b -> [\n}\n"))).rejects.toThrow(
      "DOT syntax error in line 3 near '['",
    );
    await expect(renderWithEngine("graphviz", dot('digraph { a [label="x }'))).rejects.toThrow(/unclosed string/);
  });

  it("notes what it cannot draw: extra graphs, bgcolor, unknown layouts, images, and file links", async () => {
    const source =
      'digraph G { bgcolor=black; layout=bogus; a [image="https://evil.example/x.png" URL="file:///etc/passwd"]; ' +
      'a -> b [href="https://example.com/runbook"] }\ngraph H { c }';
    const result = await renderWithEngine("graphviz", dot(source));
    expect(result.notes).toEqual([
      "the file holds 2 graphs and only the first is drawn; put each graph in its own file",
      "layout=bogus is not one of dot, neato, fdp, sfdp, circo, twopi, osage, patchwork; laid out with dot",
      "bgcolor=black is replaced by the theme background (none with --transparent)",
      "node a image=https://evil.example/x.png was not loaded: the graphviz engine reads no files or URLs, so images, shape files, and stylesheets are dropped",
      "blocked 1 reference to files or URLs (file:///etc/passwd); engines may only use inline images",
    ]);
    expect(result.svg).not.toMatch(/evil\.example|passwd|#000000"/);
    expect(result.svg).toContain('xlink:href="https://example.com/runbook"');
  });

  it("honors a known layout engine", async () => {
    const result = await renderWithEngine("graphviz", dot("graph { layout=circo; a -- b -- c -- a }"));
    expect(result.notes).toEqual([]);
    expect(result.svg).toContain("A graph with 3 nodes and 3 edges. Edges: a and b; b and c; c and a.");
  });

  it("leaves the background out with background: false", async () => {
    const result = await renderWithEngine("graphviz", dot("digraph { a -> b }"), { background: false });
    expect(result.svg).not.toContain(`fill="${DEFAULT_THEME.background}"`);
    expect(result.svg).not.toContain("transparent");
  });

  it("maps every color to the brand palette, keeping text readable", async () => {
    const brand = loadBrand("northwind");
    const palette = new Set(Object.values(brand.palette).map((color) => color.hex.toUpperCase()));
    const result = await renderWithEngine("graphviz", dot(example("pytm-dfd.gv")), { brand: "northwind" });
    expect(result.brand?.id).toBe("northwind");
    const colors = [...result.svg.matchAll(/\b(?:fill|stroke)="([^"]*)"/g)].map((match) => match[1]!);
    expect(colors.length).toBeGreaterThan(10);
    for (const color of colors) if (color !== "none") expect(palette, color).toContain(color.toUpperCase());
  });

  it("refuses oversized input before laying it out", async () => {
    await expect(renderWithEngine("graphviz", dot(`digraph { a [label="${"x".repeat(MAX_DOT_BYTES)}"] }`))).rejects.toThrow(
      EngineInputError,
    );
    const many = `digraph { ${Array.from({ length: MAX_DOT_ELEMENTS + 1 }, (_, i) => `n${i}`).join("; ")} }`;
    await expect(renderWithEngine("graphviz", dot(many))).rejects.toThrow(/over the 5000 element limit/);
  });

  it("refuses diagram JSON, Mermaid, and the model-only features, naming the engines that have them", async () => {
    await expect(renderWithEngine("graphviz", { kind: "diagram", value: {} })).rejects.toThrow(
      "the graphviz engine does not draw diagram JSON; use --engine native or drawio",
    );
    await expect(renderWithEngine("graphviz", { kind: "mermaid", text: "flowchart LR\n A --> B" })).rejects.toThrow(
      /does not draw Mermaid; use --engine native or pele or drawio/,
    );
    await expect(renderWithEngine("native", dot("digraph { a }"))).rejects.toThrow(
      "the native engine does not draw Graphviz DOT; use --engine graphviz",
    );
    await expect(renderWithEngine("graphviz", dot("digraph { a }"), { forAudit: true })).rejects.toThrow(EngineFeatureError);
    await expect(renderWithEngine("graphviz", dot("digraph { a }"), { format: "drawio" })).rejects.toThrow(
      "the graphviz engine does not write .drawio; use --engine drawio",
    );
  });
});

describe("loading the optional package", () => {
  it(`reports the installed ${GRAPHVIZ_VERSION}`, async () => {
    await expect(createGraphvizEngine().status()).resolves.toEqual({ available: true, version: GRAPHVIZ_VERSION });
  });

  it("says how to install it when it is missing, and retries on the next call", async () => {
    let calls = 0;
    const engine = createGraphvizEngine({
      load: async () => {
        calls++;
        throw new EngineUnavailableError("graphviz", 'the optional "@hpcc-js/wasm-graphviz" package is not installed; run `npm ci`');
      },
    });
    const status = await engine.status();
    expect(status).toEqual({ available: false, reason: expect.stringMatching(/not installed; run `npm ci`/) });
    await expect(engine.render(dot("digraph { a }"))).rejects.toThrow(EngineUnavailableError);
    expect(calls).toBe(2);
  });

  it("refuses a version other than the pinned one", async () => {
    const real = await createGraphvizEngine().status();
    expect(real.available).toBe(true);
    const engine = createGraphvizEngine({
      load: async () => ({ version: "9.9.9", module: {} as LoadedGraphviz["module"] }),
    });
    await expect(engine.status()).resolves.toEqual({
      available: false,
      reason: expect.stringContaining(`pinned to @hpcc-js/wasm-graphviz ${GRAPHVIZ_VERSION} but 9.9.9 is installed`),
    });
  });
});
