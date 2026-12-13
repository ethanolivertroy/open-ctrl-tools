import { resolveColor, tint } from "./colors.js";
import { legendIds } from "./eraserLegend.js";
import type {
  Diagram,
  DiagramElement,
  GroupElement,
  RelationshipElement,
  ShapeElement,
} from "./schema.js";
import { SHAPES } from "./schema.js";

/**
 * Converts Eraser's diagram-as-code (cloud architecture and flow chart
 * syntax) into a diagram-kit document that uses automatic layout.
 * Supported: nodes, nested groups, `[key: value]` properties (icon, color,
 * label, shape, colorMode, link), every connector type, labels, branching
 * (`A > B, C`) and chained (`A > B > C`) connections, `direction`, `title`,
 * `colorMode`, and legends. `styleMode` and `typeface` are accepted and
 * ignored. A legend's `position` is kept on `source.legend` so automatic
 * layout can pin the legend after it places the other nodes.
 */

export type EraserDslKind = "cloud-architecture" | "flowchart";

export type Props = Record<string, string>;

/** Splits on `separator` where it is outside quotes and outside `[...]` property lists. */
export function splitOutsideQuotes(text: string, separator: string): string[] {
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let bracket = 0;
  for (const char of text) {
    if (char === '"') quoted = !quoted;
    if (!quoted && char === "[") bracket++;
    if (!quoted && char === "]") bracket = Math.max(0, bracket - 1);
    if (char === separator && !quoted && bracket === 0) {
      parts.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  parts.push(current);
  return parts;
}

export function unquote(value: string): string {
  const trimmed = value.trim();
  return trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2
    ? trimmed.slice(1, -1)
    : trimmed;
}

export function parseProps(text: string): Props {
  const props: Props = {};
  for (const part of splitOutsideQuotes(text, ",")) {
    const colon = part.indexOf(":");
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim();
    if (key) props[key] = unquote(part.slice(colon + 1));
  }
  return props;
}

/** Splits `name [props]` into its parts; the props bracket must be the trailing one. */
export function splitTrailingProps(text: string): { body: string; props: Props } {
  const trimmed = text.trim();
  if (!trimmed.endsWith("]")) return { body: trimmed, props: {} };
  let depth = 0;
  let quoted = false;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const char = trimmed[i];
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === "]") depth++;
    if (char === "[") {
      depth--;
      if (depth === 0)
        return { body: trimmed.slice(0, i).trim(), props: parseProps(trimmed.slice(i + 1, -1)) };
    }
  }
  return { body: trimmed, props: {} };
}

/** `//` starts a comment at the start of a line or after whitespace, so `https://` stays. */
function stripComment(line: string): string {
  let quoted = false;
  for (let i = 0; i < line.length - 1; i++) {
    if (line[i] === '"') quoted = !quoted;
    if (quoted || line[i] !== "/" || line[i + 1] !== "/") continue;
    if (i === 0 || /\s/.test(line[i - 1]!)) return line.slice(0, i);
  }
  return line;
}

const MERMAID_HEADER =
  /^(sequenceDiagram|erDiagram|classDiagram|stateDiagram(-v2)?|(graph|flowchart)\s+(TD|TB|BT|LR|RL))\s*;?$/;

/**
 * Throws on a statement that is Mermaid rather than Eraser syntax, so it is
 * not silently turned into a node named after the whole line. Call it only
 * on statements that did not parse as an Eraser connection.
 */
export function rejectForeignSyntax(statement: string, code: string): void {
  const bare = statement.replace(/"[^"]*"/g, '""').replace(/\[[^\]]*\]/g, "[]");
  const mermaid =
    MERMAID_HEADER.test(bare.trim()) || /^(participant|actor)\s+\S/.test(bare) || /->/.test(bare);
  if (!mermaid) return;
  const index = code.split(/\r?\n/).findIndex((line) => line.includes(statement));
  const where = index >= 0 ? `line ${index + 1}` : "input";
  throw new Error(
    `${where}: "${statement}" looks like Mermaid syntax, not Eraser diagram-as-code. ` +
      "Eraser connectors are >, <, <>, -, --, -->, <--, and <--> with a space on each side " +
      '(for example "A > B: label"), and participants are declared by name alone. ' +
      "Import Mermaid with `diagram-kit import-mermaid <file>.mmd`; --syntax will not accept it.",
  );
}

export const LEGEND_POSITIONS = [
  "top-left",
  "top-right",
  "bottom-left",
  "bottom-right",
  "top",
  "bottom",
  "left",
  "right",
] as const;
export type LegendPosition = (typeof LEGEND_POSITIONS)[number];

/** An Eraser `legend [position: ...] { [label: ..., color: ...] ... }` block. */
export interface Legend {
  position: LegendPosition;
  /** True when the source named a position rather than taking the default. */
  explicit: boolean;
  items: Props[];
}

/** Reads the `legend [position: ...]` statement that opens a legend block. */
export function startLegend(statement: string): Legend {
  const raw = splitTrailingProps(statement).props.position;
  if (raw === undefined) return { position: "top-right", explicit: false, items: [] };
  const value = raw.trim().toLowerCase();
  if (!(LEGEND_POSITIONS as readonly string[]).includes(value))
    throw new Error(`legend position "${raw}" is not one of ${LEGEND_POSITIONS.join(", ")}`);
  return { position: value as LegendPosition, explicit: true, items: [] };
}

/** The legend automatic layout should pin, recorded on `source.legend` by the importer. */
export function legendAnchorOf(
  source: Diagram["source"],
): { id: string; position: LegendPosition } | undefined {
  if (!source || typeof source.legend !== "object" || source.legend === null) return undefined;
  const legend = source.legend as { id?: unknown; position?: unknown };
  if (typeof legend.id !== "string" || typeof legend.position !== "string") return undefined;
  if (!(LEGEND_POSITIONS as readonly string[]).includes(legend.position)) return undefined;
  return { id: legend.id, position: legend.position as LegendPosition };
}

/** Adds each `[...]` item on a statement inside a legend block. */
export function addLegendItems(legend: Legend, statement: string): void {
  for (const item of statement.match(/\[[^\]]*\]/g) ?? [])
    legend.items.push(parseProps(item.slice(1, -1)));
}

/** Keeps a `link` property that is a web or mail URL; Eraser-internal references are dropped. */
export function linkOf(props: Props): string | undefined {
  const link = props.link?.trim();
  return link && /^(https?:\/\/|mailto:)/i.test(link) ? link : undefined;
}

/** Breaks the source into statements: `{` and `}` become their own statements, commas inside groups separate nodes. */
export function statements(code: string): string[] {
  const out: string[] = [];
  for (const raw of code.split(/\r?\n/)) {
    let current = "";
    let quoted = false;
    let bracket = 0;
    for (const char of stripComment(raw)) {
      if (char === '"') quoted = !quoted;
      if (!quoted && char === "[") bracket++;
      if (!quoted && char === "]") bracket--;
      if (!quoted && bracket === 0 && (char === "{" || char === "}")) {
        if (current.trim()) out.push(current.trim());
        out.push(char);
        current = "";
      } else {
        current += char;
      }
    }
    if (current.trim()) out.push(current.trim());
  }
  return out;
}

const CONNECTOR = /\s(<-->|<--|-->|<>|--|>|<|-)\s/;

export interface Connector {
  startArrow: boolean;
  endArrow: boolean;
  dotted: boolean;
}

export function connectorStyle(token: string): Connector {
  switch (token) {
    case ">":
      return { startArrow: false, endArrow: true, dotted: false };
    case "<":
      return { startArrow: true, endArrow: false, dotted: false };
    case "<>":
      return { startArrow: true, endArrow: true, dotted: false };
    case "-":
      return { startArrow: false, endArrow: false, dotted: false };
    case "--":
      return { startArrow: false, endArrow: false, dotted: true };
    case "-->":
      return { startArrow: false, endArrow: true, dotted: true };
    case "<--":
      return { startArrow: true, endArrow: false, dotted: true };
    case "<-->":
      return { startArrow: true, endArrow: true, dotted: true };
    default:
      throw new Error(`unknown connector ${token}`);
  }
}

/**
 * Splits a connection statement into alternating name lists and connector
 * tokens, respecting quotes. Names are unquoted unless `keepQuotes` is set,
 * for syntaxes whose refs have their own quoted parts, such as `"a.b".id`.
 */
export function splitConnection(
  text: string,
  { keepQuotes = false }: { keepQuotes?: boolean } = {},
): { refs: string[][]; connectors: string[] } | null {
  const name = (part: string): string => (keepQuotes ? part.trim() : unquote(part));
  const refs: string[][] = [];
  const connectors: string[] = [];
  let rest = ` ${text} `;
  for (;;) {
    let quoted = false;
    let found: { index: number; token: string } | null = null;
    for (let i = 0; i < rest.length; i++) {
      if (rest[i] === '"') quoted = !quoted;
      if (quoted || rest[i] !== " ") continue;
      const match = CONNECTOR.exec(rest.slice(i));
      if (match && match.index === 0) {
        found = { index: i, token: match[1]! };
        break;
      }
    }
    if (!found) break;
    refs.push(splitOutsideQuotes(rest.slice(0, found.index), ",").map(name).filter(Boolean));
    connectors.push(found.token);
    rest = ` ${rest.slice(found.index + found.token.length + 2)} `;
  }
  if (connectors.length === 0) return null;
  refs.push(splitOutsideQuotes(rest, ",").map(name).filter(Boolean));
  return refs.every((list) => list.length > 0) ? { refs, connectors } : null;
}

/** Finds the `: label` part of a connection, ignoring colons inside quotes and props. */
export function splitLabel(text: string): { connection: string; label: string | undefined } {
  let quoted = false;
  let bracket = 0;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (char === '"') quoted = !quoted;
    if (quoted) continue;
    if (char === "[") bracket++;
    if (char === "]") bracket--;
    if (char === ":" && bracket === 0)
      return {
        connection: text.slice(0, i).trim(),
        label: unquote(text.slice(i + 1)) || undefined,
      };
  }
  return { connection: text.trim(), label: undefined };
}

export function slug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "node"
  );
}

interface NodeSpec {
  name: string;
  props: Props;
  group: boolean;
  parent: string | undefined;
}

export interface EraserDslOptions {
  kind: EraserDslKind;
  title?: string;
}

export function importEraserDsl(code: string, options: EraserDslOptions): Diagram {
  const nodes = new Map<string, NodeSpec>();
  const order: string[] = [];
  const connections: {
    from: string;
    to: string;
    style: Connector;
    label?: string;
    props: Props;
  }[] = [];
  let legend: Legend | null = null;
  const stack: string[] = [];
  let inLegend = 0;
  let title = options.title;
  let direction: "right" | "down" | "left" | "up" = options.kind === "flowchart" ? "down" : "right";
  let colorMode = "pastel";

  const define = (name: string, props: Props, group: boolean): void => {
    const existing = nodes.get(name);
    if (existing) {
      existing.props = { ...existing.props, ...props };
      existing.group ||= group;
      existing.parent ??= stack[stack.length - 1];
      return;
    }
    nodes.set(name, { name, props, group, parent: stack[stack.length - 1] });
    order.push(name);
  };

  const all = statements(code);
  for (let index = 0; index < all.length; index++) {
    const statement = all[index]!;
    if (statement === "}") {
      if (inLegend > 0) inLegend--;
      else stack.pop();
      continue;
    }
    if (statement === "{") continue;
    const opensGroup = all[index + 1] === "{";
    if (inLegend > 0) {
      if (legend) addLegendItems(legend, statement);
      continue;
    }
    const directive = /^(title|direction|colorMode|styleMode|typeface|notation)\s+(.+)$/.exec(
      statement,
    );
    if (directive && !opensGroup) {
      const value = directive[2]!.trim();
      if (directive[1] === "title") title = unquote(value);
      if (directive[1] === "direction" && ["right", "down", "left", "up"].includes(value)) {
        direction = value as typeof direction;
      }
      if (directive[1] === "colorMode") colorMode = value;
      continue;
    }
    if (/^legend\b/.test(statement) && opensGroup) {
      const opened = startLegend(statement);
      if (legend) legend.items.push(...opened.items);
      else legend = opened;
      inLegend++;
      index++;
      continue;
    }
    const { body, props } = splitTrailingProps(statement);
    if (opensGroup) {
      define(unquote(body), props, true);
      stack.push(unquote(body));
      index++;
      continue;
    }
    const { connection, label } = splitLabel(body);
    const parsed = splitConnection(connection);
    if (parsed) {
      for (const list of parsed.refs)
        for (const name of list) if (!nodes.has(name)) define(name, {}, false);
      for (let i = 0; i < parsed.connectors.length; i++) {
        const style = connectorStyle(parsed.connectors[i]!);
        const isLast = i === parsed.connectors.length - 1;
        for (const from of parsed.refs[i]!) {
          for (const to of parsed.refs[i + 1]!) {
            connections.push({ from, to, style, ...(isLast && label ? { label } : {}), props });
          }
        }
      }
      continue;
    }
    rejectForeignSyntax(statement, code);
    for (const part of splitOutsideQuotes(statement, ",")) {
      const item = splitTrailingProps(part);
      if (item.body) define(unquote(item.body), item.props, false);
    }
  }

  const ids = new Map<string, string>();
  const used = new Set<string>();
  for (const name of order) {
    let id = slug(name);
    for (let n = 2; used.has(id); n++) id = `${slug(name)}-${n}`;
    used.add(id);
    ids.set(name, id);
  }

  const elements: DiagramElement[] = [];
  for (const name of order) {
    const spec = nodes.get(name)!;
    const id = ids.get(name)!;
    const containerId = spec.parent ? ids.get(spec.parent) : undefined;
    const label = spec.props.label ?? name;
    const color = resolveColor(spec.props.color);
    const icon = spec.props.icon;
    const mode = spec.props.colorMode ?? colorMode;
    const link = linkOf(spec.props);
    const linked = link ? { link } : {};
    if (spec.group) {
      const group: GroupElement = {
        tag: "Group",
        id,
        ...(containerId ? { containerId } : {}),
        title: { text: label, ...(color ? { color } : {}), ...(icon ? { icon } : {}) },
        color: color ?? "#94A3B8",
        bgColor:
          mode === "outline"
            ? "transparent"
            : tint(color ?? "#94A3B8", mode === "bold" ? 0.82 : 0.93),
        borderStyle: "solid",
        ...linked,
      };
      elements.push(group);
      continue;
    }
    const isFlowchart = options.kind === "flowchart";
    if (!isFlowchart && icon) {
      elements.push({
        tag: "Icon",
        id,
        icon,
        ...(containerId ? { containerId } : {}),
        ...(color ? { color } : {}),
        texts: [{ text: label }],
        ...linked,
      });
      continue;
    }
    const requested = spec.props.shape?.toLowerCase();
    const shape = (SHAPES as readonly string[]).includes(requested ?? "")
      ? (requested as ShapeElement["shape"])
      : undefined;
    const stroke = color ?? "#64748B";
    const bold = mode === "bold";
    const node: ShapeElement = {
      tag: "Shape",
      id,
      ...(containerId ? { containerId } : {}),
      shape: shape ?? (isFlowchart ? "rectangle" : "rounded"),
      color: stroke,
      bgColor: mode === "outline" ? "transparent" : bold ? stroke : tint(stroke, 0.88),
      ...(icon ? { icon, iconColor: bold ? "#FFFFFF" : stroke } : {}),
      texts: [
        { text: label, fontSize: 13, fontWeight: 500, ...(bold ? { color: "#FFFFFF" } : {}) },
      ],
      ...(label.length > 22 ? { width: 170 } : {}),
      ...linked,
    };
    elements.push(node);
  }

  connections.forEach((connection, index) => {
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: `e${index + 1}`,
      from: ids.get(connection.from)!,
      to: ids.get(connection.to)!,
      ...(connection.label ? { label: connection.label } : {}),
      ...(resolveColor(connection.props.color)
        ? { color: resolveColor(connection.props.color) }
        : {}),
      lineStyle: connection.style.dotted ? "dashed" : "solid",
      lineWidth: 1.5,
      startArrowhead: connection.style.startArrow ? "triangle" : "none",
      endArrowhead: connection.style.endArrow ? "triangle" : "none",
    };
    elements.push(relationship);
  });

  let legendGroupId: string | undefined;
  if (legend && legend.items.length > 0) {
    const ids = legendIds(
      elements.map((element) => element.id),
      legend.items.length,
    );
    legendGroupId = ids.group;
    elements.push({
      tag: "Group",
      id: ids.group,
      title: "Legend",
      color: "#64748B",
      bgColor: "#FFFFFF",
      borderStyle: "solid",
    });
    legend.items.forEach((item, index) => {
      const color = resolveColor(item.color) ?? "#64748B";
      elements.push({
        tag: "Shape",
        id: ids.items[index]!,
        containerId: ids.group,
        shape: (SHAPES as readonly string[]).includes(item.shape ?? "")
          ? (item.shape as ShapeElement["shape"])
          : "pill",
        color,
        bgColor: tint(color, 0.88),
        ...(item.icon ? { icon: item.icon, iconColor: color } : {}),
        ...(item.connection
          ? { borderStyle: item.connection.includes("--") ? "dashed" : "solid" }
          : {}),
        texts: [{ text: item.label ?? "", fontSize: 12, fontWeight: 500 }],
      });
    });
  }

  return {
    ...(title ? { title } : {}),
    layout: { mode: "auto", direction },
    source: {
      tool: "eraser",
      syntax: options.kind,
      ...(legendGroupId && legend
        ? { legend: { id: legendGroupId, position: legend.position } }
        : {}),
    },
    elements,
  };
}
