import { inflateRawSync } from "node:zlib";

import { resolveColor } from "./colors.js";
import { ERASER_FONT_SCALE } from "./eraser.js";
import { slug } from "./eraserDsl.js";
import type { Point } from "./geometry.js";
import { resolveIcon } from "./icons/registry.js";
import {
  type Diagram,
  type DiagramElement,
  type GroupElement,
  ROLES,
  type RelationshipElement,
  type Role,
  SHAPES,
  type ShapeElement,
  type TextSpec,
  parseDiagram,
} from "./schema.js";

/**
 * Converts a draw.io / diagrams.net document (`.drawio`, uncompressed or
 * compressed) into a diagram-kit document with a fixed layout. Containers
 * become groups, image cells become icons (lucide and AWS icons are mapped
 * back to their names, anything else is embedded), shapes keep their outline,
 * and edges keep their waypoints and ports.
 */

interface Geometry {
  x: number;
  y: number;
  width: number;
  height: number;
  points: Point[];
  sourcePoint?: Point;
  targetPoint?: Point;
}

interface Cell {
  id: string;
  parent?: string;
  value: string;
  base: string;
  style: Record<string, string>;
  vertex: boolean;
  edge: boolean;
  source?: string;
  target?: string;
  geometry: Geometry;
}

const ENTITIES: Record<string, string> = {
  lt: "<",
  gt: ">",
  quot: '"',
  amp: "&",
  apos: "'",
  nbsp: " ",
};

/** XML's `Char` production: anything else would make the rendered SVG invalid. */
function isXmlChar(code: number): boolean {
  return (
    code === 0x9 ||
    code === 0xa ||
    code === 0xd ||
    (code >= 0x20 && code <= 0xd7ff) ||
    (code >= 0xe000 && code <= 0xfffd) ||
    (code >= 0x10000 && code <= 0x10ffff)
  );
}

function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (match, code: string) => {
    if (code.startsWith("#")) {
      const hex = code[1] === "x" || code[1] === "X";
      const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10);
      return isXmlChar(point) ? String.fromCodePoint(point) : match;
    }
    return ENTITIES[code.toLowerCase()] ?? match;
  });
}

/** Decodes `%XX` escapes, leaving any sequence that is not valid UTF-8 as written. */
function decodePercentEscapes(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value.replace(/(?:%[0-9a-f]{2})+/gi, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });
  }
}

function attributes(tag: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const match of tag.matchAll(/([\w:-]+)="([^"]*)"/g))
    out[match[1]!] = decodeEntities(match[2]!);
  return out;
}

function parseStyle(style: string | undefined): { base: string; props: Record<string, string> } {
  const props: Record<string, string> = {};
  let base = "";
  for (const part of (style ?? "").split(";")) {
    if (!part) continue;
    const eq = part.indexOf("=");
    if (eq < 0) {
      base ||= part;
      continue;
    }
    props[part.slice(0, eq)] = part.slice(eq + 1);
  }
  return { base: props.shape ?? base, props };
}

function point(tag: string): Point {
  const attrs = attributes(tag);
  return { x: Number(attrs.x ?? 0), y: Number(attrs.y ?? 0) };
}

function parseGeometry(inner: string | undefined): Geometry {
  const geometry: Geometry = { x: 0, y: 0, width: 0, height: 0, points: [] };
  if (!inner) return geometry;
  const tag = /<mxGeometry\b([^>]*?)(\/>|>([\s\S]*?)<\/mxGeometry>)/.exec(inner);
  if (!tag) return geometry;
  const attrs = attributes(tag[1] ?? "");
  geometry.x = Number(attrs.x ?? 0);
  geometry.y = Number(attrs.y ?? 0);
  geometry.width = Number(attrs.width ?? 0);
  geometry.height = Number(attrs.height ?? 0);
  const body = tag[3] ?? "";
  const array = /<Array\b[^>]*as="points"[^>]*>([\s\S]*?)<\/Array>/.exec(body);
  if (array)
    for (const p of array[1]!.matchAll(/<mxPoint\b([^>]*)\/>/g)) geometry.points.push(point(p[1]!));
  const source = /<mxPoint\b([^>]*as="sourcePoint"[^>]*)\/>/.exec(body);
  const target = /<mxPoint\b([^>]*as="targetPoint"[^>]*)\/>/.exec(body);
  if (source) geometry.sourcePoint = point(source[1]!);
  if (target) geometry.targetPoint = point(target[1]!);
  return geometry;
}

/** Largest page a compressed draw.io page may inflate to. A small file can otherwise expand without limit. */
const MAX_DRAWIO_PAGE_BYTES = 16 * 1024 * 1024;
// Deflate never grows its input by more than a few bytes per block, so base64
// text this long cannot inflate to a page under the cap.
const MAX_DRAWIO_ENCODED_CHARS = Math.ceil((MAX_DRAWIO_PAGE_BYTES * 1.01 * 4) / 3) + 1024;

/** One `<diagram>` page of a draw.io file, still compressed when draw.io stored it so. */
export interface DrawioPage {
  name?: string;
  body: string;
}

/** Lists a file's pages; a bare `<mxGraphModel>` is a single unnamed page. */
export function drawioPages(document: string): DrawioPage[] {
  const pages = [...document.matchAll(/<diagram\b([^>]*)>([\s\S]*?)<\/diagram>/g)].map(
    (match): DrawioPage => {
      const name = attributes(match[1] ?? "").name;
      return { ...(name ? { name } : {}), body: match[2] ?? "" };
    },
  );
  if (pages.length > 0) return pages;
  if (document.includes("<mxGraphModel")) return [{ body: document }];
  throw new Error("no draw.io diagram page found");
}

/** Picks a page by 1-based number or by name. */
function selectPage(pages: DrawioPage[], page: number | string | undefined): number {
  if (page === undefined) return 0;
  const index =
    typeof page === "number" ? page - 1 : pages.findIndex((candidate) => candidate.name === page);
  if (Number.isInteger(index) && index >= 0 && index < pages.length) return index;
  const names = pages.map((candidate, i) => `${i + 1} "${candidate.name ?? `Page-${i + 1}`}"`);
  throw new Error(`draw.io page ${JSON.stringify(page)} not found; pages are ${names.join(", ")}`);
}

/** Returns a page's mxGraphModel XML, inflating it when draw.io stored the page compressed. */
function pageXml(page: DrawioPage, number: number): string {
  if (page.body.includes("<mxGraphModel")) return page.body;
  const compressed = page.body.trim();
  if (!compressed) throw new Error("draw.io page is empty");
  const name = page.name ?? String(number);
  const tooLarge = (cause?: unknown): Error =>
    new Error(
      `draw.io page "${name}" is larger than ${MAX_DRAWIO_PAGE_BYTES / 1024 / 1024} MiB once inflated`,
      { cause },
    );
  if (compressed.length > MAX_DRAWIO_ENCODED_CHARS) throw tooLarge();
  let inflated: Buffer;
  try {
    inflated = inflateRawSync(Buffer.from(compressed, "base64"), {
      maxOutputLength: MAX_DRAWIO_PAGE_BYTES,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ERR_BUFFER_TOO_LARGE") throw tooLarge(error);
    throw error;
  }
  return decodePercentEscapes(inflated.toString("utf8"));
}

export function parseDrawioCells(document: string, page?: number | string): Cell[] {
  const pages = drawioPages(document);
  const index = selectPage(pages, page);
  const xml = pageXml(pages[index]!, index + 1);
  const cells: Cell[] = [];
  const pattern =
    /<(object|UserObject)\b([^>]*)>\s*<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)\s*<\/\1>|<mxCell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/mxCell>)/g;
  for (const match of xml.matchAll(pattern)) {
    const wrapper = match[1] ? attributes(match[2] ?? "") : {};
    const attrs = attributes((match[1] ? match[3] : match[5]) ?? "");
    const inner = match[1] ? match[4] : match[6];
    const id = wrapper.id ?? attrs.id;
    if (!id) continue;
    const { base, props } = parseStyle(attrs.style);
    cells.push({
      id,
      parent: attrs.parent,
      value: wrapper.label ?? attrs.value ?? "",
      base,
      style: props,
      vertex: attrs.vertex === "1",
      edge: attrs.edge === "1",
      source: attrs.source,
      target: attrs.target,
      geometry: parseGeometry(inner),
    });
  }
  return cells;
}

function htmlToText(value: string): string {
  return decodeEntities(
    value
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(div|p|li)>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .replace(/\n{2,}/g, "\n")
    .trim();
}

interface TextDefaults {
  color?: string;
  fontSize?: number;
  fontWeight?: number;
}

function htmlBlockToText(inner: string): string {
  return decodeEntities(
    inner
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\u00a0/g, " ")
    .trim();
}

/** Splits draw.io rich labels into text blocks, one per `<font>` run (or explicit `<div>` block for diagram-kit exports). */
function htmlToSpecs(
  value: string,
  fallback: TextDefaults,
  options: { preservePlainBreaks?: boolean; explicitBlocks?: boolean } = {},
): TextSpec[] {
  if (!value.trim()) return [];
  if (options.explicitBlocks) {
    const blocks = [...value.matchAll(/<div\b[^>]*>([\s\S]*?)<\/div>/gi)];
    if (blocks.length > 0) {
      const specs: TextSpec[] = [];
      blocks.forEach((match, index) => {
        const inner = match[1] ?? "";
        const text = htmlBlockToText(inner);
        if (!text) return;
        const fontMatch = /<font\b([^>]*)>/i.exec(inner);
        const attrs = fontMatch ? attributes(fontMatch[1] ?? "") : {};
        const size = /font-size:\s*([\d.]+)px/.exec(attrs.style ?? "")?.[1];
        const bold = /<(?:b|strong)\b/i.test(inner);
        specs.push({
          text,
          ...withDefaults(
            index === 0
              ? {
                  color: colorOf(attrs.color) ?? fallback.color,
                  fontSize: size ? Number(size) : fallback.fontSize,
                  fontWeight: bold ? 700 : fallback.fontWeight,
                }
              : {
                  color: colorOf(attrs.color),
                  fontSize: size ? Number(size) : undefined,
                  fontWeight: bold ? 700 : undefined,
                },
          ),
        });
      });
      if (specs.length > 0) return specs;
    }
  }
  if (!/<font\b/i.test(value)) {
    const text =
      options.preservePlainBreaks && !/<[a-z!/][^>]*>/i.test(value)
        ? value.replace(/\u00a0/g, " ").trim()
        : htmlToText(value);
    return text ? [{ text, ...withDefaults(fallback) }] : [];
  }
  const specs: TextSpec[] = [];
  let last = 0;
  for (const match of value.matchAll(/<font\b([^>]*)>([\s\S]*?)<\/font>/gi)) {
    const between = htmlToText(value.slice(last, match.index));
    if (between) specs.push({ text: between, ...withDefaults(fallback) });
    last = (match.index ?? 0) + match[0].length;
    const attrs = attributes(match[1] ?? "");
    const size = /font-size:\s*([\d.]+)px/.exec(attrs.style ?? "")?.[1];
    const text = htmlToText(match[2] ?? "");
    if (!text) continue;
    specs.push({
      text,
      ...withDefaults({
        color: attrs.color ?? fallback.color,
        fontSize: size ? Number(size) : fallback.fontSize,
        fontWeight: fallback.fontWeight,
      }),
    });
  }
  const tail = htmlToText(value.slice(last));
  if (tail) specs.push({ text: tail, ...withDefaults(fallback) });
  return specs;
}

function withDefaults(values: TextDefaults): Partial<TextSpec> {
  return {
    ...(values.color && values.color !== "none" ? { color: values.color } : {}),
    ...(values.fontSize ? { fontSize: values.fontSize } : {}),
    ...(values.fontWeight ? { fontWeight: values.fontWeight } : {}),
  };
}

/** draw.io packs bold, italic, and underline into the bits of `fontStyle`; only bold is drawn. */
function fontWeightOf(style: Record<string, string>): number | undefined {
  return Number(style.fontStyle) & 1 ? 700 : undefined;
}

/** draw.io's stylesheet strokes and fills a box whose style names neither color. */
const DEFAULT_STROKE = "#000000";
const DEFAULT_FILL = "#FFFFFF";

/** A `dashPattern` that opens with a 1-length dash draws dots. */
function dashStyle(style: Record<string, string>): "dashed" | "dotted" | undefined {
  if (style.dashed !== "1") return undefined;
  const first = Number(style.dashPattern?.trim().split(/\s+/)[0]);
  return Number.isFinite(first) && first > 0 && first <= 1 ? "dotted" : "dashed";
}

function outlinePatternOf(value: string | undefined): ShapeElement["outlinePattern"] {
  switch (value) {
    case "solid":
    case "dashed":
    case "dotted":
    case "double":
      return value;
    default:
      return undefined;
  }
}

function roleOf(value: string | undefined): Role | undefined {
  return value && (ROLES as readonly string[]).includes(value) ? (value as Role) : undefined;
}

function colorOf(value: string | undefined): string | undefined {
  if (!value || value === "none" || value === "default") return undefined;
  return value.startsWith("#") ? value.toUpperCase() : (resolveColor(value) ?? value);
}

function decodeImage(data: string): string | null {
  const match = /^data:image\/svg\+xml(;base64)?,(.*)$/s.exec(data);
  if (!match) return null;
  const payload = match[2] ?? "";
  try {
    // draw.io drops ";base64" because ";" separates style entries, so try base64 first.
    const decoded = Buffer.from(payload, "base64").toString("utf8");
    if (decoded.includes("<svg")) return decoded;
  } catch {
    // fall through to URL decoding
  }
  try {
    const decoded = decodeURIComponent(payload);
    return decoded.includes("<svg") ? decoded : null;
  } catch {
    return null;
  }
}

/** Maps an embedded image back to a bundled icon when it is one, else embeds it. */
export function iconFromImage(image: string): { icon: string; color?: string } | null {
  if (!image) return null;
  const svg = decodeImage(image);
  if (svg) {
    const classes = /\sclass="([^"]*)"/.exec(svg)?.[1]?.split(/\s+/) ?? [];
    const outlineNames = classes
      .map((name) => /^(?:lucide|feather)-([a-z0-9-]+)$/.exec(name)?.[1])
      .filter((name): name is string => Boolean(name))
      .sort((a, b) => Number(a.endsWith("-icon")) - Number(b.endsWith("-icon")));
    const outline = outlineNames.find((name) => resolveIcon(`lucide:${name}`));
    if (outline) {
      const stroke = /\sstroke="(#[0-9a-fA-F]{3,8})"/.exec(svg)?.[1];
      return { icon: `lucide:${outline}`, ...(stroke ? { color: stroke.toUpperCase() } : {}) };
    }
    const title = /<title>([^<]+)<\/title>/.exec(svg)?.[1]?.trim();
    const aws =
      title &&
      /^Icon-(?:Architecture|Resource)\/\d+\/(?:Arch|Res)_(.+?)(?:_\d+)?$/.exec(title)?.[1];
    if (aws) {
      const ref = `aws:${slug(aws.replace(/_/g, "-"))}`;
      if (resolveIcon(ref)) return { icon: ref };
    }
    if (title && /\srole="img"/.test(svg)) {
      const brand = `brand:${title
        .toLowerCase()
        .replace(/\+/g, "plus")
        .replace(/\./g, "dot")
        .replace(/&/g, "and")
        .replace(/[^a-z0-9]/g, "")}`;
      if (resolveIcon(brand)) return { icon: brand };
    }
    return { icon: `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}` };
  }
  if (/^data:image\/(png|jpe?g|webp);base64,/.test(image)) return { icon: image };
  if (/^data:image\/(png|jpe?g|webp),/.test(image)) return { icon: image.replace(",", ";base64,") };
  return null;
}

const SHAPE_MAP: Record<string, ShapeElement["shape"]> = {
  ellipse: "oval",
  rhombus: "diamond",
  cylinder: "cylinder",
  cylinder3: "cylinder",
  document: "document",
  note: "note",
  hexagon: "hexagon",
  parallelogram: "parallelogram",
  triangle: "triangle",
  trapezoid: "trapezoid",
  star: "star",
};

function shapeOf(base: string, style: Record<string, string>): ShapeElement["shape"] {
  const named = style.diagramKitShape;
  if (named && (SHAPES as readonly string[]).includes(named)) return named as ShapeElement["shape"];
  // A partial rectangle drawn with only its top and bottom is the data flow diagram store.
  if (
    base === "partialRectangle" &&
    style.left === "0" &&
    style.right === "0" &&
    style.top !== "0" &&
    style.bottom !== "0"
  )
    return "datastore";
  return SHAPE_MAP[base] ?? (style.rounded === "1" ? "rounded" : "rectangle");
}

type Side = "left" | "right" | "top" | "bottom";

function sideFromFraction(x: number, y: number): Side {
  const distances: [Side, number][] = [
    ["left", x],
    ["right", 1 - x],
    ["top", y],
    ["bottom", 1 - y],
  ];
  distances.sort((a, b) => a[1] - b[1]);
  return distances[0]![0];
}

function horizontal(side: Side): boolean {
  return side === "left" || side === "right";
}

const OUTWARD: Record<Side, Point> = {
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
};

/** How far a route steps out from a side before turning back toward it. */
const STUB = 20;

/**
 * Rebuilds the orthogonal polyline draw.io draws through the waypoints. The
 * route leaves straight out of the exit side, each bend keeps the current
 * direction where it can and never doubles back over the segment before it,
 * and the last segment runs into the entry side.
 */
function orthogonalize(points: Point[], exit: Side | undefined, entry: Side | undefined): Point[] {
  const route = bendThrough(points, exit, entry);
  if (!exit || route.length < 2) return route;
  const start = route[0]!;
  const outward = OUTWARD[exit];
  const ahead = (p: Point): number => (p.x - start.x) * outward.x + (p.y - start.y) * outward.y;
  if (ahead(route[1]!) > 0.5) return route;
  // The first segment would run along the exit side. Step out first: halfway
  // when the sides face each other, as draw.io draws them, else a stub's length.
  const entryOutward = entry ? OUTWARD[entry] : undefined;
  const gap = ahead(points[points.length - 1]!);
  const facing =
    points.length === 2 &&
    entryOutward?.x === -outward.x &&
    entryOutward?.y === -outward.y &&
    gap > 0;
  const step = facing ? gap / 2 : STUB;
  const stepOut = { x: start.x + outward.x * step, y: start.y + outward.y * step };
  return bendThrough([start, stepOut, ...points.slice(1)], exit, entry);
}

function bendThrough(points: Point[], exit: Side | undefined, entry: Side | undefined): Point[] {
  if (points.length < 2) return points;
  const out: Point[] = [points[0]!];
  let heading: Point | undefined = exit ? OUTWARD[exit] : undefined;
  const push = (point: Point): void => {
    const previous = out[out.length - 1]!;
    if (Math.abs(previous.x - point.x) < 0.5 && Math.abs(previous.y - point.y) < 0.5) return;
    heading = { x: Math.sign(point.x - previous.x), y: Math.sign(point.y - previous.y) };
    out.push(point);
  };
  const reverses = (from: Point, to: Point): boolean =>
    heading !== undefined &&
    ((heading.x !== 0 && Math.sign(to.x - from.x) === -heading.x) ||
      (heading.y !== 0 && Math.sign(to.y - from.y) === -heading.y));
  if (exit) {
    const outward = OUTWARD[exit];
    const start = points[0]!;
    const next = points[1]!;
    if ((next.x - start.x) * outward.x + (next.y - start.y) * outward.y < 0)
      push({ x: start.x + outward.x * STUB, y: start.y + outward.y * STUB });
  }
  for (let i = 1; i < points.length; i++) {
    const p = out[out.length - 1]!;
    const q = points[i]!;
    if (Math.abs(p.x - q.x) < 0.5 || Math.abs(p.y - q.y) < 0.5) {
      push(q);
      continue;
    }
    const horizontalFirst = { x: q.x, y: p.y };
    const verticalFirst = { x: p.x, y: q.y };
    if (i === points.length - 1 && entry) {
      const outward = OUTWARD[entry];
      const corner = horizontal(entry) ? verticalFirst : horizontalFirst;
      const arrivesFromOutside = (q.x - corner.x) * outward.x + (q.y - corner.y) * outward.y < 0;
      if (arrivesFromOutside && !reverses(p, corner)) {
        push(corner);
      } else {
        const stub = { x: q.x + outward.x * STUB, y: q.y + outward.y * STUB };
        if (horizontal(entry)) {
          push({ x: stub.x, y: p.y });
          push({ x: stub.x, y: q.y });
        } else {
          push({ x: p.x, y: stub.y });
          push({ x: q.x, y: stub.y });
        }
      }
      push(q);
      continue;
    }
    const along = heading
      ? heading.x !== 0
        ? horizontalFirst
        : verticalFirst
      : Math.abs(q.x - p.x) >= Math.abs(q.y - p.y)
        ? horizontalFirst
        : verticalFirst;
    push(reverses(p, along) ? (along === horizontalFirst ? verticalFirst : horizontalFirst) : along);
    push(q);
  }
  return out;
}

export interface DrawioImportOptions {
  title?: string;
  /**
   * Font scale for the result. draw.io sizes text for Helvetica, which runs
   * narrower than Inter; Eraser exports are sized for Eraser's own font.
   */
  fontScale?: number;
  /** Page to import, by 1-based number or name. Defaults to the first page. */
  page?: number | string;
}

/** A cell id an author chose, such as `grc-meta` or `f12`, rather than draw.io's numbers or random ids. */
function readableId(id: string): boolean {
  return /^[a-z]/.test(id) && slug(id) === id;
}

/** File extensions draw.io saves diagrams under. */
export const DRAWIO_EXTENSIONS: readonly string[] = [".drawio", ".dio"];

/** True for paths whose extension says the file is a draw.io diagram. */
export function isDrawioPath(path: string): boolean {
  const lower = path.toLowerCase();
  return DRAWIO_EXTENSIONS.some((extension) => lower.endsWith(extension));
}

export function importDrawio(document: string, options: DrawioImportOptions = {}): Diagram {
  const pages = drawioPages(document);
  const pageIndex = selectPage(pages, options.page);
  const cells = parseDrawioCells(document, pageIndex + 1);
  const pageName = (index: number): string => pages[index]?.name ?? `Page-${index + 1}`;
  const notes =
    pages.length > 1
      ? [
          `draw.io file has ${pages.length} pages (${pages.map((_, i) => `"${pageName(i)}"`).join(", ")}); ` +
            `imported page ${pageIndex + 1} "${pageName(pageIndex)}". Pick another with the page option (--page).`,
        ]
      : [];
  // Eraser exports its stadium-shaped "oval" as a draw.io ellipse.
  const fromEraser = /<diagram\b[^>]*\bid="eraser-export"/.test(document);
  // Files written by exportDrawio already use Inter sizing, so they do not need draw.io's 0.9 scale;
  // when the source diagram carried its own fontScale (for example an imported draw.io or Eraser file), keep it.
  const fromDiagramKit = /<mxfile\b[^>]*\b(?:host|type)="diagram-kit"/.test(document);
  const exportedFontScale = fromDiagramKit
    ? positive(/<mxfile\b[^>]*\bdiagramKitFontScale="([^"]+)"/.exec(document)?.[1])
    : undefined;
  const byId = new Map(cells.map((cell) => [cell.id, cell]));
  const layers = new Set(cells.filter((cell) => !cell.vertex && !cell.edge).map((cell) => cell.id));
  const childCount = new Map<string, number>();
  for (const cell of cells) {
    if (cell.vertex && cell.parent && !layers.has(cell.parent)) {
      childCount.set(cell.parent, (childCount.get(cell.parent) ?? 0) + 1);
    }
  }
  const edgeLabels = new Map<string, string[]>();
  for (const cell of cells) {
    if (cell.vertex && cell.parent && byId.get(cell.parent)?.edge) {
      const list = edgeLabels.get(cell.parent) ?? [];
      list.push(htmlToText(cell.value));
      edgeLabels.set(cell.parent, list);
    }
  }

  const origin = new Map<string, Point>();
  const absolute = (cell: Cell): Point => {
    const cached = origin.get(cell.id);
    if (cached) return cached;
    const parent = cell.parent ? byId.get(cell.parent) : undefined;
    const base = parent && parent.vertex ? absolute(parent) : { x: 0, y: 0 };
    const result = { x: base.x + cell.geometry.x, y: base.y + cell.geometry.y };
    origin.set(cell.id, result);
    return result;
  };

  const usedIds = new Set<string>();
  const ids = new Map<string, string>();
  // Author-chosen ids survive re-imports, so they keep their names before label slugs are handed out.
  for (const cell of cells) {
    if (!readableId(cell.id) || usedIds.has(cell.id)) continue;
    if (!(cell.vertex || cell.edge) || (cell.parent && byId.get(cell.parent)?.edge)) continue;
    usedIds.add(cell.id);
    ids.set(cell.id, cell.id);
  }
  const idFor = (cell: Cell, hint: string): string => {
    const known = ids.get(cell.id);
    if (known) return known;
    const root = slug(hint).slice(0, 40) || `cell-${cell.id}`;
    let id = root;
    for (let n = 2; usedIds.has(id); n++) id = `${root}-${n}`;
    usedIds.add(id);
    ids.set(cell.id, id);
    return id;
  };
  const kindOf = (cell: Cell): string => {
    if ((childCount.get(cell.id) ?? 0) > 0) return "group";
    if (cell.geometry.width < 1 || cell.geometry.height < 1) return "anchor";
    if (cell.base === "text") return "text";
    if (cell.base === "image") return "icon";
    return "shape";
  };
  for (const cell of cells) {
    if (!cell.vertex || (cell.parent && byId.get(cell.parent)?.edge)) continue;
    idFor(cell, htmlToText(cell.value).split("\n")[0] || kindOf(cell));
  }

  const elements: DiagramElement[] = [];
  const groupIds = new Set<string>();
  for (const cell of cells) {
    if (!cell.vertex || (cell.parent && byId.get(cell.parent)?.edge)) continue;
    const { x, y } = absolute(cell);
    const { width, height } = cell.geometry;
    const style = cell.style;
    const id = ids.get(cell.id)!;
    const parent = cell.parent ? byId.get(cell.parent) : undefined;
    const containerId =
      parent?.vertex && (childCount.get(parent.id) ?? 0) > 0 ? ids.get(parent.id) : undefined;
    const fontSize = style.fontSize ? Number(style.fontSize) : undefined;
    const fontWeight = fontWeightOf(style);
    const fontColor = colorOf(style.fontColor);
    const stroke = colorOf(style.strokeColor);
    const fill = colorOf(style.fillColor);
    const borderWidth = positive(style.strokeWidth);
    const role = roleOf(style.diagramKitRole);
    const common = {
      id,
      ...(containerId ? { containerId } : {}),
      ...(role ? { role } : {}),
    };

    if (width < 1 || height < 1) {
      // Zero-area cells are anchors that free-standing lines attach to; keep them invisible.
      elements.push({
        tag: "Shape",
        ...common,
        shape: "rectangle",
        x,
        y,
        width: Math.max(width, 1),
        height: Math.max(height, 1),
        bgColor: "transparent",
        borderStyle: "none",
      });
      continue;
    }

    if ((childCount.get(cell.id) ?? 0) > 0 || style.container === "1" || cell.base === "swimlane") {
      const title = htmlToText(cell.value);
      // A swimlane turned on its side has its header strip down the left edge. draw.io
      // fills the strip with `fillColor` and the body with `swimlaneFillColor`.
      const lane = cell.base === "swimlane" && style.horizontal === "0";
      const group: GroupElement = {
        tag: "Group",
        ...common,
        x,
        y,
        width,
        height,
        ...(title
          ? { title: { text: title, ...withDefaults({ color: fontColor, fontSize, fontWeight }) } }
          : {}),
        ...(lane ? { titleStyle: "lane" as const, ...(fill ? { titleBgColor: fill } : {}) } : {}),
        ...(stroke ? { color: stroke } : { borderStyle: "none" as const }),
        bgColor: (lane ? colorOf(style.swimlaneFillColor) : fill) ?? "transparent",
        ...(stroke && dashStyle(style) ? { borderStyle: dashStyle(style) } : {}),
        ...(stroke && borderWidth ? { borderWidth } : {}),
        ...(style.diagramKitIcon ? { icon: style.diagramKitIcon } : {}),
      };
      const titleStyle = style.diagramKitTitleStyle;
      if (titleStyle === "plain" || titleStyle === "tab" || titleStyle === "lane")
        group.titleStyle = titleStyle;
      const titleBg = colorOf(style.diagramKitTitleBg);
      if (titleBg) group.titleBgColor = titleBg;
      groupIds.add(cell.id);
      elements.push(group);
      continue;
    }

    if (cell.base === "text") {
      const text = htmlToText(cell.value);
      if (!text) continue;
      const size = fontSize ?? 12;
      const lines =
        style.whiteSpace === "wrap"
          ? Math.max(text.split("\n").length, Math.round(height / (size * 1.3)))
          : text.split("\n").length;
      const offset =
        style.verticalAlign === "top" ? 0 : Math.max(0, (height - lines * size * 1.3) / 2);
      // draw.io text cells are often wider than their container; wrap inside it instead.
      const containerRight =
        containerId && parent ? absolute(parent).x + parent.geometry.width - 4 : Infinity;
      const fitted = Math.max(Math.min(width, containerRight - x), Math.min(width, 40));
      elements.push({
        tag: "Textbox",
        ...common,
        text,
        x,
        y: y + offset,
        width: fitted,
        ...(style.whiteSpace === "wrap" ? { wrap: true } : {}),
        ...(fontSize ? { fontSize } : {}),
        ...(fontColor ? { color: fontColor } : {}),
        ...(fill ? { bgColor: fill } : {}),
        ...(fontWeight ? { fontWeight } : {}),
        hAlign: style.align === "center" ? "center" : style.align === "right" ? "right" : "left",
      });
      continue;
    }

    const specOptions = {
      preservePlainBreaks: fromDiagramKit,
      explicitBlocks: fromDiagramKit && style.diagramKitBlocks === "1",
    };

    if (style.diagramKitIcon && !style.diagramKitShape) {
      const specs = htmlToSpecs(cell.value, { color: fontColor, fontSize, fontWeight }, specOptions);
      const size = positive(style.diagramKitIconSize) ?? Math.min(width, height);
      elements.push({
        tag: "Icon",
        ...common,
        icon: style.diagramKitIcon,
        size: size > 0 ? size : 48,
        x,
        y,
        ...(stroke ? { color: stroke } : {}),
        ...(specs.length ? { texts: specs } : {}),
      });
      continue;
    }

    const image = style.image ? iconFromImage(style.image) : null;
    const specs = htmlToSpecs(cell.value, { color: fontColor, fontSize, fontWeight }, specOptions);
    const iconAbove =
      cell.base === "image" ||
      (cell.base === "label" &&
        style.imageAlign === "center" &&
        style.imageVerticalAlign === "top");
    if (image && iconAbove) {
      const size = cell.base === "image" ? Math.min(width, height) : Number(style.imageWidth ?? 48);
      elements.push({
        tag: "Icon",
        ...common,
        icon: image.icon,
        size,
        x: x + (width - size) / 2,
        y: cell.base === "image" ? y + (height - size) / 2 : y,
        ...(image.color ? { color: image.color } : {}),
        ...(specs.length ? { texts: specs } : {}),
      });
      continue;
    }

    const unstyled = !fromEraser && style.strokeColor === undefined;
    const outline = stroke ?? (unstyled ? DEFAULT_STROKE : undefined);
    const background =
      fill ?? (!fromEraser && style.fillColor === undefined ? DEFAULT_FILL : undefined);
    const outlinePattern = outlinePatternOf(style.diagramKitOutline);
    const shape: ShapeElement = {
      tag: "Shape",
      ...common,
      shape: fromEraser && cell.base === "ellipse" ? "pill" : shapeOf(cell.base, style),
      x,
      y,
      width,
      height,
      ...(outline ? { color: outline } : { borderStyle: "none" as const }),
      bgColor: background ?? "transparent",
      ...(outlinePattern ? { outlinePattern } : {}),
      ...(outline && !outlinePattern && dashStyle(style) ? { borderStyle: dashStyle(style) } : {}),
      ...(outline && borderWidth ? { borderWidth } : {}),
      ...(style.diagramKitIcon
        ? { icon: style.diagramKitIcon }
        : image
          ? { icon: image.icon, ...(image.color ? { iconColor: image.color } : {}) }
          : {}),
      ...(specs.length
        ? {
            texts: specs.map((spec) =>
              style.align === "left" ? { ...spec, hAlign: "left" as const } : spec,
            ),
          }
        : {}),
      ...(style.verticalLabelPosition === "bottom"
        ? { textPosition: "below" as const }
        : style.verticalAlign === "top"
          ? { vAlign: "top" as const }
          : {}),
    };
    elements.push(shape);
  }

  const boxOf = (
    cellId: string | undefined,
  ): { x: number; y: number; width: number; height: number } | undefined => {
    const cell = cellId ? byId.get(cellId) : undefined;
    if (!cell) return undefined;
    const { x, y } = absolute(cell);
    return { x, y, width: cell.geometry.width, height: cell.geometry.height };
  };

  const numberedId = (prefix: string, index: number): string => {
    let id = `${prefix}-${index}`;
    for (let n = 2; usedIds.has(id); n++) id = `${prefix}-${index}-${n}`;
    usedIds.add(id);
    return id;
  };
  let edgeIndex = 0;
  for (const cell of cells) {
    if (!cell.edge) continue;
    edgeIndex++;
    const style = cell.style;
    const color = colorOf(style.strokeColor);
    const lineWidth = positive(style.strokeWidth);
    const edgeRole = roleOf(style.diagramKitRole);
    const labels = [htmlToText(cell.value), ...(edgeLabels.get(cell.id) ?? [])].filter(Boolean);
    const offset =
      cell.parent && byId.get(cell.parent)?.vertex
        ? absolute(byId.get(cell.parent)!)
        : { x: 0, y: 0 };
    const waypoints = cell.geometry.points.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
    const from = cell.source ? ids.get(cell.source) : undefined;
    const to = cell.target ? ids.get(cell.target) : undefined;

    if (!from || !to) {
      const start = cell.geometry.sourcePoint;
      const end = cell.geometry.targetPoint;
      if (!start || !end) continue;
      const startArrowhead = arrowhead(style.startArrow, "none", style.diagramKitStartArrow);
      const endArrowhead = arrowhead(style.endArrow, "triangle", style.diagramKitEndArrow);
      elements.push({
        tag: "Divider",
        id: ids.get(cell.id) ?? numberedId("line", edgeIndex),
        start: [start.x + offset.x, start.y + offset.y],
        end: [end.x + offset.x, end.y + offset.y],
        ...(color ? { color } : {}),
        ...(lineWidth ? { lineWidth } : {}),
        ...(dashStyle(style) ? { lineStyle: dashStyle(style) } : {}),
        ...(startArrowhead !== "none" ? { startArrowhead } : {}),
        ...(endArrowhead !== "none" ? { endArrowhead } : {}),
        ...(labels.length ? { label: labels.join("\n") } : {}),
      });
      continue;
    }

    const sourceBox = boxOf(cell.source)!;
    const targetBox = boxOf(cell.target)!;
    const exitSide =
      style.exitX !== undefined && style.exitY !== undefined
        ? sideFromFraction(Number(style.exitX), Number(style.exitY))
        : undefined;
    const entrySide =
      style.entryX !== undefined && style.entryY !== undefined
        ? sideFromFraction(Number(style.entryX), Number(style.entryY))
        : undefined;
    const anchor = (
      box: { x: number; y: number; width: number; height: number },
      fx: string | undefined,
      fy: string | undefined,
      dx: string | undefined,
      dy: string | undefined,
    ): Point | undefined =>
      fx !== undefined && fy !== undefined
        ? {
            x: box.x + Number(fx) * box.width + Number(dx ?? 0),
            y: box.y + Number(fy) * box.height + Number(dy ?? 0),
          }
        : undefined;
    const towards = (
      box: { x: number; y: number; width: number; height: number },
      p: Point,
    ): Point => {
      if (p.x >= box.x && p.x <= box.x + box.width)
        return { x: p.x, y: p.y < box.y ? box.y : box.y + box.height };
      if (p.y >= box.y && p.y <= box.y + box.height)
        return { x: p.x < box.x ? box.x : box.x + box.width, y: p.y };
      const cx = box.x + box.width / 2;
      const cy = box.y + box.height / 2;
      return Math.abs(p.x - cx) / box.width >= Math.abs(p.y - cy) / box.height
        ? { x: p.x < cx ? box.x : box.x + box.width, y: cy }
        : { x: cx, y: p.y < cy ? box.y : box.y + box.height };
    };
    let start = anchor(sourceBox, style.exitX, style.exitY, style.exitDx, style.exitDy);
    let end = anchor(targetBox, style.entryX, style.entryY, style.entryDx, style.entryDy);
    if (!start && waypoints.length) start = towards(sourceBox, waypoints[0]!);
    if (!end && waypoints.length) end = towards(targetBox, waypoints[waypoints.length - 1]!);
    if (!start && !end) {
      const overlapX = [
        Math.max(sourceBox.x, targetBox.x),
        Math.min(sourceBox.x + sourceBox.width, targetBox.x + targetBox.width),
      ];
      const overlapY = [
        Math.max(sourceBox.y, targetBox.y),
        Math.min(sourceBox.y + sourceBox.height, targetBox.y + targetBox.height),
      ];
      if (overlapX[1]! - overlapX[0]! > 4) {
        const mx = (overlapX[0]! + overlapX[1]!) / 2;
        const below = targetBox.y > sourceBox.y;
        start = { x: mx, y: below ? sourceBox.y + sourceBox.height : sourceBox.y };
        end = { x: mx, y: below ? targetBox.y : targetBox.y + targetBox.height };
      } else if (overlapY[1]! - overlapY[0]! > 4) {
        const my = (overlapY[0]! + overlapY[1]!) / 2;
        const right = targetBox.x > sourceBox.x;
        start = { x: right ? sourceBox.x + sourceBox.width : sourceBox.x, y: my };
        end = { x: right ? targetBox.x : targetBox.x + targetBox.width, y: my };
      }
    }
    if (start && !end) end = towards(targetBox, waypoints[waypoints.length - 1] ?? start);
    if (end && !start) start = towards(sourceBox, waypoints[0] ?? end);
    const exit: Side | undefined = exitSide ?? (start ? sideOfPoint(sourceBox, start) : undefined);
    const entry: Side | undefined = entrySide ?? (end ? sideOfPoint(targetBox, end) : undefined);
    const points =
      start && end ? orthogonalize([start, ...waypoints, end], exit, entry) : undefined;

    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: ids.get(cell.id) ?? numberedId("edge", edgeIndex),
      ...(edgeRole ? { role: edgeRole } : {}),
      from,
      to,
      ...(points ? { points: points.map((p): [number, number] => [round(p.x), round(p.y)]) } : {}),
      ...(color ? { color } : {}),
      ...(lineWidth ? { lineWidth } : {}),
      ...(dashStyle(style) ? { lineStyle: dashStyle(style) } : {}),
      startArrowhead: arrowhead(style.startArrow, "none", style.diagramKitStartArrow),
      endArrowhead: arrowhead(style.endArrow, "triangle", style.diagramKitEndArrow),
      ...(labels.length ? { label: labels.join("\n") } : {}),
      ...(!points && exitSide ? { fromPort: exitSide } : {}),
      ...(!points && entrySide ? { toPort: entrySide } : {}),
    };
    elements.push(relationship);
  }

  const pageTitle = pageName(pageIndex);
  return parseDiagram({
    ...(options.title
      ? { title: options.title }
      : pageTitle !== `Page-${pageIndex + 1}`
        ? { title: pageTitle }
        : {}),
    layout: { mode: "fixed" },
    routing: { mode: "preserve" },
    theme: {
      fontScale:
        options.fontScale ??
        (fromEraser ? ERASER_FONT_SCALE : (exportedFontScale ?? (fromDiagramKit ? 1 : 0.9))),
    },
    source: {
      tool: fromEraser ? "eraser (draw.io export)" : "drawio",
      ...(notes.length ? { notes } : {}),
    },
    elements,
  });
}

const ARROWHEADS: Record<string, string> = {
  none: "none",
  open: "open",
  openThin: "open",
  ERone: "one",
  ERmandOne: "one",
  ERzeroToOne: "one",
  ERmany: "many",
  ERoneToMany: "many",
  ERzeroToMany: "many",
  oval: "dot",
};

const KIT_ARROW = /^[A-Za-z0-9:.-]{1,32}$/;

/**
 * Maps draw.io heads onto diagram-kit's. A `diagramKit*Arrow` token written by
 * the exporter wins, when it is a short plain token, so `text:N` survives.
 * Any other head imports as a filled triangle.
 */
function arrowhead(value: string | undefined, fallback: "none" | "triangle", kit?: string): string {
  if (kit && KIT_ARROW.test(kit)) return kit;
  if (!value) return fallback;
  return ARROWHEADS[value] ?? "triangle";
}

function positive(value: string | undefined): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : undefined;
}

function sideOfPoint(box: { x: number; y: number; width: number; height: number }, p: Point): Side {
  return sideFromFraction((p.x - box.x) / (box.width || 1), (p.y - box.y) / (box.height || 1));
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
