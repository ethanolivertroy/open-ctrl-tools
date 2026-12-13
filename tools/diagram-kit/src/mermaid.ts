import { importEraserSequence } from "./eraserSequence.js";
import { slug } from "./eraserDsl.js";
import { resolveColor } from "./colors.js";
import type {
  Diagram,
  DiagramElement,
  GroupElement,
  RelationshipElement,
  ShapeElement,
} from "./schema.js";
import { parseDiagram } from "./schema.js";
import { MermaidError, type MermaidErrorCode } from "./mermaidError.js";

/**
 * Converts a Mermaid flowchart or sequence diagram into a diagram-kit document.
 * Flow charts use automatic layout. Sequence diagrams are translated into the
 * sequence layout the Eraser importer already draws (participants, messages,
 * activations, and frames). The translation is local: nothing is sent anywhere,
 * and directives that would load a theme or run a click handler are ignored.
 */

export type MermaidSyntax = "flowchart" | "sequence";

/** A diagram larger than this is refused before it is parsed. */
export const MAX_MERMAID_BYTES = 1024 * 1024;
export const MAX_MERMAID_LINES = 5_000;
export const MAX_MERMAID_LINE_CHARS = 4_000;
export const MAX_MERMAID_NODES = 2_000;
export const MAX_MERMAID_EDGES = 4_000;
export const MAX_MERMAID_DEPTH = 32;

export interface MermaidImportOptions {
  title?: string;
  /** Used when the file has no `flowchart` or `sequenceDiagram` header. */
  syntax?: MermaidSyntax;
}

const FLOW_HEADER = /^(?:flowchart|graph)\s+(TD|TB|BT|LR|RL)\b/i;
const SEQUENCE_HEADER = /^sequenceDiagram\b/i;
const DIRECTION: Record<string, "down" | "up" | "right" | "left"> = {
  TD: "down",
  TB: "down",
  BT: "up",
  LR: "right",
  RL: "left",
};

type FlowShape = NonNullable<ShapeElement["shape"]>;

const SHAPE_PAIRS: { open: string; close: string; shape: FlowShape }[] = [
  { open: "([", close: "])", shape: "pill" },
  { open: "[[", close: "]]", shape: "rectangle" },
  { open: "[(", close: ")]", shape: "cylinder" },
  { open: "[/", close: "/]", shape: "parallelogram" },
  { open: "[/", close: "\\]", shape: "trapezoid" },
  { open: "[\\", close: "\\]", shape: "parallelogram" },
  { open: "[\\", close: "/]", shape: "trapezoid" },
  { open: "((", close: "))", shape: "oval" },
  { open: "{{", close: "}}", shape: "hexagon" },
  { open: "[", close: "]", shape: "rectangle" },
  { open: "(", close: ")", shape: "rounded" },
  { open: "{", close: "}", shape: "diamond" },
  { open: ">", close: "]", shape: "trapezoid" },
];

interface FlowNode {
  id: string;
  label: string;
  shape: FlowShape;
  containerId?: string;
  color?: string;
  bgColor?: string;
  textColor?: string;
  borderWidth?: number;
  link?: string;
}

interface FlowEdge {
  from: string;
  to: string;
  label?: string;
  dotted: boolean;
  startArrow: boolean;
  endArrow: boolean;
  lineWidth?: number;
}

interface LinkStyle {
  label?: string;
  dotted: boolean;
  startArrow: boolean;
  endArrow: boolean;
  thick: boolean;
  /** Mermaid `~~~` only influences order. It is not drawn. */
  invisible: boolean;
}

export function importMermaid(code: string, options: MermaidImportOptions = {}): Diagram {
  assertMermaidLimits(code);
  const lines = code.split(/\r?\n/);
  try {
    return importLines(lines, options);
  } catch (error) {
    throw withSourceLine(error, lines);
  }
}

/**
 * Attaches the source line to an error thrown with only a line number, and
 * moves its column from the trimmed statement to the raw line.
 */
function withSourceLine(error: unknown, lines: readonly string[]): unknown {
  if (!(error instanceof MermaidError) || error.line < 1 || error.snippet) return error;
  const raw = lines[error.line - 1];
  if (raw === undefined) return error;
  const lead = raw.length - raw.trimStart().length;
  return error.withSource(raw, lead + Math.max(1, error.column));
}

function importLines(lines: readonly string[], options: MermaidImportOptions): Diagram {
  const detected = detectSyntax(lines);
  const syntax = detected ?? options.syntax;
  if (!syntax)
    throw new MermaidError(
      "unsupported-diagram",
      'no Mermaid header found; start with "flowchart TD" or "sequenceDiagram", or pass --syntax flowchart|sequence',
    );
  if (detected && options.syntax && detected !== options.syntax)
    throw new MermaidError("unsupported-diagram", `file is a Mermaid ${detected} diagram, not ${options.syntax}`);
  switch (syntax) {
    case "flowchart":
      return importFlowchart(lines, options.title);
    case "sequence":
      return importSequence(lines, options.title);
    default: {
      const exhaustive: never = syntax;
      throw new MermaidError("unsupported-diagram", `unknown Mermaid syntax ${String(exhaustive)}`);
    }
  }
}

/** Refuses Mermaid input over the size, line, and line-length limits, or with a NUL byte, before any engine parses it. */
export function assertMermaidLimits(code: string): void {
  const nul = code.indexOf("\0");
  if (nul >= 0) {
    const before = code.slice(0, nul).split(/\r?\n/);
    throw new MermaidError("syntax", "mermaid input contains a NUL byte", {
      line: before.length,
      column: before[before.length - 1]!.length + 1,
    });
  }
  if (Buffer.byteLength(code, "utf8") > MAX_MERMAID_BYTES)
    throw new MermaidError("limit", `mermaid input is larger than ${MAX_MERMAID_BYTES / (1024 * 1024)} MiB`);
  const lines = code.split(/\r?\n/);
  if (lines.length > MAX_MERMAID_LINES)
    throw new MermaidError("limit", `mermaid input has more than ${MAX_MERMAID_LINES} lines`);
  for (let i = 0; i < lines.length; i++)
    if (lines[i]!.length > MAX_MERMAID_LINE_CHARS)
      throw new MermaidError("limit", `the line is longer than ${MAX_MERMAID_LINE_CHARS} characters`, {
        line: i + 1,
        column: MAX_MERMAID_LINE_CHARS + 1,
        sourceLine: lines[i]!,
      });
}

function detectSyntax(lines: readonly string[]): MermaidSyntax | undefined {
  let frontmatter = false;
  for (const [index, raw] of lines.entries()) {
    const line = stripComment(raw).trim();
    if (!line) continue;
    if (line === "---") {
      frontmatter = !frontmatter;
      continue;
    }
    if (frontmatter) continue;
    if (FLOW_HEADER.test(line)) return "flowchart";
    if (SEQUENCE_HEADER.test(line)) return "sequence";
    if (/^(sequenceDiagram|erDiagram|classDiagram|stateDiagram|graph|flowchart)\b/i.test(line))
      fail(
        index + 1,
        `unsupported Mermaid diagram "${clip(line)}"; the native engine imports flowchart and sequenceDiagram (try --engine pele)`,
        "unsupported-diagram",
      );
  }
  return undefined;
}

function clip(text: string): string {
  const one = text.replace(/\s+/g, " ").trim();
  return one.length > 80 ? `${one.slice(0, 77)}...` : one;
}

/** `at` is the 0-based index of the problem in the trimmed statement. */
function fail(line: number, message: string, code: MermaidErrorCode = "syntax", at?: number): never {
  throw new MermaidError(code, message, { line, ...(at !== undefined ? { column: at + 1 } : {}) });
}

/** `%%` starts a comment outside quotes. `%%{init:...}%%` is a directive, not a diagram. */
function stripComment(line: string): string {
  if (/^\s*%%\{/.test(line)) return "";
  let quoted = false;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (!quoted && line[i] === "%" && line[i + 1] === "%") return line.slice(0, i);
  }
  return line;
}

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"',
  amp: "&",
  lt: "<",
  gt: ">",
  apos: "'",
  nbsp: "\u00a0",
  "39": "'",
};

function decodeText(value: string): string {
  const trimmed = value.trim().replace(/^"(.*)"$/s, "$1");
  return trimmed.replace(
    /&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});|#(quot|amp|lt|gt|39);/gi,
    (match, entity: string | undefined, hash: string | undefined) => {
      if (hash) return NAMED_ENTITIES[hash.toLowerCase()] ?? match;
      if (!entity) return match;
      if (entity[0] !== "#") return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
      const hex = entity[1] === "x" || entity[1] === "X";
      const point = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isInteger(point) || point < 0x20 || point > 0x10ffff || (point >= 0xd800 && point <= 0xdfff))
        return match;
      return String.fromCodePoint(point);
    },
  );
}

function safeLink(url: string): string | undefined {
  const trimmed = url.trim();
  return /^(https?:\/\/|mailto:)/i.test(trimmed) ? trimmed : undefined;
}

function importFlowchart(lines: readonly string[], titleOption: string | undefined): Diagram {
  const notes: string[] = [];
  const note = (text: string): void => {
    if (!notes.includes(text)) notes.push(text);
  };
  let title = titleOption;
  let direction: "down" | "up" | "right" | "left" = "down";
  let sawHeader = false;
  let frontmatter = false;
  const nodes = new Map<string, FlowNode>();
  const order: string[] = [];
  const groups: { id: string; title: string; containerId?: string }[] = [];
  const edges: FlowEdge[] = [];
  const stack: string[] = [];
  const openedAt: number[] = [];
  const classStyles = new Map<string, string>();
  const classUses: { rawId: string; name: string; line: number }[] = [];
  const used = new Set<string>();
  let ignoredTheme = false;

  const idFor = (raw: string): string => {
    const base = slug(raw).slice(0, 40) || "node";
    let id = base;
    for (let n = 2; used.has(id); n++) id = `${base}-${n}`;
    used.add(id);
    return id;
  };

  const ensure = (rawId: string, spec: Partial<FlowNode> & { label?: string; shape?: FlowShape }): string => {
    const known = nodes.get(rawId);
    if (known) {
      if (spec.label && known.label === rawId) known.label = spec.label;
      if (spec.shape && known.shape === "rectangle" && spec.shape !== "rectangle") known.shape = spec.shape;
      // An earlier edge can create the node outside a group. Mermaid then
      // assigns it to the first subgraph that mentions it.
      const parent = stack[stack.length - 1];
      if (parent && !known.containerId) known.containerId = parent;
      return known.id;
    }
    if (nodes.size >= MAX_MERMAID_NODES)
      throw new MermaidError("limit", `mermaid flowchart has more than ${MAX_MERMAID_NODES} nodes`);
    const id = idFor(rawId);
    const node: FlowNode = {
      id,
      label: spec.label ?? rawId,
      shape: spec.shape ?? "rectangle",
      ...(stack.length ? { containerId: stack[stack.length - 1] } : {}),
    };
    nodes.set(rawId, node);
    order.push(rawId);
    return id;
  };

  const applyStyle = (rawId: string, style: string): void => {
    const node = nodes.get(rawId);
    if (!node) fail(0, `style names unknown node "${clip(rawId)}"`, "semantic");
    for (const part of style.split(/[;,]/)) {
      const eq = part.indexOf(":");
      if (eq < 0) continue;
      const key = part.slice(0, eq).trim().toLowerCase();
      const value = part.slice(eq + 1).trim();
      const color = resolveColor(value);
      if (key === "fill" && color) node.bgColor = color;
      else if ((key === "stroke" || key === "strokecolor") && color) node.color = color;
      else if (key === "color" && color) node.textColor = color;
      else if (key === "stroke-width") {
        const width = Number(value.replace(/px$/, ""));
        if (Number.isFinite(width) && width > 0 && width <= 20) node.borderWidth = width;
      }
    }
  };

  for (let index = 0; index < lines.length; index++) {
    const lineNo = index + 1;
    const original = lines[index]!;
    if (/^\s*%%\{/.test(original)) {
      if (!ignoredTheme) {
        note("Mermaid init directives are ignored; the diagram uses diagram-kit's theme");
        ignoredTheme = true;
      }
      continue;
    }
    const line = stripComment(original).trim();
    if (!line) continue;
    if (line === "---") {
      frontmatter = !frontmatter;
      continue;
    }
    if (frontmatter) {
      const fmTitle = /^title:\s*(.+)$/.exec(line);
      if (fmTitle && !titleOption) title = decodeText(fmTitle[1]!.replace(/^["']|["']$/g, ""));
      continue;
    }
    const header = FLOW_HEADER.exec(line);
    if (header) {
      if (sawHeader) fail(lineNo, "a second flowchart header");
      sawHeader = true;
      direction = DIRECTION[header[1]!.toUpperCase()] ?? "down";
      continue;
    }
    if (/^direction\s+(TD|TB|BT|LR|RL)\b/i.test(line)) {
      const dir = DIRECTION[/^direction\s+(TD|TB|BT|LR|RL)\b/i.exec(line)![1]!.toUpperCase()]!;
      if (stack.length === 0) direction = dir;
      else note("a direction inside a subgraph is not applied; the diagram has one direction");
      continue;
    }
    if (/^subgraph\b/i.test(line)) {
      if (stack.length >= MAX_MERMAID_DEPTH)
        fail(lineNo, `subgraphs are nested more than ${MAX_MERMAID_DEPTH} deep`, "limit");
      const rest = line.replace(/^subgraph\b/i, "").trim();
      const bracket = /^(\S+)\s*\[(.*)\]$/.exec(rest);
      const rawId = bracket ? bracket[1]! : rest.split(/\s+/)[0] || `group-${groups.length + 1}`;
      const label = bracket
        ? decodeText(bracket[2]!)
        : rest
          ? decodeText(rest)
          : rawId;
      if (groups.length + nodes.size >= MAX_MERMAID_NODES)
        throw new MermaidError("limit", `mermaid flowchart has more than ${MAX_MERMAID_NODES} nodes`);
      const id = idFor(rawId);
      groups.push({ id, title: label || rawId, ...(stack.length ? { containerId: stack[stack.length - 1] } : {}) });
      stack.push(id);
      openedAt.push(lineNo);
      continue;
    }
    if (line === "end") {
      if (stack.length === 0) fail(lineNo, '"end" without a subgraph');
      stack.pop();
      openedAt.pop();
      continue;
    }
    const style = /^style\s+(\S+)\s+(.+)$/i.exec(line);
    if (style) {
      if (!nodes.has(style[1]!)) fail(lineNo, `style names unknown node "${clip(style[1]!)}"`, "semantic", 6);
      applyStyle(style[1]!, style[2]!);
      continue;
    }
    const classDef = /^classDef\s+(\S+)\s+(.+)$/i.exec(line);
    if (classDef) {
      classStyles.set(classDef[1]!, classDef[2]!);
      continue;
    }
    const classAssign = /^class\s+(\S+)\s+(\S+)\s*$/i.exec(line);
    if (classAssign) {
      for (const name of classAssign[1]!.split(","))
        classUses.push({ rawId: name, name: classAssign[2]!, line: lineNo });
      continue;
    }
    const click = /^click\s+(\S+)\s+(?:href\s+)?"([^"]*)"/i.exec(line);
    if (click) {
      const node = nodes.get(click[1]!);
      if (!node) fail(lineNo, `click names unknown node "${clip(click[1]!)}"`, "semantic", 6);
      const link = safeLink(click[2]!);
      if (link) node.link = link;
      else note("a click link was dropped because its scheme is not http, https, or mailto");
      continue;
    }
    if (/^(erDiagram|classDiagram|stateDiagram|sequenceDiagram|graph|flowchart)\b/i.test(line))
      fail(lineNo, `"${clip(line)}" is not a flowchart statement`);
    parseFlowLine(line, lineNo, ensure, edges, note, (rawId, className) => {
      classUses.push({ rawId, name: className, line: lineNo });
    });
  }
  for (const use of classUses) {
    const def = classStyles.get(use.name);
    if (!def) fail(use.line, `unknown class "${clip(use.name)}"`, "semantic");
    if (!nodes.has(use.rawId)) fail(use.line, `class names unknown node "${clip(use.rawId)}"`, "semantic");
    applyStyle(use.rawId, def);
  }
  if (stack.length > 0) fail(openedAt[openedAt.length - 1]!, "this subgraph is unclosed; add \"end\"");
  if (nodes.size === 0) throw new MermaidError("semantic", "mermaid flowchart has no nodes");

  const elements: DiagramElement[] = [];
  for (const group of groups) {
    const item: GroupElement = {
      tag: "Group",
      id: group.id,
      title: group.title,
      ...(group.containerId ? { containerId: group.containerId } : {}),
    };
    elements.push(item);
  }
  for (const rawId of order) {
    const node = nodes.get(rawId)!;
    const shape: ShapeElement = {
      tag: "Shape",
      id: node.id,
      shape: node.shape,
      texts: [
        {
          text: node.label,
          ...(node.textColor ? { color: node.textColor } : {}),
        },
      ],
      ...(node.containerId ? { containerId: node.containerId } : {}),
      ...(node.color ? { color: node.color } : {}),
      ...(node.bgColor ? { bgColor: node.bgColor } : {}),
      ...(node.borderWidth ? { borderWidth: node.borderWidth } : {}),
      ...(node.link ? { link: node.link } : {}),
    };
    elements.push(shape);
  }
  edges.forEach((edge, index) => {
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: edgeId(used, index),
      from: edge.from,
      to: edge.to,
      ...(edge.label ? { label: edge.label } : {}),
      ...(edge.dotted ? { lineStyle: "dashed" as const } : {}),
      ...(edge.lineWidth ? { lineWidth: edge.lineWidth } : {}),
      startArrowhead: edge.startArrow ? "triangle" : "none",
      endArrowhead: edge.endArrow ? "triangle" : "none",
    };
    elements.push(relationship);
  });

  return parseDiagram({
    ...(title ? { title } : {}),
    layout: { mode: "auto", direction },
    source: { tool: "mermaid", syntax: "flowchart", ...(notes.length ? { notes } : {}) },
    elements,
  });
}

function edgeId(used: Set<string>, index: number): string {
  let id = `e${index + 1}`;
  for (let n = 2; used.has(id); n++) id = `e${index + 1}-${n}`;
  used.add(id);
  return id;
}

function parseFlowLine(
  line: string,
  lineNo: number,
  ensure: (rawId: string, spec: Partial<FlowNode> & { label?: string; shape?: FlowShape }) => string,
  edges: FlowEdge[],
  note: (text: string) => void,
  onClass: (rawId: string, className: string) => void,
): void {
  const items: ({ kind: "nodes"; ids: string[] } | { kind: "edge"; link: LinkStyle; at: number })[] = [];
  let i = 0;
  const skip = (): void => {
    while (i < line.length && /\s/.test(line[i]!)) i++;
  };
  skip();
  if (i >= line.length) return;
  while (i < line.length) {
    skip();
    if (i >= line.length) break;
    if (line[i] === "&") {
      i++;
      continue;
    }
    const link = readLink(line, i);
    if (link) {
      if (items.length === 0 || items[items.length - 1]!.kind === "edge")
        fail(lineNo, `connector is missing a node in "${clip(line)}"`, "syntax", i);
      items.push({ kind: "edge", link: link.link, at: i });
      i = link.next;
      continue;
    }
    const node = readNode(line, i);
    if (!node) fail(lineNo, `"${clip(line.slice(i))}" is not a flowchart node or connector`, "syntax", i);
    const id = ensure(node.id, {
      ...(node.label !== undefined ? { label: node.label } : {}),
      ...(node.shape ? { shape: node.shape } : {}),
    });
    const previous = items[items.length - 1];
    if (previous?.kind === "nodes" && line[findPreviousNonspace(line, i)] === "&") previous.ids.push(id);
    else items.push({ kind: "nodes", ids: [id] });
    i = node.next;
    const className = readClass(line, i);
    if (className) {
      onClass(node.id, className.name);
      i = className.next;
    }
  }
  for (let n = 0; n < items.length; n++) {
    const item = items[n]!;
    if (item.kind !== "edge") continue;
    const left = items[n - 1];
    const right = items[n + 1];
    if (left?.kind !== "nodes" || right?.kind !== "nodes")
      fail(lineNo, `connector is missing a node in "${clip(line)}"`, "syntax", item.at);
    if (item.link.invisible) {
      note("invisible Mermaid links (~~~) are not drawn");
      continue;
    }
    for (const from of left.ids)
      for (const to of right.ids) {
        if (edges.length >= MAX_MERMAID_EDGES)
          throw new MermaidError("limit", `mermaid flowchart has more than ${MAX_MERMAID_EDGES} connectors`, {
            line: lineNo,
          });
        edges.push({
          from,
          to,
          ...(item.link.label ? { label: item.link.label } : {}),
          dotted: item.link.dotted,
          startArrow: item.link.startArrow,
          endArrow: item.link.endArrow,
          ...(item.link.thick ? { lineWidth: 2.5 } : {}),
        });
      }
  }
}

function findPreviousNonspace(line: string, index: number): number {
  let i = index - 1;
  while (i >= 0 && /\s/.test(line[i]!)) i--;
  return i;
}

function readClass(line: string, index: number): { name: string; next: number } | null {
  const match = /^:::([A-Za-z0-9_-]+)/.exec(line.slice(index));
  return match ? { name: match[1]!, next: index + match[0].length } : null;
}

function readNode(
  line: string,
  index: number,
): { id: string; label?: string; shape?: FlowShape; next: number } | null {
  const rest = line.slice(index);
  let id: string;
  let next: number;
  if (rest.startsWith('"')) {
    const end = rest.indexOf('"', 1);
    if (end < 0) return null;
    id = decodeText(rest.slice(1, end));
    next = index + end + 1;
  } else {
    const match = /^[A-Za-z0-9][A-Za-z0-9_.-]*/.exec(rest);
    if (!match) return null;
    id = match[0];
    next = index + id.length;
  }
  const wrapped = readShape(line, next);
  if (!wrapped) return { id, next };
  return { id, label: decodeText(wrapped.body), shape: wrapped.shape, next: wrapped.next };
}

function readShape(line: string, index: number): { body: string; shape: FlowShape; next: number } | null {
  for (const pair of SHAPE_PAIRS) {
    const read = readWrapped(line, index, pair.open, pair.close);
    if (read) return { body: read.body, shape: pair.shape, next: read.next };
  }
  return null;
}

function readWrapped(
  line: string,
  index: number,
  open: string,
  close: string,
): { body: string; next: number } | null {
  if (!line.startsWith(open, index)) return null;
  let i = index + open.length;
  let depth = 1;
  let quoted = false;
  const start = i;
  while (i < line.length) {
    if (line[i] === '"') quoted = !quoted;
    if (!quoted && open !== close && line.startsWith(open, i)) {
      depth++;
      i += open.length;
      continue;
    }
    if (!quoted && line.startsWith(close, i)) {
      depth--;
      if (depth === 0) return { body: line.slice(start, i), next: i + close.length };
      i += close.length;
      continue;
    }
    i++;
  }
  return null;
}

function readLink(line: string, index: number): { link: LinkStyle; next: number } | null {
  const rest = line.slice(index);
  const labeled = /^(-->|-\.->|==>|<-->|<--)\s*\|([^|]*)\|/.exec(rest);
  if (labeled) {
    return { link: { ...plainLink(labeled[1]!), label: decodeText(labeled[2]!) }, next: index + labeled[0].length };
  }
  const textLink = /^(--)\s+(\S(?:.*?\S)?)\s+(-->)|^(-\.)\s+(\S(?:.*?\S)?)\s+(\.->)|^(==)\s+(\S(?:.*?\S)?)\s+(==>)/.exec(
    rest,
  );
  if (textLink) {
    if (textLink[1])
      return {
        link: { ...plainLink("-->"), label: decodeText(textLink[2]!) },
        next: index + textLink[0].length,
      };
    if (textLink[4])
      return {
        link: { ...plainLink("-.->"), label: decodeText(textLink[5]!) },
        next: index + textLink[0].length,
      };
    return {
      link: { ...plainLink("==>"), label: decodeText(textLink[8]!) },
      next: index + textLink[0].length,
    };
  }
  const bare = /^(-\.->|==>|<-->|-->|<--|---|~~~|-\.-)/.exec(rest);
  if (!bare) return null;
  return { link: plainLink(bare[1]!), next: index + bare[1]!.length };
}

function plainLink(token: string): LinkStyle {
  switch (token) {
    case "-->":
      return { dotted: false, startArrow: false, endArrow: true, thick: false, invisible: false };
    case "-.->":
    case "-.-":
      return { dotted: true, startArrow: false, endArrow: token !== "-.-", thick: false, invisible: false };
    case "==>":
      return { dotted: false, startArrow: false, endArrow: true, thick: true, invisible: false };
    case "<-->":
      return { dotted: false, startArrow: true, endArrow: true, thick: false, invisible: false };
    case "<--":
      return { dotted: false, startArrow: true, endArrow: false, thick: false, invisible: false };
    case "---":
      return { dotted: false, startArrow: false, endArrow: false, thick: false, invisible: false };
    case "~~~":
      return { dotted: false, startArrow: false, endArrow: false, thick: false, invisible: true };
    default:
      return { dotted: false, startArrow: false, endArrow: true, thick: false, invisible: false };
  }
}

const BLOCKS = new Set(["loop", "alt", "else", "opt", "par", "and", "break"]);
const FRAME_ALIASES = new Set(["critical", "rect", "option"]);

function importSequence(lines: readonly string[], titleOption: string | undefined): Diagram {
  const notes: string[] = [];
  const note = (text: string): void => {
    if (!notes.includes(text)) notes.push(text);
  };
  let title = titleOption;
  let autoNumber = false;
  let frontmatter = false;
  let sawHeader = false;
  const aliases = new Map<string, { display: string; actor: boolean }>();
  for (const raw of lines) {
    const line = stripComment(raw).trim();
    const participant = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (!participant) continue;
    const alias = participant[2]!;
    aliases.set(alias, {
      display: decodeText((participant[3] ?? alias).trim()),
      actor: participant[1]!.toLowerCase() === "actor",
    });
  }
  const eraser: string[] = [];
  const declared = new Set<string>();
  const patches: ({ end: string } | null)[] = [];
  const stack: string[] = [];
  const openedAt: number[] = [];
  let ignoredTheme = false;

  const displayOf = (alias: string): string => aliases.get(alias)?.display ?? alias;

  const declare = (alias: string): string => {
    const display = displayOf(alias);
    if (!declared.has(alias)) {
      declared.add(alias);
      const actor = aliases.get(alias)?.actor;
      const name = quoteName(display);
      eraser.push(actor ? `${name} [icon: user]` : name);
    }
    return display;
  };

  // Messages are numbered here rather than by Eraser `autoNumber`, which would number notes too.
  const numberable: { index: number; prefix: string; label: string | undefined }[] = [];

  const emitMessage = (
    from: string,
    to: string,
    arrow: string,
    label: string | undefined,
    isNote = false,
  ): void => {
    declare(from);
    declare(to);
    const dotted = arrow.startsWith("--");
    const both = arrow.includes("<<");
    const open = arrow.endsWith(")");
    const cross = /x$/.test(arrow);
    // `>>` is an arrowhead. A single `>` is the line `->` or `-->`, which has none.
    const head = arrow.includes(">>");
    const activate = arrow.endsWith("+");
    const deactivate = arrow.endsWith(">-");
    let token = ">";
    if (!head && !open && !cross && !both) token = dotted ? "--" : "-";
    else if (both) token = "<>";
    else if (dotted && head) token = "-->";
    else if (!head && dotted) token = "--";
    const text = label !== undefined && label !== "" ? `: ${label}` : "";
    const prefix = `${quoteName(displayOf(from))} ${token} ${quoteName(displayOf(to))}`;
    if (!isNote) numberable.push({ index: eraser.length, prefix, label: label || undefined });
    eraser.push(`${prefix}${text}`);
    patches.push(open ? { end: "open" } : cross ? { end: "text:x" } : null);
    if (activate) eraser.push(`activate ${quoteName(displayOf(to))}`);
    if (deactivate) eraser.push(`deactivate ${quoteName(displayOf(to))}`);
  };

  for (let index = 0; index < lines.length; index++) {
    const lineNo = index + 1;
    const original = lines[index]!;
    if (/^\s*%%\{/.test(original)) {
      if (!ignoredTheme) {
        note("Mermaid init directives are ignored; the diagram uses diagram-kit's theme");
        ignoredTheme = true;
      }
      continue;
    }
    const line = stripComment(original).trim();
    if (!line) continue;
    if (line === "---") {
      frontmatter = !frontmatter;
      continue;
    }
    if (frontmatter) {
      const fmTitle = /^title:\s*(.+)$/.exec(line);
      if (fmTitle && !titleOption) title = decodeText(fmTitle[1]!.replace(/^["']|["']$/g, ""));
      continue;
    }
    if (SEQUENCE_HEADER.test(line)) {
      if (sawHeader) fail(lineNo, "a second sequenceDiagram header");
      sawHeader = true;
      continue;
    }
    if (/^autonumber\b/i.test(line)) {
      autoNumber = !/\boff\b/i.test(line);
      continue;
    }
    const acc = /^accTitle\s*:\s*(.+)$/i.exec(line);
    if (acc && !titleOption) {
      title = decodeText(acc[1]!);
      continue;
    }
    const participant = /^(participant|actor)\s+(\S+)(?:\s+as\s+(.+))?$/i.exec(line);
    if (participant) {
      const alias = participant[2]!;
      const display = decodeText((participant[3] ?? alias).trim());
      aliases.set(alias, { display, actor: participant[1]!.toLowerCase() === "actor" });
      declare(alias);
      continue;
    }
    const activation = /^(activate|deactivate)\s+(\S+)\s*$/i.exec(line);
    if (activation) {
      declare(activation[2]!);
      eraser.push(`${activation[1]!.toLowerCase()} ${quoteName(displayOf(activation[2]!))}`);
      continue;
    }
    const over = /^Note\s+over\s+([^:]+):\s*(.*)$/i.exec(line);
    if (over) {
      const names = over[1]!.split(",").map((part) => part.trim()).filter(Boolean);
      if (names.length === 0) fail(lineNo, "a note names no participant", "semantic");
      const [from, to] = [names[0]!, names[names.length - 1]!];
      emitMessage(from, to, "--", `Note: ${decodeText(over[2] ?? "")}`, true);
      continue;
    }
    const side = /^Note\s+(?:left of|right of)\s+(\S+)\s*:\s*(.*)$/i.exec(line);
    if (side) {
      emitMessage(side[1]!, side[1]!, "--", `Note: ${decodeText(side[2] ?? "")}`, true);
      continue;
    }
    if (/^box\b/i.test(line)) {
      if (stack.length >= MAX_MERMAID_DEPTH)
        fail(lineNo, `blocks are nested more than ${MAX_MERMAID_DEPTH} deep`, "limit");
      stack.push("box");
      openedAt.push(lineNo);
      note("Mermaid box groups are not drawn; the participants inside them still are");
      continue;
    }
    const block = /^(loop|alt|else|opt|par|and|break|critical|rect|option)\b(?:\s+(.*))?$/i.exec(line);
    if (block) {
      const keyword = block[1]!.toLowerCase();
      const label = block[2] ? decodeText(block[2]) : "";
      // Eraser treats `else` / `and` as the next section of the frame only
      // after the previous section has been closed. Mermaid uses one `end`
      // for the whole alt or par, so the close is emitted here and the
      // stack stays open until that `end`.
      if (keyword === "else" || keyword === "and") {
        const expected = keyword === "and" ? "par" : "alt";
        if (stack[stack.length - 1] !== expected)
          fail(lineNo, `"${keyword}" is not inside ${expected}`);
        eraser.push("}");
        eraser.push(label ? `${keyword} ${bracketLabel(label)} {` : `${keyword} {`);
        continue;
      }
      if (stack.length >= MAX_MERMAID_DEPTH)
        fail(lineNo, `blocks are nested more than ${MAX_MERMAID_DEPTH} deep`, "limit");
      stack.push(keyword);
      openedAt.push(lineNo);
      const kind = BLOCKS.has(keyword) ? keyword : "opt";
      if (FRAME_ALIASES.has(keyword))
        note(`Mermaid ${keyword} blocks are drawn as frames`);
      const shown = FRAME_ALIASES.has(keyword) && label ? `${keyword}: ${label}` : label || (FRAME_ALIASES.has(keyword) ? keyword : "");
      eraser.push(shown ? `${kind} ${bracketLabel(shown)} {` : `${kind} {`);
      continue;
    }
    if (line === "end") {
      const kind = stack.pop();
      openedAt.pop();
      if (!kind) fail(lineNo, '"end" without a block');
      if (kind !== "box") eraser.push("}");
      continue;
    }
    const message =
      /^(.+?)\s*((?:<<->>)|(?:-{1,2})(?:>>[+-]?|>|\)|x|->))\s*(.+?)(?:\s*:\s*(.*))?$/.exec(line);
    if (message) {
      emitMessage(message[1]!.trim(), message[3]!.trim(), message[2]!, message[4] !== undefined ? decodeText(message[4]) : undefined);
      continue;
    }
    fail(lineNo, `"${clip(line)}" is not Mermaid sequence syntax`);
  }
  if (stack.length > 0) fail(openedAt[openedAt.length - 1]!, "this block is unclosed; add \"end\"");
  if (eraser.length === 0) throw new MermaidError("semantic", "mermaid sequence diagram has no participants or messages");

  if (autoNumber)
    numberable.forEach(({ index, prefix, label }, step) => {
      eraser[index] = `${prefix}: ${step + 1}.${label ? ` ${label}` : ""}`;
    });
  const prologue = title && !titleOption ? [`title ${quoteName(title)}`] : [];
  const diagram = importEraserSequence([...prologue, ...eraser].join("\n"), titleOption ? { title: titleOption } : {});
  let patch = 0;
  const elements = diagram.elements.map((element) => {
    if (element.tag !== "Relationship") return element;
    const change = patches[patch++];
    if (!change) return element;
    return { ...element, endArrowhead: change.end };
  });
  return parseDiagram({
    ...diagram,
    ...(title ? { title } : {}),
    elements,
    source: { tool: "mermaid", syntax: "sequence", ...(notes.length ? { notes } : {}) },
  });
}

function quoteName(name: string): string {
  const cleaned = name.replace(/"/g, "'");
  return /^[\w.-]+$/.test(cleaned) ? cleaned : `"${cleaned}"`;
}

function bracketLabel(label: string): string {
  const cleaned = label.replace(/[[\]]/g, (char) => (char === "[" ? "(" : ")")).replace(/"/g, "'");
  return `[label: "${cleaned}"]`;
}
