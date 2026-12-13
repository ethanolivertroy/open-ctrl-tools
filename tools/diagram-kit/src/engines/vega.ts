import { type Brand, brandColor } from "../brand.js";
import type { Issue } from "../check.js";
import { NAMED_COLORS, tint } from "../colors.js";
import { GRAPHIC_CONTRAST, contrastRatio } from "../contrast.js";
import { measureText } from "../fonts.js";
import { DEFAULT_THEME } from "../measure.js";
import {
  type SvgElement,
  type SvgNode,
  localName,
  parseSvg,
  serializeSvg,
  walk,
} from "../render/svgTree.js";
import { type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import {
  type DiagramEngine,
  type EngineLanguage,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
  EngineUnavailableError,
} from "./types.js";

/** Exact versions in package.json `optionalDependencies`. */
export const VEGA_PACKAGES = { vega: "6.4.0", "vega-lite": "6.5.0" } as const;

export const VEGA_LANGUAGES: readonly EngineLanguage[] = [
  { id: "vega-lite", name: "Vega-Lite", extensions: [".vl.json"] },
  { id: "vega", name: "Vega", extensions: [".vg.json"] },
];

const INSTALL_HINT =
  "run `npm ci` in diagram-kit without --omit=optional, or " +
  `\`npm install --save-optional --save-exact vega@${VEGA_PACKAGES.vega} vega-lite@${VEGA_PACKAGES["vega-lite"]}\``;

type Json = Record<string, unknown>;

/** The parts of Vega's API this engine calls. Declared here so the build does not need the optional packages. */
export interface VegaModule {
  version: string;
  Warn: number;
  parse(spec: Json, config?: Json): unknown;
  interpolateColors(colors: string[]): (t: number) => string;
  View: new (
    runtime: unknown,
    options: { renderer: "none"; loader: VegaLoader; logger: VegaLogger; logLevel: number },
  ) => { toSVG(): Promise<string>; finalize(): void };
}

export interface VegaLiteModule {
  version: string;
  compile(spec: Json, options: { config: Json; logger: VegaLogger }): { spec: Json };
}

export interface LoadedVega {
  vega: VegaModule;
  vegaLite: VegaLiteModule;
}

interface VegaLoader {
  load(uri: string): Promise<never>;
  http(uri: string): Promise<never>;
  file(uri: string): Promise<never>;
  sanitize(uri: string): Promise<{ href: string }>;
}

interface VegaLogger {
  level(value?: number): number | VegaLogger;
  error(...args: readonly unknown[]): VegaLogger;
  warn(...args: readonly unknown[]): VegaLogger;
  info(...args: readonly unknown[]): VegaLogger;
  debug(...args: readonly unknown[]): VegaLogger;
}

const SCHEMA = /vega\.github\.io\/schema\/(vega|vega-lite)\/v\d/;

function isRecord(value: unknown): value is Json {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The language a spec's `$schema` names, or undefined when it names neither. */
export function schemaLanguage(spec: unknown): "vega" | "vega-lite" | undefined {
  if (!isRecord(spec) || typeof spec.$schema !== "string") return undefined;
  const match = SCHEMA.exec(spec.$schema);
  return match ? (match[1] as "vega" | "vega-lite") : undefined;
}

/** Rows of data, where a field named `url` is a value and not a reference. `format.parse` keys are field names too. */
const DATA_KEYS = new Set(["values", "datasets", "usermeta"]);
/** Properties Vega resolves through its loader: data and image URLs, and links. */
const REMOTE_KEYS = new Set(["url", "href"]);

/** Paths in the spec that would make Vega fetch a file or URL, or write a link. */
export function remoteReferences(spec: unknown): string[] {
  const found: string[] = [];
  const visit = (value: unknown, path: string, parent: string): void => {
    if (Array.isArray(value)) {
      value.forEach((item, index) => visit(item, `${path}[${index}]`, parent));
      return;
    }
    if (!isRecord(value)) return;
    for (const [key, child] of Object.entries(value)) {
      const here = path ? `${path}.${key}` : key;
      if (DATA_KEYS.has(key) || (parent === "format" && key === "parse")) continue;
      if (REMOTE_KEYS.has(key)) found.push(here);
      else visit(child, here, key);
    }
  };
  visit(spec, "", "");
  return found;
}

function weightOf(value: unknown): number {
  if (typeof value === "number") return value;
  if (value === "bold" || value === "bolder") return 700;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 400;
}

/** Vega has no canvas in Node and guesses 0.8em per character; measure with the bundled Inter instead. */
function interWidth(item: { text?: unknown; fontSize?: unknown; fontWeight?: unknown }, text?: unknown): number {
  const value = text ?? item.text;
  const line = Array.isArray(value) ? value.join(" ") : value === undefined || value === null ? "" : String(value);
  const size = typeof item.fontSize === "number" ? item.fontSize : 11;
  return size <= 0 ? 0 : measureText(line, size, weightOf(item.fontWeight));
}

async function loadInstalledVega(): Promise<LoadedVega> {
  // The specifiers are variables so the build type-checks when the optional packages are absent.
  const specifiers = ["vega", "vega-lite"];
  let modules: unknown[];
  try {
    modules = await Promise.all(specifiers.map((specifier) => import(specifier)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_MODULE_NOT_FOUND")
      throw new EngineUnavailableError("vega", `the optional "vega" and "vega-lite" packages are not installed; ${INSTALL_HINT}`);
    throw error;
  }
  const [vega, vegaLite] = modules as [VegaModule & { textMetrics: { width: typeof interWidth } }, VegaLiteModule];
  vega.textMetrics.width = interWidth;
  return { vega, vegaLite };
}

interface ChartPalette {
  background: string;
  text: string;
  muted: string;
  line: string;
  grid: string;
  category: string[];
  /** Low and high ends for continuous color, when the brand needs its own. */
  ramp?: [string, string];
}

const HOUSE_CATEGORY = ["blue", "orange", "green", "red", "purple", "teal", "brown", "pink", "gray", "yellow"].map(
  (name) => NAMED_COLORS[name]!,
);

/** Smallest contrast against the background at which a palette color still reads as a fill. */
const FILL_CONTRAST = 1.15;

export function chartPalette(brand: Brand | undefined): ChartPalette {
  if (!brand)
    return {
      background: DEFAULT_THEME.background,
      text: DEFAULT_THEME.textColor,
      muted: DEFAULT_THEME.mutedTextColor,
      line: DEFAULT_THEME.lineColor,
      grid: tint(DEFAULT_THEME.lineColor, 0.8),
      category: HOUSE_CATEGORY,
    };
  const background = brand.theme.background;
  const colors = Object.entries(brand.palette).filter(([, color]) => color.hex !== background);
  const strong = colors
    .filter(([, color]) => contrastRatio(color.hex, background) >= GRAPHIC_CONTRAST)
    .sort(([a], [b]) => Number(b === "accent") - Number(a === "accent"))
    .map(([, color]) => color.hex);
  const light = colors
    .filter(([, color]) => contrastRatio(color.hex, background) >= FILL_CONTRAST)
    .sort(([, a], [, b]) => contrastRatio(a.hex, background) - contrastRatio(b.hex, background))
    .map(([, color]) => color.hex);
  const category = strong.length > 0 ? strong : [brand.theme.lineColor];
  const grid = light[0] ?? brand.theme.lineColor;
  return {
    background,
    text: brand.theme.textColor,
    muted: brand.theme.mutedTextColor,
    line: brand.theme.lineColor,
    grid,
    category,
    ramp: [grid, category[0]!],
  };
}

function ranges(palette: ChartPalette): Json {
  return {
    category: palette.category,
    ...(palette.ramp ? { ramp: palette.ramp, heatmap: palette.ramp } : {}),
  };
}

/** The shared SVG step paints the background, so Vega leaves it transparent. */
function vegaLiteConfig(palette: ChartPalette, font: string): Json {
  return {
    background: "transparent",
    font,
    view: { stroke: palette.grid },
    title: { color: palette.text, subtitleColor: palette.muted, fontSize: 14, fontWeight: 600, anchor: "start" },
    axis: {
      domainColor: palette.line,
      tickColor: palette.line,
      gridColor: palette.grid,
      labelColor: palette.muted,
      titleColor: palette.text,
      labelFontSize: 11,
      titleFontSize: 12,
      titleFontWeight: 600,
    },
    legend: { labelColor: palette.muted, titleColor: palette.text, labelFontSize: 11, titleFontSize: 12, titleFontWeight: 600 },
    header: { labelColor: palette.text, titleColor: palette.text },
    range: ranges(palette),
    mark: { color: palette.category[0] },
    text: { color: palette.text },
  };
}

function vegaConfig(palette: ChartPalette, font: string): Json {
  return {
    background: "transparent",
    title: { color: palette.text, subtitleColor: palette.muted, font, subtitleFont: font, fontWeight: 600 },
    axis: {
      domainColor: palette.line,
      tickColor: palette.line,
      gridColor: palette.grid,
      labelColor: palette.muted,
      titleColor: palette.text,
      labelFont: font,
      titleFont: font,
    },
    legend: { labelColor: palette.muted, titleColor: palette.text, labelFont: font, titleFont: font },
    range: ranges(palette),
    text: { fill: palette.text, font },
  };
}

/** Spec keys under which strings are data, not styling. */
const NOT_STYLE = new Set(["data", "datasets", "values", "usermeta", "description"]);
/**
 * Keys that hold copy when their value is a string or array, but styling when it is an object
 * (`config.text`, `config.style.text`, a `title` object). Inside such an object, `value` is copy
 * (`encoding.text.value`, Vega's `encode.update.text.value`).
 */
const COPY = new Set(["text", "subtitle", "title"]);
const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Recolors house colors in the spec to the brand, as the native engine does, and reports colors off the palette. */
function brandSpec(spec: Json, brand: Brand, issues: Issue[]): Json {
  const palette = new Set(Object.values(brand.palette).map((color) => color.hex));
  const off = new Set<string>();
  const visit = (value: unknown, key: string, inCopy: boolean): unknown => {
    if (NOT_STYLE.has(key) || (inCopy && key === "value")) return value;
    if (COPY.has(key) && !isRecord(value)) return value;
    const childInCopy = inCopy || COPY.has(key);
    if (typeof value === "string" && HEX.test(value)) {
      const mapped = brandColor(value, brand);
      if (!palette.has(mapped)) off.add(value);
      return mapped;
    }
    if (Array.isArray(value)) return value.map((item) => visit(item, "", childInCopy));
    if (isRecord(value))
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, visit(v, k, childInCopy)]));
    return value;
  };
  const branded = visit(spec, "", false) as Json;
  if (off.size > 0)
    issues.push({
      level: "warning",
      code: "brand-off-palette",
      message: `${[...off].join(", ")} ${off.size === 1 ? "is" : "are"} not in the ${brand.name} palette (see \`diagram-kit brands ${brand.id}\`)`,
      ids: [],
    });
  return branded;
}

/** Drops the spec's own `background` (top level or in `config`), so the shared step paints the theme or nothing. */
function withoutBackground(spec: Json): { spec: Json; background?: unknown } {
  const { background, ...rest } = spec;
  let found = background;
  if (isRecord(rest.config) && "background" in rest.config) {
    const { background: configured, ...config } = rest.config;
    found ??= configured;
    rest.config = config;
  }
  return found === undefined ? { spec: rest } : { spec: rest, background: found };
}

function titleText(spec: Json): string | undefined {
  const title = isRecord(spec.title) ? spec.title.text : spec.title;
  const text = Array.isArray(title) ? title.map(String).join(" ") : typeof title === "string" ? title : undefined;
  return text?.trim() || undefined;
}

function collectingLogger(issues: Issue[], source: string): VegaLogger {
  let level = 2;
  const push = (issueLevel: Issue["level"], args: readonly unknown[]): void => {
    const message = args.map((arg) => (arg instanceof Error ? arg.message : String(arg))).join(" ");
    issues.push({
      level: issueLevel,
      code: issueLevel === "error" ? "invalid-diagram" : "chart-warning",
      message: `${source}: ${message}`,
      ids: [],
    });
  };
  const logger: VegaLogger = {
    level(value?: number) {
      if (value === undefined) return level;
      level = value;
      return logger;
    },
    error: (...args) => (push("error", args), logger),
    warn: (...args) => (push("warning", args), logger),
    info: () => logger,
    debug: () => logger,
  };
  return logger;
}

function offlineLoader(blocked: string[]): VegaLoader {
  const refuse = async (uri: string): Promise<never> => {
    blocked.push(uri);
    throw new Error(`diagram-kit renders Vega specs offline and does not load ${uri}`);
  };
  return {
    load: refuse,
    http: refuse,
    file: refuse,
    // vega-scenegraph reads `.href` off a rejected sanitize as null and crashes, so resolve to no link instead.
    sanitize: async (uri: string) => {
      blocked.push(uri);
      return { href: "" };
    },
  };
}

function element(name: string, attrs: Record<string, string>, children: SvgNode[]): SvgElement {
  return { type: "element", name, attrs: new Map(Object.entries(attrs)), children };
}

function textOf(node: SvgElement): string {
  return node.children.map((child) => (child.type === "text" ? child.value : textOf(child))).join("");
}

/** Lines of a multi-line label, which Vega writes as an unpositioned `<tspan>` then `<tspan x dy>` runs. */
function splitLines(text: SvgElement): SvgElement[] {
  const spans = text.children.filter((child): child is SvgElement => child.type === "element");
  if (spans.length === 0 || spans.some((span) => span.name !== "tspan")) return [text];
  let y = Number(text.attrs.get("y") ?? 0) || 0;
  return spans.map((span, index) => {
    if (index > 0) y += Number(span.attrs.get("dy") ?? 0) || 0;
    const line = element("text", Object.fromEntries(text.attrs), [{ type: "text", value: textOf(span) }]);
    if (y !== 0) line.attrs.set("y", String(y));
    return line;
  });
}

const PAINT_ATTRIBUTES = ["fill", "stroke", "stop-color", "color"];
const NOT_A_COLOR_NAME = new Set(["none", "transparent", "currentcolor", "inherit"]);

/** Presentation attributes a nested `<svg>` would otherwise stop its contents inheriting. */
const INHERITED = [
  "fill",
  "fill-opacity",
  "stroke",
  "stroke-width",
  "stroke-opacity",
  "stroke-miterlimit",
  "stroke-dasharray",
  "stroke-linecap",
  "stroke-linejoin",
  "font-family",
  "font-size",
  "font-weight",
  "text-anchor",
];

function clipId(node: SvgElement): string | undefined {
  return /url\(\s*['"]?#([^'")\s]+)/.exec(node.attrs.get("clip-path") ?? "")?.[1];
}

/** Box of the one rectangle in a clip path: a `<rect>`, or a path in Vega's `M x,y h w v h h -w Z` form. */
function clipBox(clip: SvgElement): [number, number, number, number] | undefined {
  const shapes = clip.children.filter((child): child is SvgElement => child.type === "element");
  const shape = shapes.length === 1 && !shapes[0]!.attrs.has("transform") ? shapes[0]! : undefined;
  if (shape?.name === "rect") {
    const box = ["x", "y", "width", "height"].map((name) => Number(shape.attrs.get(name) ?? (name.length === 1 ? 0 : NaN)));
    return box.every(Number.isFinite) ? (box as [number, number, number, number]) : undefined;
  }
  if (shape?.name !== "path") return undefined;
  const n = "(-?\\d*\\.?\\d+(?:e[-+]?\\d+)?)";
  const match = new RegExp(`^M\\s*${n}[\\s,]+${n}\\s*h\\s*${n}\\s*v\\s*${n}\\s*h\\s*${n}\\s*Z$`, "i").exec(
    (shape.attrs.get("d") ?? "").trim(),
  );
  if (!match) return undefined;
  const [x, y, w, h] = [match[1], match[2], match[3], match[4]].map(Number) as [number, number, number, number];
  return [Math.min(x, x + w), Math.min(y, y + h), Math.abs(w), Math.abs(h)];
}

/**
 * What the shared SVG step does not cover in Vega's output: it drops hidden
 * marks (overlapping axis labels stay in the SVG at opacity 0, and the PDF
 * writer would draw them), writes each line of a label as its own `<text>`,
 * uses numeric font weights, spells CSS color names as colors the PDF writer
 * reads, wraps each clipped mark group in a `<svg>` the size of its clip so
 * the PDF writer draws it as an image instead of unclipped, and adds a title
 * and description.
 */
export function tidyVegaSvg(
  svg: string,
  meta: { title?: string; description: string; color?: (name: string) => string | undefined },
): string {
  const { root } = parseSvg(svg);
  const clips = new Map<string, SvgElement>();
  for (const node of walk(root)) {
    const id = node.attrs.get("id");
    if (id && localName(node.name) === "clipPath") clips.set(id, node);
  }
  const tidy = (node: SvgElement, inherited: Record<string, string>): void => {
    const children: SvgNode[] = [];
    for (const child of node.children) {
      if (child.type === "text") {
        children.push(child);
        continue;
      }
      const opacity = child.attrs.get("opacity");
      if (opacity !== undefined && Number(opacity) === 0) continue;
      const weight = child.attrs.get("font-weight");
      if (weight !== undefined && !/^\d+$/.test(weight)) child.attrs.set("font-weight", String(weightOf(weight)));
      for (const name of PAINT_ATTRIBUTES) {
        const value = child.attrs.get(name);
        if (!value || !/^[a-z]+$/i.test(value) || NOT_A_COLOR_NAME.has(value.toLowerCase())) continue;
        const resolved = meta.color?.(value);
        if (resolved) child.attrs.set(name, resolved);
      }
      if (child.name === "text") {
        children.push(...splitLines(child));
        continue;
      }
      const next = { ...inherited };
      for (const name of INHERITED) {
        const value = child.attrs.get(name);
        if (value !== undefined) next[name] = value;
      }
      tidy(child, next);
      const clip = clips.get(clipId(child) ?? "");
      const box = clip && clipBox(clip);
      if (!clip || !box || box[2] <= 0 || box[3] <= 0) {
        children.push(child);
        continue;
      }
      const transform = child.attrs.get("transform");
      child.attrs.delete("transform");
      const viewport = element(
        "svg",
        {
          ...inherited,
          x: String(box[0]),
          y: String(box[1]),
          width: String(box[2]),
          height: String(box[3]),
          viewBox: box.join(" "),
        },
        [child],
      );
      children.push(transform ? element("g", { transform }, [viewport]) : viewport);
    }
    node.children = children;
  };
  tidy(root, {});
  const head = [
    ...(meta.title ? [element("title", {}, [{ type: "text", value: meta.title }])] : []),
    element("desc", {}, [{ type: "text", value: meta.description }]),
  ];
  root.children.unshift(...head);
  root.attrs.set("role", "img");
  return serializeSvg(root);
}

/** A CSS color name as `#rrggbb`, parsed by the d3-color inside Vega, or undefined when it is not one. */
function cssColor(vega: VegaModule): (name: string) => string | undefined {
  return (name) => {
    const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(vega.interpolateColors([name, name])(0));
    // d3-color reads an unknown name as black.
    if (!rgb || (rgb[0] === "rgb(0, 0, 0)" && name.toLowerCase() !== "black")) return undefined;
    return `#${rgb
      .slice(1, 4)
      .map((channel) => Number(channel).toString(16).padStart(2, "0"))
      .join("")}`;
  };
}

function parseSpec(source: EngineSource): { spec: Json; kind: "vega" | "vega-lite" } {
  if (source.kind !== "text" || !VEGA_LANGUAGES.some((language) => language.id === source.language))
    throw new EngineInputError("vega", "the vega engine draws Vega-Lite (.vl.json) and Vega (.vg.json) specs only");
  let spec: unknown;
  try {
    spec = JSON.parse(source.text.replace(/^\uFEFF/, ""));
  } catch (error) {
    throw new EngineInputError("vega", `the ${source.language} spec is not valid JSON: ${(error as Error).message}`);
  }
  if (!isRecord(spec)) throw new EngineInputError("vega", `a ${source.language} spec is a JSON object`);
  const named = schemaLanguage(spec);
  if (typeof spec.$schema === "string" && !named)
    throw new EngineInputError("vega", `$schema ${spec.$schema} is not a Vega or Vega-Lite schema`);
  const kind = named ?? (source.language as "vega" | "vega-lite");
  const remote = remoteReferences(spec);
  if (remote.length > 0)
    throw new EngineInputError(
      "vega",
      `the vega engine renders inline data only and does not load URLs or write links; remove ${remote.join(", ")} ` +
        "and put the rows in data.values (or top-level datasets)",
    );
  return { spec, kind };
}

export interface VegaEngineOptions {
  /** Loads Vega and Vega-Lite. Tests pass a stand-in; the default imports the installed packages. */
  load?: () => Promise<LoadedVega>;
}

export function createVegaEngine(engineOptions: VegaEngineOptions = {}): DiagramEngine {
  const load = engineOptions.load ?? loadInstalledVega;
  let loaded: Promise<LoadedVega> | undefined;
  const modules = async (): Promise<LoadedVega> => {
    loaded ??= load();
    let result: LoadedVega;
    try {
      result = await loaded;
    } catch (error) {
      loaded = undefined;
      throw error;
    }
    const wrong = (
      [
        ["vega", result.vega.version],
        ["vega-lite", result.vegaLite.version],
      ] as const
    ).filter(([name, version]) => version !== VEGA_PACKAGES[name]);
    if (wrong.length > 0)
      throw new EngineUnavailableError(
        "vega",
        `diagram-kit is pinned to ${wrong.map(([name]) => `${name} ${VEGA_PACKAGES[name]}`).join(" and ")} but ` +
          `${wrong.map(([name, version]) => `${name} ${version}`).join(" and ")} ${wrong.length === 1 ? "is" : "are"} installed; ${INSTALL_HINT}`,
      );
    return result;
  };

  return defineSvgEngine({
    id: "vega",
    name: "Vega-Lite",
    summary:
      `Vega-Lite ${VEGA_PACKAGES["vega-lite"]} and Vega ${VEGA_PACKAGES.vega} charts from a .vl.json or .vg.json spec with inline data: ` +
      "finding trends, SLA burn-downs, control coverage over time, Gantt-style remediation timelines, bars, and heatmaps.",
    inputs: ["text"],
    languages: VEGA_LANGUAGES,

    async status(): Promise<EngineStatus> {
      try {
        await modules();
        return { available: true, version: VEGA_PACKAGES["vega-lite"] };
      } catch (error) {
        return {
          available: false,
          reason:
            error instanceof EngineUnavailableError
              ? error.message.replace(/^the vega engine is not available: /, "")
              : String(error),
        };
      }
    },

    async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
      const { spec: parsed, kind } = parseSpec(source);
      const { vega, vegaLite } = await modules();
      const issues: Issue[] = [];
      const { spec: input, background } = withoutBackground(parsed);
      const notes =
        background === undefined
          ? []
          : [`background ${JSON.stringify(background)} is replaced by the theme background (none with --transparent)`];
      const spec = context.brand ? brandSpec(input, context.brand, issues) : input;
      const palette = chartPalette(context.brand);
      const runtime =
        kind === "vega-lite"
          ? vega.parse(
              vegaLite.compile(spec, {
                config: vegaLiteConfig(palette, context.fontFamily),
                logger: collectingLogger(issues, "vega-lite"),
              }).spec,
            )
          : vega.parse(spec, vegaConfig(palette, context.fontFamily));
      const blocked: string[] = [];
      const view = new vega.View(runtime, {
        renderer: "none",
        loader: offlineLoader(blocked),
        logger: collectingLogger(issues, "vega"),
        logLevel: vega.Warn,
      });
      let raw: string;
      try {
        raw = await view.toSVG();
      } finally {
        view.finalize();
      }
      if (blocked.length > 0)
        throw new EngineInputError("vega", `the vega engine blocked a network or file reference: ${[...new Set(blocked)].join(", ")}`);
      const title = titleText(spec);
      const description =
        (typeof spec.description === "string" && spec.description.trim()) ||
        `${kind === "vega" ? "Vega" : "Vega-Lite"} chart${title ? `: ${title}` : ""}`;
      return {
        svg: tidyVegaSvg(raw, { ...(title ? { title } : {}), description, color: cssColor(vega) }),
        ...(title ? { title } : {}),
        description,
        notes,
        issues,
      };
    },
  });
}

export const vegaEngine = createVegaEngine();
