import { createRequire } from "node:module";

import { type Brand, brandColor, brandTextColor, loadBrand } from "../brand.js";
import { FONT_FAMILY, measureText } from "../fonts.js";
import { escapeXml } from "../render/svg.js";
import { type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import {
  type DiagramEngine,
  type EngineLanguage,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
  EngineUnavailableError,
} from "./types.js";

export const DBML_RENDERER_PACKAGE = "@softwaretechnik/dbml-renderer";
/** Pinned exactly: the DOT edits below match this version's output template. */
export const DBML_RENDERER_VERSION = "1.0.31";

export const DBML_LANGUAGE: EngineLanguage = { id: "dbml", name: "DBML", extensions: [".dbml"] };

/** Larger schemas take Graphviz too long to lay out and are unreadable on one page anyway. */
export const MAX_DBML_BYTES = 512 * 1024;
export const MAX_DBML_TABLES = 200;

const INSTALL_HINT = `run \`npm ci\` in diagram-kit, or \`npm install --save-optional --save-exact ${DBML_RENDERER_PACKAGE}@${DBML_RENDERER_VERSION}\``;

/** A schema the dbml engine cannot draw: invalid DBML, a name it cannot escape, or too large. */
export class DbmlEngineError extends EngineInputError {
  constructor(message: string, options?: { cause?: unknown }) {
    super("dbml", message);
    this.name = "DbmlEngineError";
    if (options?.cause !== undefined) this.cause = options.cause;
  }
}

type Settings = Record<string, string | null | undefined>;

export interface DbmlColumn {
  name: string;
  data: string;
  settings?: Settings;
}

interface DbmlTable {
  actual: { name: string; schema: string | null; settings?: Settings };
  columns: DbmlColumn[];
  options: { note?: string };
}

interface DbmlGroup {
  actual: { name: string | null; settings?: Settings };
  tables: DbmlTable[];
}

interface DbmlEnum {
  actual: { name: string; schema: string | null };
  values: string[];
}

interface NormalizedDbml {
  project?: { name?: string | null; options?: { note?: string } };
  ungroupedTables: DbmlTable[];
  groups: DbmlGroup[];
  refs: unknown[];
  enums: DbmlEnum[];
}

interface Renderer {
  parse(text: string): unknown;
  check(parsed: unknown): NormalizedDbml;
  render(model: NormalizedDbml, format: "dot"): string;
  layout(dot: string, options: { engine: "dot"; format: "svg" }): string;
}

let loaded: Renderer | undefined;

function loadRenderer(): Renderer {
  if (loaded) return loaded;
  const require = createRequire(import.meta.url);
  let main: string;
  try {
    main = require.resolve(DBML_RENDERER_PACKAGE);
  } catch {
    throw new EngineUnavailableError("dbml", `the optional "${DBML_RENDERER_PACKAGE}" package is not installed; ${INSTALL_HINT}`);
  }
  const fromPackage = createRequire(main);
  const { version } = fromPackage("../package.json") as { version: string };
  if (version !== DBML_RENDERER_VERSION)
    throw new EngineUnavailableError(
      "dbml",
      `diagram-kit is pinned to ${DBML_RENDERER_PACKAGE} ${DBML_RENDERER_VERSION} but ${version} is installed; ${INSTALL_HINT}`,
    );
  loaded = {
    parse: (fromPackage("./parser.js") as Pick<Renderer, "parse">).parse,
    check: (fromPackage("./checker.js") as Pick<Renderer, "check">).check,
    render: (fromPackage("./renderer.js") as Pick<Renderer, "render">).render,
    layout: fromPackage("@aduh95/viz.js/sync") as Renderer["layout"],
  };
  return loaded;
}

/** Colors in diagram-kit's house style; a brand maps each through its `colorMap`. */
const HOUSE = {
  header: "#1F3A5F",
  enumHeader: "#4B2A6B",
  row: "#F7FAFD",
  noteRow: "#F5F5F5",
  piiRow: "#FFF2CC",
  pii: "#B85450",
  border: "#333333",
  line: "#545B64",
  text: "#1A1A1A",
  muted: "#555555",
  group: "#EEEEEE",
} as const;

type Palette = { -readonly [K in keyof typeof HOUSE]: string };

function palette(brand: Brand | undefined): Palette {
  if (!brand) return { ...HOUSE };
  const fill = (hex: string) => brandColor(hex, brand);
  const text = (hex: string) => brandTextColor(hex, brand);
  return {
    header: fill(HOUSE.header),
    enumHeader: fill(HOUSE.enumHeader),
    row: fill(HOUSE.row),
    noteRow: fill(HOUSE.noteRow),
    piiRow: fill(HOUSE.piiRow),
    pii: text(HOUSE.pii),
    border: fill(HOUSE.border),
    line: fill(HOUSE.line),
    text: text(HOUSE.text),
    muted: text(HOUSE.muted),
    group: fill(HOUSE.group),
  };
}

/**
 * Graphviz measures text with Helvetica's widths, and Inter is wider. Text is
 * laid out this much larger and drawn at its nominal size, so it fits its cell.
 */
const INTER_WIDTH_FACTOR = 1.1;

function pt(size: number): string {
  return (size * INTER_WIDTH_FACTOR).toFixed(1);
}

/** Space that Graphviz keeps between two runs of an HTML-like label. */
const GAP = "&#160;";

/** The renderer's own palette, as it appears in its DOT template. */
const TEMPLATE = {
  darkBlue: "#29235c",
  lightBlue: "#1d71b8",
  grey: "#e7e2dd",
} as const;

export interface PiiColumn {
  table: string;
  column: string;
  /** What kind of personal data, from `[pii: '...']` or `note: 'PII: ...'`; empty when not given. */
  category: string;
}

export interface DbmlSummary {
  title: string;
  tables: number;
  refs: number;
  enums: number;
  pii: PiiColumn[];
}

/**
 * A column holds personal data when it carries a `pii` setting (`[pii]` or
 * `[pii: 'contact']`) or its note starts with `PII` (`note: 'PII: contact'`).
 */
export function piiCategory(column: DbmlColumn): string | undefined {
  const settings = column.settings ?? {};
  const key = Object.keys(settings).find((name) => name.toLowerCase() === "pii");
  if (key !== undefined) return (settings[key] ?? "").trim();
  const note = settings.note?.match(/^\s*PII\b[\s:,;-]*(.*)$/is);
  return note ? note[1]!.trim() : undefined;
}

function tableName(table: { name: string; schema: string | null }): string {
  return table.schema ? `${table.schema}.${table.name}` : table.name;
}

/** Text for a Graphviz HTML-like label. */
function htmlText(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function wrap(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split(/\r?\n/)) {
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      if (line && line.length + 1 + word.length > width) {
        lines.push(line);
        line = word;
      } else line = line ? `${line} ${word}` : word;
    }
    if (line) lines.push(line);
  }
  return lines;
}

/**
 * The renderer writes names into Graphviz labels and ids without escaping, so a
 * name that would break the DOT it writes is refused with the name in the message.
 */
function assertSafeNames(model: NormalizedDbml): void {
  const bad = (kind: string, name: string) => {
    throw new DbmlEngineError(`${kind} name ${JSON.stringify(name)} has a character the dbml engine cannot draw (< > & " or \\)`);
  };
  const unsafe = /[<>&"\\]/;
  for (const table of allTables(model)) {
    if (unsafe.test(tableName(table.actual))) bad("table", tableName(table.actual));
    for (const column of table.columns) if (unsafe.test(column.name)) bad("column", column.name);
  }
  for (const group of model.groups) {
    const name = group.actual.name ?? "";
    if (name && !/^\w+$/.test(name))
      throw new DbmlEngineError(`TableGroup name ${JSON.stringify(name)} must be letters, digits, and underscores for the dbml engine`);
  }
  for (const item of model.enums) {
    if (unsafe.test(tableName(item.actual))) bad("enum", tableName(item.actual));
    for (const value of item.values) if (unsafe.test(value)) bad("enum value", value);
  }
}

function allTables(model: NormalizedDbml): DbmlTable[] {
  return [...model.groups.flatMap((group) => group.tables), ...model.ungroupedTables];
}

/** Brand and house colors on the parsed model, and nothing that points off the page. */
function prepareModel(model: NormalizedDbml, colors: Palette, brand: Brand | undefined, notes: string[]): void {
  let links = 0;
  for (const table of allTables(model)) {
    const settings = (table.actual.settings ??= {});
    if (settings.url !== undefined) {
      delete settings.url;
      links += 1;
    }
    settings.headercolor = settings.headercolor
      ? brand
        ? brandColor(settings.headercolor, brand)
        : settings.headercolor
      : colors.header;
    for (const column of table.columns) column.data = htmlText(column.data);
  }
  for (const group of model.groups) {
    const settings = (group.actual.settings ??= {});
    settings.color = settings.color ? (brand ? brandColor(settings.color, brand) : settings.color) : colors.group;
  }
  if (links > 0) notes.push(`dropped ${links} table url link${links === 1 ? "" : "s"}; rendered diagrams make no network references`);
}

function replaceAll(dot: string, from: string, to: string, required: boolean): string {
  if (required && !dot.includes(from))
    throw new Error(`${DBML_RENDERER_PACKAGE} wrote DOT this engine does not recognize (no ${from}); is it ${DBML_RENDERER_VERSION}?`);
  return dot.split(from).join(to);
}

function badge(category: string, colors: Palette): string {
  const detail = category ? `${GAP}<FONT POINT-SIZE="${pt(10)}" COLOR="${colors.pii}">${htmlText(category)}</FONT>` : "";
  return `${GAP}${GAP}<FONT COLOR="${colors.pii}"><B>PII</B></FONT>${detail}`;
}

/** Tags each PII column and appends the table note as a footer row. */
function annotateTables(dot: string, model: NormalizedDbml, colors: Palette): string {
  for (const table of allTables(model)) {
    const name = tableName(table.actual);
    const start = dot.indexOf(`"${name}" [id="${name}";`);
    const end = dot.indexOf("</TABLE>>];", start);
    if (start < 0 || end < 0) throw new Error(`could not find table ${name} in the renderer's DOT`);
    let node = dot.slice(start, end);
    table.columns.forEach((column, index) => {
      const category = piiCategory(column);
      if (category === undefined) return;
      const row = `PORT="f${index + 1}" BGCOLOR="${TEMPLATE.grey}"`;
      const at = node.indexOf(row);
      const typeEnd = node.indexOf("</FONT></TD>", at);
      if (at < 0 || typeEnd < 0) throw new Error(`could not find column ${name}.${column.name} in the renderer's DOT`);
      node =
        node.slice(0, at) +
        `PORT="f${index + 1}" BGCOLOR="${colors.piiRow}"` +
        node.slice(at + row.length, typeEnd) +
        badge(category, colors) +
        node.slice(typeEnd);
    });
    const note = (table.options.note ?? table.actual.settings?.note ?? "").trim();
    if (note) {
      const lines = wrap(note, 46).map((line) => `${htmlText(line)}<BR ALIGN="LEFT"/>`);
      node += `<TR><TD ALIGN="LEFT" BGCOLOR="${colors.noteRow}"><FONT POINT-SIZE="${pt(11)}" COLOR="${colors.muted}">${lines.join("")}</FONT></TD></TR>\n    `;
    }
    dot = dot.slice(0, start) + node + dot.slice(end);
  }
  return dot;
}

function graphLabel(summary: DbmlSummary, colors: Palette): string {
  const pii = summary.pii.length
    ? `<FONT COLOR="${colors.pii}"><B>PII</B></FONT>${GAP}marks a column holding personal data ` +
      `(${summary.pii.length} column${summary.pii.length === 1 ? "" : "s"} in ` +
      `${new Set(summary.pii.map((item) => item.table)).size} of ${summary.tables} tables)`
    : "No column is tagged PII";
  const keys = `<B>Bold</B>${GAP}column: primary key.${GAP}${GAP}<B>(!)</B>${GAP}not null.${GAP}${GAP}* and 1: cardinality.`;
  return (
    `label=<<TABLE BORDER="0" CELLPADDING="2" CELLSPACING="0">` +
    `<TR><TD ALIGN="LEFT"><FONT POINT-SIZE="${pt(18)}"><B>${htmlText(summary.title)}</B></FONT></TD></TR>` +
    `<TR><TD ALIGN="LEFT"><FONT POINT-SIZE="${pt(11)}" COLOR="${colors.muted}">${pii}.${GAP}${GAP}${keys}</FONT></TD></TR>` +
    `</TABLE>>; labelloc="t"; labeljust="l";`
  );
}

function styleDot(dot: string, summary: DbmlSummary, colors: Palette): string {
  const header = "digraph dbml {";
  dot = replaceAll(dot, header, `${header}\n      pad=0.25; nodesep=0.5; ranksep=0.9; ${graphLabel(summary, colors)}`, true);
  dot = replaceAll(dot, "node [penwidth=0, margin=0,", "node [shape=plain, penwidth=0, margin=0,", true);
  dot = replaceAll(dot, "fontsize=32", `fontsize=${pt(13)}`, true);
  dot = replaceAll(dot, "penwidth=3", "penwidth=1.4", false);
  dot = replaceAll(dot, 'BORDER="2"', 'BORDER="1"', true);
  dot = replaceAll(dot, 'CELLPADDING="10"', 'CELLPADDING="6"', true);
  // Padding spaces around header and enum names: the PDF writer trims them, so Graphviz centers instead.
  dot = dot.replace(/(<B>) {7}| {7}(<\/B>)/g, "$1$2").replace(/(<I>) {4}| {4}(<\/I>)/g, "$1$2");
  dot = replaceAll(dot, "</I> <B>(!)</B>", `</I>${GAP}<B>(!)</B>`, false);
  dot = replaceAll(dot, '<TD ALIGN="RIGHT"><FONT>', `<TD ALIGN="RIGHT"><FONT COLOR="${colors.muted}">`, false);
  dot = replaceAll(dot, `BGCOLOR="${TEMPLATE.darkBlue}"`, `BGCOLOR="${colors.enumHeader}"`, false);
  dot = replaceAll(dot, `COLOR="${TEMPLATE.darkBlue}" CELLBORDER`, `COLOR="${colors.border}" CELLBORDER`, true);
  dot = replaceAll(dot, `fontcolor="${TEMPLATE.darkBlue}"`, `fontcolor="${colors.text}"`, true);
  dot = replaceAll(dot, `color="${TEMPLATE.darkBlue}"`, `color="${colors.line}"`, true);
  dot = replaceAll(dot, `FONT COLOR="${TEMPLATE.lightBlue}"`, `FONT COLOR="${colors.muted}"`, false);
  dot = replaceAll(dot, `BGCOLOR="${TEMPLATE.grey}"`, `BGCOLOR="${colors.row}"`, false);
  return dot;
}

/**
 * Makes Graphviz's SVG self-contained: no doctype, comments, tooltips, or links;
 * every size in pixels; text in the bundled Inter (no italic face is bundled).
 */
function tidySvg(svg: string, title: string, description: string): string {
  let out = svg
    .replace(/<\?xml[^>]*\?>\s*/g, "")
    .replace(/<!DOCTYPE[^>]*>\s*/g, "")
    .replace(/<!--[\s\S]*?-->\s*/g, "")
    .replace(/<title>[\s\S]*?<\/title>\s*/g, "")
    .replace(/<a\b[^>]*>|<\/a>/g, "")
    .replace(/\s(?:xlink:)?(?:href|title)="[^"]*"/g, "")
    .replace(/="transparent"/g, '="none"')
    .replace(/\sfont-style="italic"/g, "")
    .replace(/font-weight="bold"/g, 'font-weight="700"')
    .replace(/font-family="[^"]*"/g, `font-family="${FONT_FAMILY}"`)
    .replace(/font-size="([\d.]+)"/g, (_, size: string) => `font-size="${(Number(size) / INTER_WIDTH_FACTOR).toFixed(2)}"`);
  out = out.replace(/<text\b([^>]*)>([^<]*)<\/text>/g, (_, attrs: string, text: string) => {
    const lead = text.match(/^(?:[ \u00a0]|&#160;)+/)?.[0] ?? "";
    const body = text.slice(lead.length).replace(/(?:[ \u00a0]|&#160;)+$/, "");
    const x = attrs.match(/\sx="(-?[\d.]+)"/);
    const size = Number(attrs.match(/font-size="([\d.]+)"/)?.[1] ?? 14);
    if (!lead || !x || !/text-anchor="start"/.test(attrs)) return `<text${attrs}>${body}</text>`;
    const shift = (lead.match(/[ \u00a0]|&#160;/g)?.length ?? 0) * measureText(" ", size);
    return `<text${attrs.replace(x[0], ` x="${(Number(x[1]) + shift).toFixed(2)}"`)}>${body}</text>`;
  });
  const open = out.match(/<svg\b[^>]*>/);
  const box = open?.[0].match(/viewBox="([\d.\s-]+)"/)?.[1]?.trim().split(/\s+/).map(Number);
  if (!open || !box || box.length !== 4) throw new Error("Graphviz wrote an SVG without a viewBox");
  const [, , width, height] = box as [number, number, number, number];
  const root =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}" ` +
    `viewBox="${box.join(" ")}" role="img" aria-labelledby="dbml-title" aria-describedby="dbml-desc" font-family="${FONT_FAMILY}">` +
    `<title id="dbml-title">${escapeXml(title)}</title><desc id="dbml-desc">${escapeXml(description)}</desc>`;
  out = out.replace(open[0], root).trim();
  // Only markup is checked: notes and titles are text, and a URL in a note is not a reference.
  const markup = out.replace(/>[^<]*</g, "><");
  if (/<(?:image|foreignObject|script|style)\b|url\(|https?:\/\/(?!www\.w3\.org\/2000\/svg")/i.test(markup))
    throw new Error("Graphviz wrote an SVG with an external or active reference; refusing to emit it");
  return `${out}\n`;
}

function describe(summary: DbmlSummary): string {
  const counts = `${summary.tables} table${summary.tables === 1 ? "" : "s"}, ${summary.refs} reference${summary.refs === 1 ? "" : "s"}`;
  const pii = summary.pii.length
    ? `PII columns: ${summary.pii.map((item) => `${item.table}.${item.column}${item.category ? ` (${item.category})` : ""}`).join(", ")}.`
    : "No column is tagged PII.";
  return `Entity-relationship diagram of ${counts}. ${pii}`;
}

export interface DbmlDrawOptions {
  /** Brand id from brands/, a loaded brand, or `none` for the house look. */
  brand?: string | Brand;
  /** Heading drawn above the diagram; defaults to the DBML `Project` note or name, then `Data model`. */
  title?: string;
}

export interface DbmlDrawing {
  /** Graphviz's SVG with a transparent page, before the shared normalize step. */
  svg: string;
  summary: DbmlSummary;
  description: string;
  /** What the engine changed or dropped, for the CLI to print. */
  notes: string[];
}

/** A short Project note reads better as a heading than the Project's identifier. */
function projectTitle(model: NormalizedDbml): string | undefined {
  const note = model.project?.options?.note?.trim().split(/\r?\n/)[0]?.trim();
  if (note && note.length <= 80) return note;
  return model.project?.name?.trim() || undefined;
}

function resolveBrand(brand: DbmlDrawOptions["brand"]): Brand | undefined {
  if (!brand || brand === "none") return undefined;
  return typeof brand === "string" ? loadBrand(brand) : brand;
}

/** The source line a parse error points at (`line 4:7`), with a caret under the column. */
function snippet(source: string, message: string): string {
  const at = /\bline (\d+):(\d+)/.exec(message);
  if (!at) return "";
  const line = source.split(/\r?\n/)[Number(at[1]) - 1];
  if (!line?.trim()) return "";
  return `\n  ${line}\n  ${" ".repeat(Math.max(0, Number(at[2]) - 1))}^`;
}

/** Parses DBML and draws it as an ERD with Graphviz compiled to WebAssembly, entirely offline. */
export function drawDbml(source: string, options: DbmlDrawOptions = {}): DbmlDrawing {
  const bytes = Buffer.byteLength(source, "utf8");
  if (bytes > MAX_DBML_BYTES)
    throw new DbmlEngineError(`the DBML is ${bytes} bytes; the dbml engine draws at most ${MAX_DBML_BYTES}`);
  const renderer = loadRenderer();
  const brand = resolveBrand(options.brand);
  const colors = palette(brand);
  const notes: string[] = [];
  let model: NormalizedDbml;
  try {
    model = renderer.check(renderer.parse(source.replace(/^\uFEFF/, "")));
  } catch (error) {
    throw new DbmlEngineError(`invalid DBML: ${(error as Error).message}${snippet(source, (error as Error).message)}`, {
      cause: error,
    });
  }
  assertSafeNames(model);
  const tables = allTables(model);
  if (tables.length === 0) throw new DbmlEngineError("the DBML defines no tables");
  if (tables.length > MAX_DBML_TABLES)
    throw new DbmlEngineError(
      `the DBML defines ${tables.length} tables; the dbml engine draws at most ${MAX_DBML_TABLES} on one page, so split it by TableGroup`,
    );
  const summary: DbmlSummary = {
    title: options.title?.trim() || projectTitle(model) || "Data model",
    tables: tables.length,
    refs: model.refs.length,
    enums: model.enums.length,
    pii: tables.flatMap((table) =>
      table.columns.flatMap((column) => {
        const category = piiCategory(column);
        return category === undefined ? [] : [{ table: tableName(table.actual), column: column.name, category }];
      }),
    ),
  };
  prepareModel(model, colors, brand, notes);
  const dot = styleDot(annotateTables(renderer.render(model, "dot"), model, colors), summary, colors);
  let raw: string;
  try {
    raw = renderer.layout(dot, { engine: "dot", format: "svg" });
  } catch (error) {
    throw new DbmlEngineError(`Graphviz could not lay out the schema: ${(error as Error).message}`, { cause: error });
  }
  const description = describe(summary);
  return { svg: tidySvg(raw, summary.title, description), summary, description, notes };
}

export const dbmlEngine: DiagramEngine = defineSvgEngine({
  id: "dbml",
  name: "DBML",
  summary:
    `Entity-relationship diagrams from DBML (dbdiagram.io's schema language) with ${DBML_RENDERER_PACKAGE} ${DBML_RENDERER_VERSION} (ISC) and Graphviz in WebAssembly. ` +
    "Good for database schemas and data inventories: columns tagged [pii] or noted 'PII: ...' are highlighted, and table notes (owner, retention) are shown.",
  inputs: ["text"],
  languages: [DBML_LANGUAGE],

  async status(): Promise<EngineStatus> {
    try {
      loadRenderer();
      return { available: true, version: DBML_RENDERER_VERSION };
    } catch (error) {
      return {
        available: false,
        reason:
          error instanceof EngineUnavailableError
            ? error.message.replace(/^the dbml engine is not available: /, "")
            : String(error),
      };
    }
  },

  async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
    if (source.kind !== "text" || source.language !== DBML_LANGUAGE.id)
      throw new EngineInputError("dbml", "the dbml engine draws DBML text only");
    const drawing = drawDbml(source.text, { brand: context.brand ?? "none" });
    return { svg: drawing.svg, title: drawing.summary.title, description: drawing.description, notes: drawing.notes };
  },
});
