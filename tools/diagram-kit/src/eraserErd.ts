import { resolveColor, tint } from "./colors.js";
import {
  type Legend,
  type Props,
  addLegendItems,
  connectorStyle,
  linkOf,
  rejectForeignSyntax,
  slug,
  splitConnection,
  splitLabel,
  splitTrailingProps,
  startLegend,
  statements,
  unquote,
} from "./eraserDsl.js";
import { placeLegend } from "./eraserLegend.js";
import { measureText } from "./fonts.js";
import { rankColumns } from "./rank.js";
import type { Diagram, DiagramElement, Port, RelationshipElement, ShapeElement } from "./schema.js";

/**
 * Converts Eraser's entity-relationship syntax into a fixed-layout diagram:
 * each entity is a header over one row per attribute, split into a name cell
 * and a type cell, and each relationship is a connector between attribute
 * rows (or entity headers) with its cardinality drawn at both ends. Entities
 * are placed in columns so foreign keys point right at what they reference.
 */

interface Attribute {
  name: string;
  type: string;
  meta: string;
}

interface Entity {
  name: string;
  id: string;
  props: Props;
  attributes: Attribute[];
}

interface Ref {
  entity: string;
  attribute?: string;
}

interface Relation {
  from: Ref;
  to: Ref;
  fromMany: boolean;
  toMany: boolean;
  dotted: boolean;
  label?: string;
  color?: string;
}

type Notation = "chen" | "crows-feet";

const HEADER_HEIGHT = 36;
const HEADER_FONT = 13;
const ROW_HEIGHT = 26;
const ROW_FONT = 12;
const CELL_PAD = 22;
const MIN_WIDTH = 170;
const COLUMN_GAP = 120;
const ENTITY_GAP = 44;
const DEFAULT_COLOR = "#64748B";

/** Splits on spaces outside quotes. */
function words(text: string): string[] {
  return text.match(/"[^"]*"|\S+/g) ?? [];
}

/** Reads `entity`, `entity.attribute`, or either part quoted. */
function parseRef(raw: string): Ref {
  const text = raw.trim();
  let entity: string;
  let rest: string;
  if (text.startsWith('"')) {
    const close = text.indexOf('"', 1);
    entity = close > 0 ? text.slice(1, close) : text.slice(1);
    rest = close > 0 ? text.slice(close + 1) : "";
  } else {
    const dot = text.indexOf(".");
    entity = dot >= 0 ? text.slice(0, dot) : text;
    rest = dot >= 0 ? text.slice(dot) : "";
  }
  const attribute = rest.startsWith(".") ? unquote(rest.slice(1)) : "";
  return attribute ? { entity: entity.trim(), attribute } : { entity: entity.trim() };
}

function parse(code: string): {
  title?: string;
  colorMode: string;
  notation: Notation;
  entities: Map<string, Entity>;
  relations: Relation[];
  legend: Legend | null;
} {
  const entities = new Map<string, Entity>();
  const relations: Relation[] = [];
  const usedIds = new Set<string>();
  let title: string | undefined;
  let colorMode = "pastel";
  let notation: Notation = "chen";
  let current: Entity | null = null;
  let legend: Legend | null = null;
  let inLegend = false;

  const entity = (name: string, props: Props = {}): Entity => {
    const existing = entities.get(name);
    if (existing) {
      existing.props = { ...existing.props, ...props };
      return existing;
    }
    let id = slug(name);
    for (let n = 2; usedIds.has(id); n++) id = `${slug(name)}-${n}`;
    usedIds.add(id);
    const created: Entity = { name, id, props, attributes: [] };
    entities.set(name, created);
    return created;
  };
  const attribute = (owner: Entity, name: string): void => {
    if (!owner.attributes.some((item) => item.name === name))
      owner.attributes.push({ name, type: "", meta: "" });
  };

  const all = statements(code);
  for (let index = 0; index < all.length; index++) {
    const statement = all[index]!;
    if (statement === "}") {
      current = null;
      inLegend = false;
      continue;
    }
    if (statement === "{") continue;
    const opensBlock = all[index + 1] === "{";
    if (inLegend) {
      if (legend) addLegendItems(legend, statement);
      continue;
    }
    if (opensBlock && /^legend\b/.test(statement)) {
      const opened = startLegend(statement);
      if (legend) legend.items.push(...opened.items);
      else legend = opened;
      inLegend = true;
      index++;
      continue;
    }
    if (current) {
      const [name, type, ...meta] = words(statement);
      if (!name) continue;
      const attributeName = unquote(name);
      const existing = current.attributes.find((item) => item.name === attributeName);
      const parsed = { name: attributeName, type: type ?? "", meta: meta.join(" ") };
      if (existing) Object.assign(existing, parsed);
      else current.attributes.push(parsed);
      continue;
    }
    const directive = /^(title|colorMode|styleMode|typeface|notation)\s+(.+)$/.exec(statement);
    if (directive && !opensBlock) {
      const value = directive[2]!.trim();
      if (directive[1] === "title") title = unquote(value);
      if (directive[1] === "colorMode") colorMode = value;
      if (directive[1] === "notation" && (value === "chen" || value === "crows-feet"))
        notation = value;
      continue;
    }
    const { body, props } = splitTrailingProps(statement);
    if (opensBlock) {
      current = entity(unquote(body), props);
      index++;
      continue;
    }
    // A property bracket may also come before the label: `a > b [color: green]: "label"`.
    const { connection: withProps, label } = splitLabel(body);
    const { body: connection, props: leading } = splitTrailingProps(withProps);
    const parsed = splitConnection(connection, { keepQuotes: true });
    if (parsed) {
      const refs = parsed.refs.map((list) => list.map(parseRef));
      for (const ref of refs.flat()) {
        const owner = entity(ref.entity);
        if (ref.attribute) attribute(owner, ref.attribute);
      }
      const color = resolveColor(props.color ?? leading.color);
      for (let i = 0; i < parsed.connectors.length; i++) {
        const style = connectorStyle(parsed.connectors[i]!);
        const isLast = i === parsed.connectors.length - 1;
        for (const from of refs[i]!) {
          for (const to of refs[i + 1]!) {
            relations.push({
              from,
              to,
              // `>` is many-to-one and `<` one-to-many: the arrow points at the "one" end.
              fromMany: style.endArrow,
              toMany: style.startArrow,
              dotted: style.dotted,
              ...(isLast && label ? { label } : {}),
              ...(color ? { color } : {}),
            });
          }
        }
      }
      continue;
    }
    rejectForeignSyntax(statement, code);
    if (body) entity(unquote(body), props);
  }
  return { title, colorMode, notation, entities, relations, legend };
}

function typeText(attribute: Attribute): string {
  const meta = attribute.meta.replace(/\b(pk|fk|uk)\b/gi, (key) => key.toUpperCase());
  return [attribute.type, meta].filter(Boolean).join(" ");
}

function isKey(attribute: Attribute): boolean {
  return /\bpk\b/i.test(attribute.meta);
}

interface Sized {
  entity: Entity;
  nameWidth: number;
  typeWidth: number;
  width: number;
  height: number;
  x: number;
  y: number;
  column: number;
}

export function importEraserErd(code: string, options: { title?: string } = {}): Diagram {
  const parsed = parse(code);
  const title = options.title ?? parsed.title;
  const entities = [...parsed.entities.values()];

  const sized = new Map<string, Sized>();
  for (const entity of entities) {
    const label = entity.props.label ?? entity.name;
    const iconSpace = entity.props.icon ? 28 : 0;
    const nameWidth =
      Math.max(
        0,
        ...entity.attributes.map((item) =>
          measureText(item.name, ROW_FONT, isKey(item) ? 600 : 400),
        ),
      ) + CELL_PAD;
    const typeWidth =
      Math.max(0, ...entity.attributes.map((item) => measureText(typeText(item), ROW_FONT, 400))) +
      CELL_PAD;
    const headerWidth = measureText(label, HEADER_FONT, 700) + iconSpace + 36;
    const width = Math.ceil(Math.max(MIN_WIDTH, headerWidth, nameWidth + typeWidth));
    sized.set(entity.name, {
      entity,
      nameWidth: Math.ceil(nameWidth),
      typeWidth: width - Math.ceil(nameWidth),
      width,
      height: HEADER_HEIGHT + entity.attributes.length * ROW_HEIGHT,
      x: 0,
      y: 0,
      column: 0,
    });
  }

  // Foreign keys sit left of what they reference: rank along many -> one.
  const rankEdges = parsed.relations.map((relation): [string, string] =>
    !relation.fromMany && relation.toMany
      ? [relation.to.entity, relation.from.entity]
      : [relation.from.entity, relation.to.entity],
  );
  const ranks = rankColumns(
    entities.map((entity) => entity.name),
    rankEdges,
  );
  const columnCount = Math.max(0, ...ranks.values()) + 1;
  const columns: Sized[][] = Array.from({ length: columnCount }, () => []);
  for (const entity of entities) {
    const item = sized.get(entity.name)!;
    item.column = ranks.get(entity.name)!;
    columns[item.column]!.push(item);
  }

  const top = title ? 70 : 24;
  let x = 40;
  for (const column of columns) {
    const width = Math.max(0, ...column.map((item) => item.width));
    for (const item of column) item.x = x + (width - item.width) / 2;
    x += width + COLUMN_GAP;
  }

  const rowY = (ref: Ref): number => {
    const item = sized.get(ref.entity)!;
    const index = ref.attribute
      ? item.entity.attributes.findIndex((attribute) => attribute.name === ref.attribute)
      : -1;
    return index < 0 ? HEADER_HEIGHT / 2 : HEADER_HEIGHT + (index + 0.5) * ROW_HEIGHT;
  };
  const stack = (column: Sized[], desired: Map<Sized, number>): void => {
    let floor = top;
    for (const item of column) {
      item.y = Math.max(floor, desired.get(item) ?? floor);
      floor = item.y + item.height + ENTITY_GAP;
    }
  };
  columns.forEach((column) => stack(column, new Map()));
  // Line each entity up with the rows its relationships reach in the columns
  // already placed, so connectors run as straight as the order allows.
  const align = (order: number[]): void => {
    for (const c of order) {
      const column = columns[c]!;
      const desired = new Map<Sized, number>();
      for (const item of column) {
        const targets: number[] = [];
        for (const relation of parsed.relations) {
          for (const [mine, other] of [
            [relation.from, relation.to],
            [relation.to, relation.from],
          ] as const) {
            if (mine.entity !== item.entity.name) continue;
            const peer = sized.get(other.entity)!;
            if (peer.column === c) continue;
            targets.push(peer.y + rowY(other) - rowY(mine));
          }
        }
        if (targets.length)
          desired.set(item, targets.reduce((sum, value) => sum + value, 0) / targets.length);
      }
      column.sort(
        (a, b) => (desired.get(a) ?? a.y) - (desired.get(b) ?? b.y) || a.y - b.y,
      );
      stack(column, desired);
    }
  };
  const indices = columns.map((_, index) => index);
  align(indices.slice(1));
  align(indices.slice(0, -1).reverse());
  const lowest = Math.min(...[...sized.values()].map((item) => item.y));
  for (const item of sized.values()) item.y += top - lowest;

  const elements: DiagramElement[] = [];
  if (title)
    elements.push({ tag: "Textbox", id: "title", text: title, x: 40, y: 24, fontSize: 20, fontWeight: 700 });

  // Attribute names that slug alike, such as `user_id` and `user-id`, still get their own cells.
  const cellIds = new Map<Entity, Map<string, string>>();
  for (const entity of entities) {
    const used = new Set<string>();
    const ids = new Map<string, string>();
    for (const { name } of entity.attributes) {
      let id = `${entity.id}/${slug(name)}`;
      for (let n = 2; used.has(id); n++) id = `${entity.id}/${slug(name)}-${n}`;
      used.add(id);
      ids.set(name, id);
    }
    cellIds.set(entity, ids);
  }
  const cellId = (entity: Entity, name: string): string => cellIds.get(entity)!.get(name)!;
  for (const item of sized.values()) {
    const { entity } = item;
    const color = resolveColor(entity.props.color) ?? DEFAULT_COLOR;
    const label = entity.props.label ?? entity.name;
    const mode = entity.props.colorMode ?? parsed.colorMode;
    const bold = mode === "bold";
    const outline = mode === "outline";
    const link = linkOf(entity.props);
    elements.push({
      tag: "Shape",
      id: entity.id,
      shape: "rectangle",
      x: item.x,
      y: item.y,
      width: item.width,
      height: HEADER_HEIGHT,
      color,
      bgColor: outline ? "transparent" : bold ? color : tint(color, 0.8),
      ...(entity.props.icon ? { icon: entity.props.icon, iconColor: bold ? "#FFFFFF" : color } : {}),
      texts: [
        { text: label, fontSize: HEADER_FONT, fontWeight: 700, ...(bold ? { color: "#FFFFFF" } : {}) },
      ],
      ...(link ? { link } : {}),
    });
    entity.attributes.forEach((attribute, index) => {
      const y = item.y + HEADER_HEIGHT + index * ROW_HEIGHT;
      const cell = (id: string, cellX: number, width: number, text: ShapeElement["texts"]): ShapeElement => ({
        tag: "Shape",
        id,
        shape: "rectangle",
        x: cellX,
        y,
        width,
        height: ROW_HEIGHT,
        color,
        bgColor: outline ? "transparent" : "#FFFFFF",
        borderWidth: 1,
        texts: text,
      });
      const id = cellId(entity, attribute.name);
      elements.push(
        cell(id, item.x, item.nameWidth, [
          {
            text: attribute.name,
            fontSize: ROW_FONT,
            fontWeight: isKey(attribute) ? 600 : 400,
            hAlign: "left",
          },
        ]),
        cell(`${id}:type`, item.x + item.nameWidth, item.typeWidth, [
          { text: typeText(attribute) || " ", fontSize: ROW_FONT, color: "#64748B", hAlign: "left" },
        ]),
      );
    });
  }

  const marker = (many: boolean, chen: string): string =>
    parsed.notation === "crows-feet" ? (many ? "many" : "one") : `text:${chen}`;
  parsed.relations.forEach((relation, index) => {
    const from = sized.get(relation.from.entity)!;
    const to = sized.get(relation.to.entity)!;
    // Leave and enter on the facing sides; entities in one column loop round the right.
    const fromSide: Port = to.column < from.column ? "left" : "right";
    const toSide: Port = to.column > from.column ? "left" : "right";
    const end = (ref: Ref, item: Sized, side: Port): string =>
      ref.attribute
        ? `${cellId(item.entity, ref.attribute)}${side === "right" ? ":type" : ""}`
        : item.entity.id;
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: `r${index + 1}`,
      from: end(relation.from, from, fromSide),
      to: end(relation.to, to, toSide),
      fromPort: fromSide,
      toPort: toSide,
      lineStyle: relation.dotted ? "dashed" : "solid",
      lineWidth: 1.5,
      startArrowhead: marker(relation.fromMany, relation.fromMany && relation.toMany ? "M" : relation.fromMany ? "N" : "1"),
      endArrowhead: marker(relation.toMany, relation.toMany ? "N" : "1"),
      ...(relation.color ? { color: relation.color } : {}),
      ...(relation.label ? { label: relation.label } : {}),
    };
    elements.push(relationship);
  });

  return {
    ...(title ? { title } : {}),
    layout: { mode: "fixed" },
    routing: { mode: "auto" },
    source: { tool: "eraser", syntax: "erd" },
    elements: parsed.legend
      ? placeLegend(elements, parsed.legend, { margin: { left: 40, top } })
      : elements,
  };
}
