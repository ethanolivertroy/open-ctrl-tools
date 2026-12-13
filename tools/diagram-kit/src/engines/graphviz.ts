import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

import { type Brand, brandColor, nearestPaletteColor } from "../brand.js";
import { contrastRatio } from "../contrast.js";
import { escapeXml } from "../render/svg.js";
import { cssColorHex } from "./cssColors.js";
import { DotSyntaxError, outline, quoteId, rewriteAttribute, rewriteHtml, tokenize } from "./dot.js";
import { type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import {
  type DiagramEngine,
  type EngineLanguage,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
  EngineUnavailableError,
} from "./types.js";

export { DotSyntaxError } from "./dot.js";

export const GRAPHVIZ_PACKAGE = "@hpcc-js/wasm-graphviz";
/** The exact release this engine is written and tested against, pinned in package.json. */
export const GRAPHVIZ_VERSION = "1.30.0";

export const DOT_LANGUAGE: EngineLanguage = { id: "dot", name: "Graphviz DOT", extensions: [".dot", ".gv"] };

/** Graphviz lays out large graphs in superlinear time; past these the CLI would appear to hang. */
export const MAX_DOT_BYTES = 2_000_000;
export const MAX_DOT_ELEMENTS = 5_000;

export const GRAPHVIZ_LAYOUTS = ["dot", "neato", "fdp", "sfdp", "circo", "twopi", "osage", "patchwork"] as const;
export type GraphvizLayout = (typeof GRAPHVIZ_LAYOUTS)[number];

/**
 * Inter runs up to about 9% wider than Helvetica, the closest face whose
 * metrics Graphviz knows, so text is laid out this much larger and drawn at
 * its own size, or it would overrun its box.
 */
export const LAYOUT_FONT_SCALE = 1.1;

/** Light fill for `style=filled` without a `fillcolor`, which Graphviz would otherwise paint in the outline color. */
const HOUSE_FILL = "#F5F5F5";
const TEXT_CONTRAST = 4.5;
const MAX_DESCRIBED_EDGES = 50;

const INSTALL_HINT = `run \`npm ci\` in diagram-kit, or \`npm install --save-optional --save-exact ${GRAPHVIZ_PACKAGE}@${GRAPHVIZ_VERSION}\``;

interface GraphvizGraph {
  nodeNames(): string[];
  edges(): { tail: string; head: string; key: string }[];
  getGraphAttr(attr: string): string;
  getNodeAttr(node: string, attr: string): string;
  getEdgeAttr(tail: string, head: string, key: string, attr: string): string;
  delete(): void;
}

/** The parts of the package's API this engine calls. Declared here so the build does not need the optional package. */
export interface GraphvizModule {
  version(): string;
  layout(dot: string, format: "svg", engine: GraphvizLayout): string;
  /** Parses and writes the graph back; throws with the line of a syntax error. */
  nop(dot: string): string;
  read(dot: string): GraphvizGraph;
}

export interface LoadedGraphviz {
  module: GraphvizModule;
  /** Version of the npm package, which is pinned; not the Graphviz version. */
  version: string;
}

async function loadInstalledGraphviz(): Promise<LoadedGraphviz> {
  const require = createRequire(import.meta.url);
  let entry: string;
  try {
    entry = require.resolve(GRAPHVIZ_PACKAGE);
  } catch {
    throw new EngineUnavailableError("graphviz", `the optional "${GRAPHVIZ_PACKAGE}" package is not installed; ${INSTALL_HINT}`);
  }
  // The package exports no package.json; it sits one level above `dist/`.
  const { version } = JSON.parse(readFileSync(join(dirname(entry), "..", "package.json"), "utf8")) as { version?: string };
  // The specifier is a variable so the build type-checks when the optional package is absent.
  const specifier = GRAPHVIZ_PACKAGE;
  const { Graphviz } = (await import(specifier)) as { Graphviz: { load(): Promise<GraphvizModule> } };
  // The WASM build is embedded in the package, so loading fetches nothing.
  return { module: await Graphviz.load(), version: version ?? "unknown" };
}

interface Inspection {
  nodes: { id: string; label: string }[];
  edges: { tail: string; head: string; label: string }[];
  label: string;
  layout: string;
  bgcolor: string;
  remote: string[];
}

function plainLabel(value: string, id: string): string {
  if (!value || value === "\\N") return id;
  return value
    .replaceAll("\\N", id)
    .replace(/\\[nlr]/g, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/[{}|]/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

/** Reads the graph through cgraph, so names and attributes match what Graphviz draws. */
function inspect(graphviz: GraphvizModule, dot: string): Inspection {
  // `read` prints parse errors to stderr and throws a generic message, so validate with `nop`, which reports the line.
  try {
    graphviz.nop(dot);
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error)).trim() || "invalid source";
    throw new DotSyntaxError(`DOT ${message}`);
  }
  const graph = graphviz.read(dot);
  try {
    const remote: string[] = [];
    const nodes = graph.nodeNames().map((id) => {
      for (const attr of ["image", "shapefile"]) {
        const value = graph.getNodeAttr(id, attr);
        if (value) remote.push(`node ${id} ${attr}=${value}`);
      }
      return { id, label: plainLabel(graph.getNodeAttr(id, "label"), id) };
    });
    const names = new Map(nodes.map((node) => [node.id, node.label]));
    const edges = graph.edges().map((edge) => ({
      tail: names.get(edge.tail) ?? edge.tail,
      head: names.get(edge.head) ?? edge.head,
      label: plainLabel(graph.getEdgeAttr(edge.tail, edge.head, edge.key, "label"), ""),
    }));
    for (const attr of ["stylesheet", "imagepath"]) {
      const value = graph.getGraphAttr(attr);
      if (value) remote.push(`graph ${attr}=${value}`);
    }
    return {
      nodes,
      edges,
      label: plainLabel(graph.getGraphAttr("label"), ""),
      layout: graph.getGraphAttr("layout"),
      bgcolor: graph.getGraphAttr("bgcolor"),
      remote,
    };
  } finally {
    graph.delete();
  }
}

export interface GraphvizPalette {
  text: string;
  line: string;
  group: string;
  fill: string;
}

export function graphvizPalette(context: Pick<SvgDrawContext, "brand" | "theme">): GraphvizPalette {
  return {
    text: context.theme.textColor,
    line: context.theme.lineColor,
    group: context.theme.groupColor,
    fill: context.brand ? brandColor(HOUSE_FILL, context.brand) : HOUSE_FILL,
  };
}

/** Graphviz only knows the metrics of a few fonts. Text is drawn in Inter, so size it with the closest. */
function metricFont(value: string): string {
  return /bold|black|heavy|semibold/i.test(value) ? "Helvetica-Bold" : "Helvetica";
}

function scaleSize(value: string): string {
  const size = Number(value);
  return Number.isFinite(size) && size > 0 ? String(Math.round(size * LAYOUT_FONT_SCALE * 100) / 100) : value;
}

export interface PreparedDot {
  dot: string;
  /** Laid-out HTML font size to the size the file asked for; other sizes divide by {@link LAYOUT_FONT_SCALE}. */
  htmlSizes: Map<number, number>;
}

/**
 * Prepares the source for layout: every font sized as Helvetica and scaled by
 * {@link LAYOUT_FONT_SCALE}, theme defaults declared first so the file's own
 * attributes win, and a transparent background declared last, because the
 * shared engine step paints the theme background (or none, for --transparent).
 */
export function prepareDot(dot: string, colors: GraphvizPalette): PreparedDot {
  const htmlSizes = new Map<number, number>();
  let source = rewriteAttribute(dot, "fontname", (value) => quoteId(metricFont(value)));
  source = rewriteAttribute(source, "fontsize", (value) => quoteId(scaleSize(value)));
  source = rewriteHtml(source, (html) =>
    html
      .replace(/(\bPOINT-SIZE\s*=\s*")([^"]*)"/gi, (match, lead: string, value: string) => {
        const size = Number(value);
        if (!Number.isFinite(size) || size <= 0) return match;
        // Graphviz reads POINT-SIZE as whole points.
        const scaled = Math.round(size * LAYOUT_FONT_SCALE);
        htmlSizes.set(scaled, size);
        return `${lead}${scaled}"`;
      })
      .replace(/(\bFACE\s*=\s*")([^"]*)"/gi, (_m, lead: string, value: string) => `${lead}${metricFont(value)}"`),
  );
  const { bodyStart, bodyEnd } = outline(source, tokenize(source));
  const q = quoteId;
  const size = (points: number): string => q(scaleSize(String(points)));
  // One line each, so Graphviz's line numbers still point into the file.
  const defaults =
    ` graph [fontname=${q("Helvetica")} fontsize=${size(14)} fontcolor=${q(colors.text)} color=${q(colors.group)} fillcolor=${q(colors.fill)}]` +
    ` node [fontname=${q("Helvetica")} fontsize=${size(14)} fontcolor=${q(colors.text)} color=${q(colors.group)} fillcolor=${q(colors.fill)}]` +
    ` edge [fontname=${q("Helvetica")} fontsize=${size(12)} fontcolor=${q(colors.text)} color=${q(colors.line)}] `;
  const tail = ` graph [bgcolor=${q("transparent")}] `;
  return {
    dot: source.slice(0, bodyStart) + defaults + source.slice(bodyStart, bodyEnd) + tail + source.slice(bodyEnd),
    htmlSizes,
  };
}

function hexDistance(a: string, b: string): number {
  const channels = (hex: string): number[] => [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
}

/**
 * The palette color a Graphviz color becomes: the brand's own mapping for a
 * house color, else the nearest palette color. Text that was readable on the
 * background stays readable.
 */
export function brandPaint(value: string, brand: Brand, text: boolean): string {
  const hex = cssColorHex(value);
  if (!hex) return value;
  const named = (text ? brand.textColorMap[hex] : undefined) ?? brand.colorMap[hex];
  if (named) return brand.palette[named]!.hex;
  const hexes = Object.values(brand.palette).map((color) => color.hex);
  if (hexes.includes(hex)) return hex;
  const background = brand.theme.background;
  if (text && contrastRatio(hex, background) >= TEXT_CONTRAST) {
    const readable = hexes.filter((candidate) => contrastRatio(candidate, background) >= TEXT_CONTRAST);
    if (readable.length > 0)
      return readable.reduce((best, candidate) => (hexDistance(hex, candidate) < hexDistance(hex, best) ? candidate : best));
  }
  return brand.palette[nearestPaletteColor(hex, brand)]!.hex;
}

function recolorTag(tag: string, brand: Brand): string {
  const text = /^<text\b/.test(tag);
  return tag
    .replace(/\b(fill|stroke)="([^"]*)"/g, (_m, attr: string, value: string) => `${attr}="${brandPaint(value, brand, text)}"`)
    .replace(/stop-color:\s*([^;"]+)/g, (_m, value: string) => `stop-color:${brandPaint(value, brand, false)}`);
}

export interface GraphvizSvgOptions {
  brand?: Brand;
  /** From {@link prepareDot}. */
  htmlSizes?: ReadonlyMap<number, number>;
  title?: string;
  description: string;
}

/**
 * Finishes Graphviz's SVG before the shared normalize step: text back at the
 * size the file asked for (undoing the layout headroom), `transparent` as
 * `none`, brand colors, and an accessible title and description.
 */
export function finishGraphvizSvg(svg: string, options: GraphvizSvgOptions): string {
  const start = svg.indexOf("<svg");
  if (start < 0) throw new Error("Graphviz returned no SVG");
  let body = svg
    .slice(start)
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\sfont-size="([\d.]+)"/g, (_m, size: string) => {
      const asked = options.htmlSizes?.get(Number(size)) ?? Number(size) / LAYOUT_FONT_SCALE;
      return ` font-size="${Math.round(asked * 100) / 100}"`;
    })
    .replace(/\b(fill|stroke)="transparent"/g, '$1="none"');
  const brand = options.brand;
  if (brand) body = body.replace(/<[a-zA-Z]+\b[^>]*>/g, (tag) => (tag.startsWith("<svg") ? tag : recolorTag(tag, brand)));
  const rootEnd = body.indexOf(">") + 1;
  const id = `gv-${Math.abs(hashCode(`${options.title ?? ""}\n${options.description}`)).toString(16)}`;
  const aria = options.title
    ? ` role="img" aria-labelledby="${id}-title" aria-describedby="${id}-desc"`
    : ` role="img" aria-labelledby="${id}-desc"`;
  const root = body.slice(0, rootEnd - 1).replace(/\s(?:role|aria-[a-z]+)="[^"]*"/g, "");
  return (
    `${root}${aria}>` +
    (options.title ? `\n<title id="${id}-title">${escapeXml(options.title)}</title>` : "") +
    `\n<desc id="${id}-desc">${escapeXml(options.description)}</desc>` +
    body.slice(rootEnd).trimEnd() +
    "\n"
  );
}

function hashCode(text: string): number {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (Math.imul(hash, 31) + text.charCodeAt(i)) | 0;
  return hash;
}

function describeGraph(found: Inspection, directed: boolean, title: string | undefined): string {
  const kind = directed ? "directed graph" : "graph";
  const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? "" : "s"}`;
  const lead = `${title ? `${title}: a` : "A"} ${kind} with ${plural(found.nodes.length, "node")} and ${plural(found.edges.length, "edge")}.`;
  if (found.edges.length === 0) {
    const names = found.nodes.slice(0, MAX_DESCRIBED_EDGES).map((node) => node.label);
    return names.length > 0 ? `${lead} Nodes: ${names.join("; ")}.` : lead;
  }
  const join = directed ? "to" : "and";
  const listed = found.edges
    .slice(0, MAX_DESCRIBED_EDGES)
    .map((edge) => `${edge.tail} ${join} ${edge.head}${edge.label ? ` (${edge.label})` : ""}`);
  const more = found.edges.length > MAX_DESCRIBED_EDGES ? `; and ${found.edges.length - MAX_DESCRIBED_EDGES} more` : "";
  return `${lead} Edges: ${listed.join("; ")}${more}.`;
}

/** The graph's name from the SVG, unless Graphviz made it up for an anonymous graph (`%3`). */
function graphName(svg: string): string | undefined {
  const name = /<g id="graph0"[^>]*>\s*<title>([^<]*)<\/title>/.exec(svg)?.[1]
    ?.replace(/&#45;/g, "-")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
  return name && !name.startsWith("%") ? name : undefined;
}

/** Lays out DOT with Graphviz into SVG for the shared engine step. */
export function drawDot(graphviz: GraphvizModule, dot: string, context: Pick<SvgDrawContext, "brand" | "theme">): SvgDrawing {
  if (Buffer.byteLength(dot, "utf8") > MAX_DOT_BYTES)
    throw new EngineInputError(
      "graphviz",
      `the DOT source is over ${MAX_DOT_BYTES / 1_000_000} MB; split the graph or filter it before rendering`,
    );
  const structure = outline(dot);
  // Graphviz refuses to lay out a graph that names an unknown layout engine, so swap it before it reads the file.
  const unknownLayouts = new Set<string>();
  dot = rewriteAttribute(dot, "layout", (value) => {
    if ((GRAPHVIZ_LAYOUTS as readonly string[]).includes(value)) return quoteId(value);
    unknownLayouts.add(value);
    return quoteId("dot");
  });
  const found = inspect(graphviz, dot);
  if (found.nodes.length + found.edges.length > MAX_DOT_ELEMENTS)
    throw new EngineInputError(
      "graphviz",
      `the graph has ${found.nodes.length} nodes and ${found.edges.length} edges, over the ${MAX_DOT_ELEMENTS} element limit; filter it before rendering`,
    );
  const notes: string[] = [];
  if (structure.graphCount > 1)
    notes.push(`the file holds ${structure.graphCount} graphs and only the first is drawn; put each graph in its own file`);
  for (const value of unknownLayouts)
    notes.push(`layout=${value} is not one of ${GRAPHVIZ_LAYOUTS.join(", ")}; laid out with dot`);
  const layout = (GRAPHVIZ_LAYOUTS as readonly string[]).includes(found.layout) ? (found.layout as GraphvizLayout) : "dot";
  if (found.bgcolor && found.bgcolor !== "transparent")
    notes.push(`bgcolor=${found.bgcolor} is replaced by the theme background (none with --transparent)`);
  for (const reference of found.remote)
    notes.push(`${reference} was not loaded: the graphviz engine reads no files or URLs, so images, shape files, and stylesheets are dropped`);
  const prepared = prepareDot(dot, graphvizPalette(context));
  const raw = graphviz.layout(prepared.dot, "svg", layout);
  const title = found.label || graphName(raw) || undefined;
  const description = describeGraph(found, structure.directed, title);
  return {
    svg: finishGraphvizSvg(raw, {
      ...(context.brand ? { brand: context.brand } : {}),
      ...(title ? { title } : {}),
      htmlSizes: prepared.htmlSizes,
      description,
    }),
    ...(title ? { title } : {}),
    description,
    notes,
  };
}

export interface GraphvizEngineOptions {
  /** Loads the package. Tests pass a stand-in; the default imports the installed package. */
  load?: () => Promise<LoadedGraphviz>;
}

export function createGraphvizEngine(engineOptions: GraphvizEngineOptions = {}): DiagramEngine {
  const load = engineOptions.load ?? loadInstalledGraphviz;
  let loaded: Promise<LoadedGraphviz> | undefined;
  const graphviz = async (): Promise<GraphvizModule> => {
    loaded ??= load();
    let result: LoadedGraphviz;
    try {
      result = await loaded;
    } catch (error) {
      loaded = undefined;
      throw error;
    }
    if (result.version !== GRAPHVIZ_VERSION)
      throw new EngineUnavailableError(
        "graphviz",
        `diagram-kit is pinned to ${GRAPHVIZ_PACKAGE} ${GRAPHVIZ_VERSION} but ${result.version} is installed; ${INSTALL_HINT}`,
      );
    return result.module;
  };

  return defineSvgEngine({
    id: "graphviz",
    name: "Graphviz",
    summary:
      "Graphviz (WASM, runs locally) for DOT files: pytm and Threagile data flows, terraform graph, Structurizr exports, dependency graphs, and state machines.",
    inputs: ["text"],
    languages: [DOT_LANGUAGE],

    async status(): Promise<EngineStatus> {
      try {
        await graphviz();
        return { available: true, version: GRAPHVIZ_VERSION };
      } catch (error) {
        return {
          available: false,
          reason:
            error instanceof EngineUnavailableError
              ? error.message.replace(/^the graphviz engine is not available: /, "")
              : String(error),
        };
      }
    },

    async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
      if (source.kind !== "text" || source.language !== DOT_LANGUAGE.id)
        throw new EngineInputError("graphviz", "the graphviz engine draws Graphviz DOT only");
      return drawDot(await graphviz(), source.text, context);
    },
  });
}

export const graphvizEngine = createGraphvizEngine();
