import type { Layout } from "./layout.js";
import { slug } from "./eraserDsl.js";
import type {
  Diagram,
  DiagramElement,
  DividerElement,
  GroupElement,
  IconElement,
  RelationshipElement,
  ShapeElement,
  TextboxElement,
} from "./schema.js";
import { SHAPES, parseDiagram } from "./schema.js";

/**
 * Writes a diagram-kit document as uncompressed draw.io XML. diagrams.net can
 * open the file, and `importDrawio` reads it back. Text is escaped and style
 * values are restricted to tokens, so a label cannot break out of the markup.
 * Coordinates are absolute in diagram-kit and relative to the parent cell in
 * draw.io; the importer adds the parent offset back.
 */

/** Refuse diagrams that would expand into an unreasonable file. Matches the import cap's spirit. */
export const MAX_DRAWIO_ELEMENTS = 5_000;
const MAX_TEXT = 20_000;
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

const DRAWIO_SHAPES: Record<(typeof SHAPES)[number], string> = {
  rectangle: "rounded=0",
  rounded: "rounded=1",
  pill: "ellipse",
  oval: "ellipse",
  ellipse: "ellipse",
  diamond: "rhombus",
  cylinder: "cylinder3",
  hexagon: "hexagon",
  parallelogram: "parallelogram",
  document: "document",
  note: "note",
  datastore: "partialRectangle",
  trapezoid: "trapezoid",
  triangle: "triangle",
  star: "star",
};

const PORTS: Record<string, { x: string; y: string }> = {
  left: { x: "0", y: "0.5" },
  right: { x: "1", y: "0.5" },
  top: { x: "0.5", y: "0" },
  bottom: { x: "0.5", y: "1" },
};

export interface DrawioExportOptions {
  title?: string;
}

/**
 * Copies layout positions onto a diagram so an auto layout can be exported,
 * and the outline color the renderer falls back to, since a draw.io cell with
 * no stroke color is drawn without an outline.
 */
export function placeForDrawio(diagram: Diagram, layout: Layout): Diagram {
  const outline = (element: GroupElement | ShapeElement): { color?: string } =>
    element.color || element.borderStyle === "none" ? {} : { color: layout.theme.groupColor };
  const elements = diagram.elements.map((element) => {
    if (element.tag === "Relationship") {
      const edge = layout.edges.find((item) => item.id === element.id);
      if (!edge) return element;
      return {
        ...element,
        points: edge.points.map((point): [number, number] => [round(point.x), round(point.y)]),
      };
    }
    if (element.tag === "Divider") return element;
    const node = layout.nodeById.get(element.id);
    if (!node) return element;
    const x = round(node.box.x);
    const y = round(node.box.y);
    if (element.tag === "Icon")
      return {
        ...element,
        x,
        y,
        size: element.size ?? Math.max(1, round(Math.min(node.box.width, node.box.height))),
      };
    if (element.tag === "Textbox")
      return { ...element, x, y, width: element.width ?? Math.max(1, round(node.box.width)) };
    return {
      ...element,
      ...outline(element),
      ...(element.tag === "Shape" ? { shape: element.shape ?? "rounded" } : {}),
      x,
      y,
      width: element.width ?? Math.max(1, round(node.box.width)),
      height: element.height ?? Math.max(1, round(node.box.height)),
    };
  });
  return { ...diagram, elements };
}

export function exportDrawio(input: Diagram, options: DrawioExportOptions = {}): string {
  if (containsNul(input) || (options.title ?? "").includes("\u0000"))
    throw new Error("diagram contains a NUL byte");
  const diagram = parseDiagram(input);
  if (diagram.elements.length > MAX_DRAWIO_ELEMENTS)
    throw new Error(
      `diagram has ${diagram.elements.length} elements; draw.io export stops at ${MAX_DRAWIO_ELEMENTS}`,
    );
  const byId = new Map(diagram.elements.map((element) => [element.id, element]));
  const cellIds = new Map<string, string>();
  const used = new Set<string>(["0", "1"]);
  for (const element of diagram.elements) cellIds.set(element.id, freshId(element.id, used));

  const cells: string[] = [`<mxCell id="0"/>`, `<mxCell id="1" parent="0"/>`];
  const nodes = diagram.elements.filter((element) => element.tag !== "Relationship" && element.tag !== "Divider");
  const lines = diagram.elements.filter(
    (element): element is DividerElement | RelationshipElement =>
      element.tag === "Divider" || element.tag === "Relationship",
  );
  for (const element of orderParentsFirst(nodes)) cells.push(nodeCell(element, cellIds, byId));
  for (const element of lines) cells.push(lineCell(element, cellIds, byId));

  const name = options.title ?? diagram.title ?? "Page-1";
  const fontScaleAttr =
    diagram.theme?.fontScale !== undefined
      ? ` diagramKitFontScale="${num(diagram.theme.fontScale)}"`
      : "";
  const xml =
    `<mxfile host="diagram-kit" type="diagram-kit"${fontScaleAttr}>\n` +
    `  <diagram id="page-1" name="${xmlAttr(name)}">\n` +
    `    <mxGraphModel dx="1200" dy="800" grid="0" gridSize="10" guides="1" tooltips="1" connect="1" arrows="1" fold="1" page="0" pageScale="1" math="0" shadow="0">\n` +
    `      <root>\n${cells.map((cell) => `        ${cell}`).join("\n")}\n      </root>\n` +
    `    </mxGraphModel>\n  </diagram>\n</mxfile>\n`;
  if (Buffer.byteLength(xml, "utf8") > MAX_OUTPUT_BYTES)
    throw new Error(`draw.io export is larger than ${MAX_OUTPUT_BYTES / (1024 * 1024)} MiB`);
  return xml;
}

function orderParentsFirst(nodes: DiagramElement[]): DiagramElement[] {
  const pending = new Set(nodes.map((element) => element.id));
  const out: DiagramElement[] = [];
  const visiting = new Set<string>();
  const visit = (element: DiagramElement): void => {
    if (!pending.has(element.id)) return;
    if (visiting.has(element.id)) throw new Error(`element ${element.id} is inside itself`);
    visiting.add(element.id);
    const parentId = element.containerId;
    const parent = parentId ? nodes.find((item) => item.id === parentId) : undefined;
    if (parent) visit(parent);
    pending.delete(element.id);
    out.push(element);
  };
  for (const element of nodes) visit(element);
  return out;
}

function nodeCell(
  element: DiagramElement,
  cellIds: Map<string, string>,
  byId: Map<string, DiagramElement>,
): string {
  if (element.tag === "Relationship" || element.tag === "Divider")
    throw new Error(`element ${element.id} is not a node`);
  const box = boxOf(element);
  const parent = parentOrigin(element, byId);
  const geometry = `x="${num(box.x - parent.x)}" y="${num(box.y - parent.y)}" width="${num(box.width)}" height="${num(box.height)}"`;
  const style = nodeStyle(element);
  const value = nodeLabel(element);
  return (
    `<mxCell id="${xmlAttr(cellIds.get(element.id)!)}" value="${xmlAttr(value)}" style="${xmlAttr(style)}" ` +
    `vertex="1" parent="${xmlAttr(cellIds.get(element.containerId ?? "") ?? "1")}">` +
    `<mxGeometry ${geometry} as="geometry"/></mxCell>`
  );
}

function lineCell(
  element: DividerElement | RelationshipElement,
  cellIds: Map<string, string>,
  byId: Map<string, DiagramElement>,
): string {
  const style = lineStyle(element);
  const value = element.label ?? "";
  if (element.tag === "Divider") {
    return (
      `<mxCell id="${xmlAttr(cellIds.get(element.id)!)}" value="${xmlAttr(value)}" style="${xmlAttr(style)}" ` +
      `edge="1" parent="1"><mxGeometry relative="1" as="geometry">` +
      `<mxPoint x="${num(element.start[0])}" y="${num(element.start[1])}" as="sourcePoint"/>` +
      `<mxPoint x="${num(element.end[0])}" y="${num(element.end[1])}" as="targetPoint"/>` +
      `</mxGeometry></mxCell>`
    );
  }
  const from = byId.get(element.from);
  const to = byId.get(element.to);
  if (!from || from.tag === "Relationship" || from.tag === "Divider")
    throw new Error(`relationship ${element.id} points at missing element ${element.from}`);
  if (!to || to.tag === "Relationship" || to.tag === "Divider")
    throw new Error(`relationship ${element.id} points at missing element ${element.to}`);
  // diagram-kit routes start and end on the shapes; draw.io wants those ends as
  // connection points and only the bends between them as waypoints.
  const route = (element.points ?? []).map(pointOf);
  const exit = route.length >= 2 ? attachment(boxOf(from), route[0]!) : undefined;
  const entry = route.length >= 2 ? attachment(boxOf(to), route[route.length - 1]!) : undefined;
  const points = route
    .slice(exit ? 1 : 0, entry ? -1 : undefined)
    .map((point) => `<mxPoint x="${num(point.x)}" y="${num(point.y)}"/>`)
    .join("");
  const array = points ? `<Array as="points">${points}</Array>` : "";
  const ends = [
    exit ? `exitX=${exit.x};exitY=${exit.y}` : "",
    entry ? `entryX=${entry.x};entryY=${entry.y}` : "",
  ];
  const edgeStyle = joinStyle([lineStyle(element, { exit: !!exit, entry: !!entry }), ...ends]);
  return (
    `<mxCell id="${xmlAttr(cellIds.get(element.id)!)}" value="${xmlAttr(value)}" style="${xmlAttr(edgeStyle)}" ` +
    `edge="1" parent="1" source="${xmlAttr(cellIds.get(element.from)!)}" target="${xmlAttr(cellIds.get(element.to)!)}">` +
    `<mxGeometry relative="1" as="geometry">${array}</mxGeometry></mxCell>`
  );
}

function nodeStyle(element: Exclude<DiagramElement, RelationshipElement | DividerElement>): string {
  if (element.tag === "Icon") return iconStyle(element);
  if (element.tag === "Textbox") return textStyle(element);
  if (element.tag === "Group") return groupStyle(element);
  return shapeStyle(element);
}

function iconStyle(element: IconElement): string {
  return joinStyle([
    "rounded=0",
    "whiteSpace=wrap",
    "html=1",
    `diagramKitIcon=${token(element.icon, "icon")}`,
    `diagramKitIconSize=${num(element.size ?? 48)}`,
    (element.texts?.length ?? 0) > 1 ? "diagramKitBlocks=1" : "",
    element.role ? `diagramKitRole=${token(element.role, "role")}` : "",
    element.color ? `strokeColor=${colorToken(element.color)}` : "strokeColor=none",
    "fillColor=none",
    textFont(element),
  ]);
}

function textStyle(element: TextboxElement): string {
  const align = element.hAlign === "center" ? "center" : element.hAlign === "right" ? "right" : "left";
  return joinStyle([
    "text",
    "html=1",
    "strokeColor=none",
    element.bgColor ? `fillColor=${colorToken(element.bgColor)}` : "fillColor=none",
    `align=${align}`,
    "verticalAlign=top",
    element.width ? "whiteSpace=wrap" : "whiteSpace=nowrap",
    element.role ? `diagramKitRole=${token(element.role, "role")}` : "",
    element.fontSize ? `fontSize=${num(element.fontSize)}` : "",
    element.fontWeight && element.fontWeight >= 600 ? "fontStyle=1" : "",
    element.color ? `fontColor=${colorToken(element.color)}` : "",
  ]);
}

function groupStyle(element: GroupElement): string {
  const lane = element.titleStyle === "lane";
  const title = titleSpec(element);
  return joinStyle([
    lane ? "swimlane" : "rounded=1",
    "whiteSpace=wrap",
    "html=1",
    "container=1",
    "collapsible=0",
    lane ? "horizontal=0" : "verticalAlign=top",
    lane ? "startSize=40" : "",
    element.titleStyle ? `diagramKitTitleStyle=${element.titleStyle}` : "",
    element.icon ? `diagramKitIcon=${token(element.icon, "icon")}` : "",
    element.role ? `diagramKitRole=${token(element.role, "role")}` : "",
    lane
      ? `fillColor=${colorToken(element.titleBgColor ?? element.bgColor ?? "#EEEEEE")}`
      : element.color
        ? `strokeColor=${colorToken(element.color)}`
        : "strokeColor=none",
    lane
      ? `swimlaneFillColor=${colorToken(element.bgColor ?? "#FFFFFF")}`
      : `fillColor=${colorToken(element.bgColor ?? "none")}`,
    !lane && element.titleBgColor ? `diagramKitTitleBg=${colorToken(element.titleBgColor)}` : "",
    ...strokeExtras(element),
    title?.fontSize ? `fontSize=${num(title.fontSize)}` : "",
    title?.fontWeight && title.fontWeight >= 600 ? "fontStyle=1" : "",
    title?.color ? `fontColor=${colorToken(title.color)}` : "",
  ]);
}

function shapeStyle(element: ShapeElement): string {
  const shape = element.shape ?? "rectangle";
  const native = DRAWIO_SHAPES[shape];
  return joinStyle([
    native.includes("=") ? native : `shape=${native}`,
    shape === "datastore" ? "left=0;right=0;top=1;bottom=1" : "",
    "whiteSpace=wrap",
    "html=1",
    `diagramKitShape=${shape}`,
    element.outlinePattern ? `diagramKitOutline=${token(element.outlinePattern, "outline")}` : "",
    element.icon ? `diagramKitIcon=${token(element.icon, "icon")}` : "",
    (element.texts?.length ?? 0) > 1 ? "diagramKitBlocks=1" : "",
    element.role ? `diagramKitRole=${token(element.role, "role")}` : "",
    element.color ? `strokeColor=${colorToken(element.color)}` : "strokeColor=none",
    `fillColor=${colorToken(element.bgColor ?? "none")}`,
    ...strokeExtras(element),
    outlineDash(element.outlinePattern),
    element.textPosition === "below" ? "verticalLabelPosition=bottom;verticalAlign=top" : "",
    element.vAlign === "top" ? "verticalAlign=top" : "",
    textFont(element),
  ]);
}

/** Where a route end sits on a cell, as draw.io's 0-1 fractions, or undefined when it is not on the cell. */
function attachment(
  box: { x: number; y: number; width: number; height: number },
  point: { x: number; y: number },
): { x: number; y: number } | undefined {
  const slack = 2;
  if (
    point.x < box.x - slack ||
    point.x > box.x + box.width + slack ||
    point.y < box.y - slack ||
    point.y > box.y + box.height + slack
  )
    return undefined;
  const fraction = (offset: number, size: number): number =>
    size > 0 ? Math.round(Math.min(1, Math.max(0, offset / size)) * 10_000) / 10_000 : 0.5;
  return { x: fraction(point.x - box.x, box.width), y: fraction(point.y - box.y, box.height) };
}

function lineStyle(
  element: DividerElement | RelationshipElement,
  routed: { exit: boolean; entry: boolean } = { exit: false, entry: false },
): string {
  const start = element.startArrowhead ?? "none";
  const end = element.endArrowhead ?? (element.tag === "Divider" ? "none" : "triangle");
  const parts = [
    "edgeStyle=orthogonalEdgeStyle",
    "html=1",
    "rounded=0",
    nativeArrow("start", start),
    nativeArrow("end", end),
    `diagramKitStartArrow=${arrowToken(start)}`,
    `diagramKitEndArrow=${arrowToken(end)}`,
    element.tag === "Relationship" && element.role ? `diagramKitRole=${token(element.role, "role")}` : "",
    element.color ? `strokeColor=${colorToken(element.color)}` : "",
    element.lineWidth ? `strokeWidth=${num(element.lineWidth)}` : "",
    dash(element.lineStyle),
  ];
  if (element.tag === "Relationship") {
    const exit = element.fromPort && !routed.exit ? PORTS[element.fromPort] : undefined;
    const entry = element.toPort && !routed.entry ? PORTS[element.toPort] : undefined;
    if (exit) parts.push(`exitX=${exit.x}`, `exitY=${exit.y}`);
    if (entry) parts.push(`entryX=${entry.x}`, `entryY=${entry.y}`);
  }
  return joinStyle(parts);
}

function nativeArrow(which: "start" | "end", value: string): string {
  const name = which === "start" ? "startArrow" : "endArrow";
  const fill = which === "start" ? "startFill" : "endFill";
  if (value === "none") return `${name}=none`;
  if (value === "open") return `${name}=open;${fill}=0`;
  if (value === "one") return `${name}=ERone;${fill}=0`;
  if (value === "many") return `${name}=ERmany;${fill}=0`;
  if (value.startsWith("text:")) return `${name}=none`;
  return `${name}=block;${fill}=1`;
}

function strokeExtras(element: { borderStyle?: string; borderWidth?: number }): string[] {
  return [
    element.borderWidth ? `strokeWidth=${num(element.borderWidth)}` : "",
    element.borderStyle === "dashed" ? "dashed=1;dashPattern=8 4" : "",
    element.borderStyle === "dotted" ? "dashed=1;dashPattern=1 3" : "",
  ];
}

/** Chip dashes, so a status outline survives a trip through draw.io. */
function outlineDash(pattern: ShapeElement["outlinePattern"]): string {
  switch (pattern) {
    case "dashed":
      return "dashed=1;dashPattern=8 3.5";
    case "dotted":
      return "dashed=1;dashPattern=1.2 2.2";
    case "solid":
    case "double":
    case undefined:
      return "";
    default: {
      const exhaustive: never = pattern;
      return exhaustive;
    }
  }
}

function textFont(element: IconElement | ShapeElement): string {
  const spec = element.texts?.[0];
  return joinStyle([
    spec?.fontSize ? `fontSize=${num(spec.fontSize)}` : "",
    spec?.fontWeight && spec.fontWeight >= 600 ? "fontStyle=1" : "",
    spec?.color ? `fontColor=${colorToken(spec.color)}` : "",
    spec?.hAlign === "left" ? "align=left" : "",
  ]);
}

function htmlEscape(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatTextBlock(
  spec: NonNullable<ShapeElement["texts"]>[number],
  index: number,
): string {
  let inner = htmlEscape(spec.text).replace(/\n/g, "<br>");
  if (index > 0) {
    if (spec.fontWeight && spec.fontWeight >= 600) inner = `<b>${inner}</b>`;
    if (spec.color || spec.fontSize) {
      const attrs = [
        spec.color ? `color="${colorToken(spec.color)}"` : "",
        spec.fontSize ? `style="font-size: ${num(spec.fontSize)}px"` : "",
      ]
        .filter(Boolean)
        .join(" ");
      inner = `<font ${attrs}>${inner}</font>`;
    }
  }
  return `<div>${inner}</div>`;
}

function nodeLabel(element: Exclude<DiagramElement, RelationshipElement | DividerElement>): string {
  if (element.tag === "Textbox") return limitText(element.text, element.id);
  if (element.tag === "Group") {
    if (!element.title) return "";
    return limitText(typeof element.title === "string" ? element.title : element.title.text, element.id);
  }
  if (element.tag === "Icon" || element.tag === "Shape") {
    const specs = element.texts ?? [];
    if (specs.length === 0) return "";
    if (specs.length === 1) return limitText(specs[0]!.text, element.id);
    limitText(specs.map((spec) => spec.text).join("\n"), element.id);
    return specs.map((spec, index) => formatTextBlock(spec, index)).join("");
  }
  return "";
}

function titleSpec(element: GroupElement): { text: string; fontSize?: number; fontWeight?: number; color?: string } | undefined {
  if (!element.title) return undefined;
  if (typeof element.title === "string") return { text: element.title };
  return element.title;
}

function boxOf(element: Exclude<DiagramElement, RelationshipElement | DividerElement>): {
  x: number;
  y: number;
  width: number;
  height: number;
} {
  if (element.x === undefined || element.y === undefined)
    throw new Error(
      `element ${element.id} has no position; lay the diagram out before exporting it to draw.io`,
    );
  if (element.tag === "Icon") {
    const size = element.size ?? 48;
    return { x: element.x, y: element.y, width: size, height: size };
  }
  if (element.tag === "Textbox") {
    const width = element.width ?? 160;
    const lines = Math.max(1, element.text.split("\n").length);
    const height = Math.max(20, lines * (element.fontSize ?? 12) * 1.4);
    return { x: element.x, y: element.y, width, height };
  }
  if (element.width === undefined || element.height === undefined)
    throw new Error(`element ${element.id} has no width and height; lay the diagram out before exporting it to draw.io`);
  return { x: element.x, y: element.y, width: element.width, height: element.height };
}

function parentOrigin(
  element: DiagramElement,
  byId: Map<string, DiagramElement>,
): { x: number; y: number } {
  const containerId =
    "containerId" in element && typeof element.containerId === "string" ? element.containerId : undefined;
  if (!containerId) return { x: 0, y: 0 };
  const parent = byId.get(containerId);
  if (!parent || parent.tag === "Relationship" || parent.tag === "Divider")
    throw new Error(`element ${element.id} is inside missing element ${containerId}`);
  if (parent.x === undefined || parent.y === undefined)
    throw new Error(`element ${element.id} is inside ${parent.id}, which has no position`);
  return { x: parent.x, y: parent.y };
}

function pointOf(point: [number, number] | { x: number; y: number }): { x: number; y: number } {
  return Array.isArray(point) ? { x: point[0], y: point[1] } : point;
}

function freshId(id: string, used: Set<string>): string {
  if (/^[a-z]/.test(id) && slug(id) === id && !used.has(id)) {
    used.add(id);
    return id;
  }
  const base = slug(id).slice(0, 40) || "cell";
  let next = base;
  for (let n = 2; used.has(next); n++) next = `${base}-${n}`;
  used.add(next);
  return next;
}

function dash(style: string | undefined): string {
  if (style === "dashed") return "dashed=1;dashPattern=8 4";
  if (style === "dotted") return "dashed=1;dashPattern=1 3";
  return "";
}

function joinStyle(parts: string[]): string {
  return parts.filter(Boolean).join(";");
}

function containsNul(value: unknown): boolean {
  if (typeof value === "string") return value.includes("\u0000");
  if (Array.isArray(value)) return value.some(containsNul);
  if (value && typeof value === "object")
    return Object.values(value as Record<string, unknown>).some(containsNul);
  return false;
}

function limitText(value: string, id: string): string {
  if (value.length > MAX_TEXT)
    throw new Error(`element ${id} has more than ${MAX_TEXT} characters of text`);
  return value;
}

/** Drops characters XML cannot store, then escapes markup. */
function xmlAttr(value: string): string {
  let out = "";
  for (const char of value) {
    const code = char.codePointAt(0)!;
    const ok =
      code === 0x9 ||
      code === 0xa ||
      code === 0xd ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd) ||
      (code >= 0x10000 && code <= 0x10ffff);
    if (!ok) continue;
    if (char === "&") out += "&amp;";
    else if (char === "<") out += "&lt;";
    else if (char === ">") out += "&gt;";
    else if (char === '"') out += "&quot;";
    else if (char === "\n") out += "&#10;";
    else out += char;
  }
  return out;
}

function colorToken(value: string): string {
  if (value === "none" || value === "transparent") return "none";
  if (/^#[0-9A-Fa-f]{3,8}$/.test(value)) return value;
  if (/^[A-Za-z]{3,20}$/.test(value)) return value;
  throw new Error(`color ${JSON.stringify(value)} cannot be written into a draw.io style`);
}

function token(value: string, what: string): string {
  if (/^[A-Za-z0-9_.:/-]{1,200}$/.test(value)) return value;
  throw new Error(`${what} ${JSON.stringify(value)} cannot be written into a draw.io style`);
}

function arrowToken(value: string): string {
  if (/^[A-Za-z0-9:.-]{1,32}$/.test(value)) return value;
  throw new Error(`arrowhead ${JSON.stringify(value)} cannot be written into a draw.io style`);
}

function num(value: number): string {
  if (!Number.isFinite(value)) throw new Error("draw.io export hit a non-finite coordinate");
  const rounded = round(value);
  return String(rounded);
}

function round(value: number): number {
  return Math.round(value * 100) / 100;
}
