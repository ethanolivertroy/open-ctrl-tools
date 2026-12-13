import { DISPLAY_WIDTH, MIN_SHOWN_WIDE } from "./check.js";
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
  splitOutsideQuotes,
  splitTrailingProps,
  startLegend,
  statements,
  unquote,
} from "./eraserDsl.js";
import { placeLegend } from "./eraserLegend.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import { rankColumns } from "./rank.js";
import type {
  Diagram,
  DiagramElement,
  GroupElement,
  Port,
  RelationshipElement,
  ShapeElement,
} from "./schema.js";

/**
 * Converts Eraser's BPMN syntax into a fixed-layout swimlane diagram. Pools
 * stack top to bottom with their lanes inside, flow objects (activities,
 * events, gateways) sit in columns ranked along the connections so the
 * process reads left to right, and connections are routed between them.
 * A row that would scale its labels under the too-wide floor folds onto
 * another row inside the same lanes, and the flow continues from the bottom
 * of the upper row into the left of the lower one.
 * An event with no incoming connection draws as a start event, one with no
 * outgoing connection as an end event (heavy outline), any other as an
 * intermediate event (double weight). Dotted connections are message flows
 * and get an open arrowhead.
 */

type FlowType = "activity" | "event" | "gateway";

interface FlowObject {
  name: string;
  id: string;
  props: Props;
  type: FlowType;
  lane: Lane;
  column: number;
  row: number;
}

interface Lane {
  id: string;
  name: string;
  props: Props;
  pool: Pool | null;
  objects: FlowObject[];
}

interface Pool {
  id: string;
  name: string;
  props: Props;
  lanes: Lane[];
  /** Holds flow objects written directly in the pool, outside any lane. */
  direct: Lane;
}

interface Connection {
  from: string;
  to: string;
  dotted: boolean;
  startArrow: boolean;
  endArrow: boolean;
  label?: string;
  color?: string;
}

const ACTIVITY_WIDTH = 140;
const ACTIVITY_FONT = 13;
const EVENT_SIZE = 40;
const GATEWAY_SIZE = 50;
const MARKER_LABEL_WIDTH = 100;
const MARKER_FONT = 12;
const STRIP = 40;
const ROW_PAD = 24;
const MIN_LANE_HEIGHT = 110;
const MIN_COLUMN_GAP = 56;
const CONTENT_PAD = 30;
const POOL_GAP = 30;
const LANE_TITLE_FONT = 14;
const DEFAULT_COLOR = "#64748B";

function flowType(value: string | undefined): FlowType {
  return value === "event" || value === "gateway" ? value : "activity";
}

function parse(code: string): {
  title?: string;
  colorMode: string;
  pools: Pool[];
  free: Lane;
  objects: Map<string, FlowObject>;
  connections: Connection[];
  legend: Legend | null;
} {
  const usedIds = new Set<string>();
  const uniqueId = (name: string): string => {
    let id = slug(name);
    for (let n = 2; usedIds.has(id); n++) id = `${slug(name)}-${n}`;
    usedIds.add(id);
    return id;
  };
  const free: Lane = { id: "", name: "", props: {}, pool: null, objects: [] };
  const pools: Pool[] = [];
  const objects = new Map<string, FlowObject>();
  const connections: Connection[] = [];
  const stack: (Pool | Lane)[] = [];
  let title: string | undefined;
  let colorMode = "pastel";
  let legend: Legend | null = null;
  let inLegend = false;

  const currentLane = (): Lane => {
    const top = stack[stack.length - 1];
    if (!top) return free;
    return "direct" in top ? top.direct : top;
  };
  const define = (name: string, props: Props, lane: Lane): void => {
    const existing = objects.get(name);
    if (existing) {
      existing.props = { ...existing.props, ...props };
      existing.type = flowType(existing.props.type);
      if (existing.lane === free && lane !== free) {
        free.objects.splice(free.objects.indexOf(existing), 1);
        existing.lane = lane;
        lane.objects.push(existing);
      }
      return;
    }
    const object: FlowObject = {
      name,
      id: uniqueId(name),
      props,
      type: flowType(props.type),
      lane,
      column: 0,
      row: 0,
    };
    objects.set(name, object);
    lane.objects.push(object);
  };

  const all = statements(code);
  for (let index = 0; index < all.length; index++) {
    const statement = all[index]!;
    if (statement === "}") {
      if (inLegend) inLegend = false;
      else stack.pop();
      continue;
    }
    if (statement === "{") continue;
    const opensBlock = all[index + 1] === "{";
    if (inLegend) {
      if (legend) addLegendItems(legend, statement);
      continue;
    }
    if (opensBlock && stack.length === 0 && /^legend\b/.test(statement)) {
      const opened = startLegend(statement);
      if (legend) legend.items.push(...opened.items);
      else legend = opened;
      inLegend = true;
      index++;
      continue;
    }
    const directive = /^(title|colorMode|styleMode|typeface)\s+(.+)$/.exec(statement);
    if (directive && !opensBlock) {
      if (directive[1] === "title") title = unquote(directive[2]!);
      if (directive[1] === "colorMode") colorMode = directive[2]!.trim();
      continue;
    }
    const { body, props } = splitTrailingProps(statement);
    if (opensBlock) {
      const name = unquote(body);
      const pool = stack[0] as Pool | undefined;
      if (!pool) {
        const created: Pool = {
          id: uniqueId(name),
          name,
          props,
          lanes: [],
          direct: { id: "", name: "", props: {}, pool: null, objects: [] },
        };
        created.direct.pool = created;
        created.direct.id = uniqueId(`${name} lane`);
        pools.push(created);
        stack.push(created);
      } else {
        // Lanes nested deeper than one level are flattened into the pool.
        const lane: Lane = { id: uniqueId(name), name, props, pool, objects: [] };
        pool.lanes.push(lane);
        stack.push(lane);
      }
      index++;
      continue;
    }
    const { connection, label } = splitLabel(body);
    const parsed = splitConnection(connection);
    if (parsed) {
      for (const name of parsed.refs.flat()) if (!objects.has(name)) define(name, {}, free);
      const color = resolveColor(props.color);
      for (let i = 0; i < parsed.connectors.length; i++) {
        const style = connectorStyle(parsed.connectors[i]!);
        const isLast = i === parsed.connectors.length - 1;
        for (const from of parsed.refs[i]!) {
          for (const to of parsed.refs[i + 1]!) {
            connections.push({
              from,
              to,
              ...style,
              ...(isLast && label ? { label } : {}),
              ...(color ? { color } : {}),
            });
          }
        }
      }
      continue;
    }
    rejectForeignSyntax(statement, code);
    for (const part of splitOutsideQuotes(statement, ",")) {
      const item = splitTrailingProps(part);
      if (item.body) define(unquote(item.body), item.props, currentLane());
    }
  }
  return { title, colorMode, pools, free, objects, connections, legend };
}

interface Footprint {
  width: number;
  /** Drawn shape. */
  shapeWidth: number;
  shapeHeight: number;
  /** Height of the text hung below a marker, 0 for an activity. */
  below: number;
}

function labelOf(object: FlowObject): string {
  return object.props.label ?? object.name;
}

function footprint(object: FlowObject): Footprint {
  const label = labelOf(object);
  if (object.type === "activity") {
    const iconSpace = object.props.icon ? 28 : 0;
    const lines = wrapText(label, ACTIVITY_FONT, 500, ACTIVITY_WIDTH - 24 - iconSpace).length;
    return {
      width: ACTIVITY_WIDTH,
      shapeWidth: ACTIVITY_WIDTH,
      shapeHeight: Math.max(56, Math.ceil(lines * lineHeight(ACTIVITY_FONT) + 26)),
      below: 0,
    };
  }
  const size = object.type === "event" ? EVENT_SIZE : GATEWAY_SIZE;
  const lines = wrapText(label, MARKER_FONT, 500, MARKER_LABEL_WIDTH).length;
  return {
    width: MARKER_LABEL_WIDTH,
    shapeWidth: size,
    shapeHeight: size,
    below: 6 + Math.ceil(lines * lineHeight(MARKER_FONT)),
  };
}

export function importEraserBpmn(code: string, options: { title?: string } = {}): Diagram {
  const parsed = parse(code);
  const title = options.title ?? parsed.title;
  const objects = [...parsed.objects.values()];
  const byName = parsed.objects;
  const sizes = new Map(objects.map((object) => [object, footprint(object)]));

  const ranks = rankColumns(
    objects.map((object) => object.name),
    parsed.connections.map((connection): [string, string] => [connection.from, connection.to]),
  );
  for (const object of objects) object.column = ranks.get(object.name)!;
  const columnCount = Math.max(0, ...objects.map((object) => object.column)) + 1;

  // Bands top to bottom: each pool's direct objects, then its lanes, then objects outside any pool.
  const bands: Lane[] = [];
  for (const pool of parsed.pools) {
    if (pool.lanes.length === 0 || pool.direct.objects.length > 0) bands.push(pool.direct);
    bands.push(...pool.lanes);
  }
  if (parsed.free.objects.length > 0) bands.push(parsed.free);

  // Rows inside a band: an object keeps its predecessor's row when that cell is free.
  const predecessors = new Map<string, string[]>();
  for (const connection of parsed.connections) {
    const list = predecessors.get(connection.to) ?? [];
    list.push(connection.from);
    predecessors.set(connection.to, list);
  }
  for (const band of bands) {
    const taken = new Set<string>();
    const ordered = [...band.objects].sort((a, b) => a.column - b.column);
    for (const object of ordered) {
      const previous = (predecessors.get(object.name) ?? [])
        .map((name) => byName.get(name)!)
        .find((other) => other.lane === band && other.column < object.column);
      let row = previous?.row ?? 0;
      while (taken.has(`${object.column}|${row}`)) row++;
      object.row = row;
      taken.add(`${object.column}|${row}`);
    }
  }

  const gaps = Array.from({ length: Math.max(0, columnCount - 1) }, () => MIN_COLUMN_GAP);
  for (const connection of parsed.connections) {
    if (!connection.label) continue;
    const a = byName.get(connection.from)!.column;
    const b = byName.get(connection.to)!.column;
    if (Math.abs(a - b) !== 1) continue;
    const gap = Math.min(a, b);
    gaps[gap] = Math.max(gaps[gap]!, measureText(connection.label, 12, 500) + 50);
  }
  const columnWidths = Array.from({ length: columnCount }, (_, column) =>
    Math.max(
      0,
      ...objects.filter((object) => object.column === column).map((object) => sizes.get(object)!.width),
    ),
  );
  const left = 40;
  const anyLanes = parsed.pools.some((pool) => pool.lanes.length > 0);
  const contentLeft = left + STRIP + (anyLanes ? STRIP : 0) + CONTENT_PAD;
  const poolWidth = (start: number, end: number): number => {
    let cursor = contentLeft;
    for (let column = start; column < end; column++) {
      cursor += columnWidths[column]!;
      if (column + 1 < end) cursor += gaps[column] ?? 0;
    }
    return cursor + CONTENT_PAD - left;
  };
  // Marker labels are the smallest text. The checker measures the padded bounds,
  // so the row budget leaves that pad on either side.
  const readableWidth = Math.floor((MARKER_FONT * DISPLAY_WIDTH) / MIN_SHOWN_WIDE);
  const boundsPad = 64;
  const fits = (start: number, end: number): boolean => poolWidth(start, end) + boundsPad <= readableWidth;
  const bandStarts: number[] = [0];
  if (columnCount > 1 && !fits(0, columnCount)) {
    let bestCut = -1;
    let bestMax = Infinity;
    for (let cut = 1; cut < columnCount; cut++) {
      if (!fits(0, cut) || !fits(cut, columnCount)) continue;
      const max = Math.max(poolWidth(0, cut), poolWidth(cut, columnCount));
      const closer =
        bestCut < 0 || Math.abs(cut - columnCount / 2) < Math.abs(bestCut - columnCount / 2);
      if (max < bestMax || (max === bestMax && closer)) {
        bestMax = max;
        bestCut = cut;
      }
    }
    if (bestCut > 0) bandStarts.push(bestCut);
    else {
      let start = 0;
      while (start < columnCount) {
        let end = start + 1;
        while (end < columnCount && fits(start, end + 1)) end++;
        start = end;
        if (start < columnCount) bandStarts.push(start);
      }
    }
  }
  const wrapOf = (column: number): number => {
    let wrap = 0;
    for (let index = 0; index < bandStarts.length; index++) if (bandStarts[index]! <= column) wrap = index;
    return wrap;
  };
  const columnCenters: number[][] = bandStarts.map((start, index) => {
    const end = bandStarts[index + 1] ?? columnCount;
    const centers: number[] = [];
    let cursor = contentLeft;
    for (let column = start; column < end; column++) {
      centers.push(cursor + columnWidths[column]! / 2);
      if (column + 1 < end) cursor += columnWidths[column]! + (gaps[column] ?? 0);
    }
    return centers;
  });
  const right =
    left +
    Math.max(
      0,
      ...bandStarts.map((start, index) => poolWidth(start, bandStarts[index + 1] ?? columnCount)),
    );

  const titleNeeds = (text: string, icon: boolean): number =>
    text ? measureText(text, LANE_TITLE_FONT, 600) + 24 + (icon ? 37 : 0) : 0;

  // Each row is as tall as its tallest object, centered on one line so straight runs stay straight.
  // A folded process stacks its later columns under the first row, inside the same lane.
  const WRAP_GAP = 28;
  const rowCenters = new Map<FlowObject, number>();
  const bandBoxes = new Map<Lane, { y: number; height: number }>();
  const placeBand = (band: Lane, top: number, minHeight: number): number => {
    const segments = bandStarts
      .map((start, wrap) => {
        const end = bandStarts[wrap + 1] ?? columnCount;
        return band.objects.filter((object) => object.column >= start && object.column < end);
      })
      .filter((members) => members.length > 0);
    const measured = segments.map((members) => {
      // A folded segment holds only some of the lane's rows; it stacks just those.
      const used = [...new Set(members.map((object) => object.row))].sort((a, b) => a - b);
      const rowOf = new Map(used.map((row, index) => [row, index]));
      const above = used.map(() => 0);
      const below = used.map(() => 0);
      for (const object of members) {
        const size = sizes.get(object)!;
        const row = rowOf.get(object.row)!;
        above[row] = Math.max(above[row]!, size.shapeHeight / 2);
        below[row] = Math.max(below[row]!, size.shapeHeight / 2 + size.below);
      }
      const centers = new Map<number, number>();
      let y = 0;
      used.forEach((laneRow, row) => {
        centers.set(laneRow, y + ROW_PAD + Math.max(above[row]!, 28));
        y += ROW_PAD * 2 + Math.max(above[row]!, 28) + Math.max(below[row]!, 28);
      });
      return { centers, height: y };
    });
    const content =
      measured.reduce((sum, segment) => sum + segment.height, 0) +
      Math.max(0, measured.length - 1) * WRAP_GAP;
    const height = Math.max(content, minHeight);
    const shift = measured.length === 1 ? (height - content) / 2 : 0;
    let cursor = top + shift;
    segments.forEach((members, index) => {
      const segment = measured[index]!;
      for (const object of members) rowCenters.set(object, cursor + segment.centers.get(object.row)!);
      cursor += segment.height + WRAP_GAP;
    });
    bandBoxes.set(band, { y: top, height });
    return height;
  };

  const elements: DiagramElement[] = [];
  if (title)
    elements.push({ tag: "Textbox", id: "title", text: title, x: left, y: 24, fontSize: 20, fontWeight: 700 });

  const colorOf = (props: Props, fallback: string): string => resolveColor(props.color) ?? fallback;
  const withLink = (props: Props): { link?: string } => {
    const link = linkOf(props);
    return link ? { link } : {};
  };
  const outline = parsed.colorMode === "outline";
  const bold = parsed.colorMode === "bold";
  const contentTop = title ? 70 : 24;
  let top = contentTop;
  for (const pool of parsed.pools) {
    const poolColor = colorOf(pool.props, DEFAULT_COLOR);
    const poolLabel = pool.props.label ?? pool.name;
    const poolBands = bands.filter((band) => band.pool === pool);
    const poolTop = top;
    poolBands.forEach((band) => {
      const laneTitle = band === pool.direct ? "" : (band.props.label ?? band.name);
      top += placeBand(
        band,
        top,
        Math.max(MIN_LANE_HEIGHT, titleNeeds(laneTitle, Boolean(band.props.icon))),
      );
    });
    // A pool title longer than its lanes are tall grows the last lane.
    const shortfall = titleNeeds(poolLabel, Boolean(pool.props.icon)) - (top - poolTop);
    if (shortfall > 0) {
      const last = poolBands[poolBands.length - 1]!;
      const box = bandBoxes.get(last)!;
      top = box.y + placeBand(last, box.y, box.height + shortfall);
    }
    const hasLanes = pool.lanes.length > 0;
    const poolGroup: GroupElement = {
      tag: "Group",
      id: pool.id,
      x: left,
      y: poolTop,
      width: right - left,
      height: top - poolTop,
      title: { text: poolLabel, ...(bold ? { color: "#FFFFFF" } : {}) },
      titleStyle: "lane",
      color: poolColor,
      bgColor: outline ? "transparent" : hasLanes ? "#FFFFFF" : tint(poolColor, 0.96),
      titleBgColor: outline ? "transparent" : bold ? poolColor : tint(poolColor, 0.8),
      borderStyle: "solid",
      ...(pool.props.icon ? { icon: pool.props.icon } : {}),
      ...withLink(pool.props),
    };
    elements.push(poolGroup);
    if (hasLanes) {
      for (const band of poolBands) {
        const laneColor = colorOf(band.props, poolColor);
        const box = bandBoxes.get(band)!;
        const label = band === pool.direct ? "" : (band.props.label ?? band.name);
        elements.push({
          tag: "Group",
          id: band.id,
          containerId: pool.id,
          x: left + STRIP,
          y: box.y,
          width: right - left - STRIP,
          height: box.height,
          ...(label ? { title: { text: label, ...(bold ? { color: "#FFFFFF" } : {}) } } : {}),
          titleStyle: "lane",
          color: laneColor,
          bgColor: outline ? "transparent" : tint(laneColor, 0.96),
          titleBgColor: outline ? "transparent" : bold ? laneColor : tint(laneColor, 0.86),
          borderStyle: "solid",
          ...(band.props.icon ? { icon: band.props.icon } : {}),
          ...withLink(band.props),
        });
      }
    }
    top += POOL_GAP;
  }
  if (parsed.free.objects.length > 0) placeBand(parsed.free, top, 0);

  const containerOf = (lane: Lane): string | undefined => {
    if (!lane.pool) return undefined;
    return lane === lane.pool.direct && lane.pool.lanes.length === 0 ? lane.pool.id : lane.id;
  };
  const colorFor = (object: FlowObject): string => {
    const lane = object.lane;
    const fallback = lane.pool
      ? colorOf(lane.props, colorOf(lane.pool.props, DEFAULT_COLOR))
      : DEFAULT_COLOR;
    return colorOf(object.props, fallback);
  };
  const incoming = new Set(parsed.connections.map((connection) => connection.to));
  const outgoing = new Set(parsed.connections.map((connection) => connection.from));
  for (const object of objects) {
    const size = sizes.get(object)!;
    const color = colorFor(object);
    const wrap = wrapOf(object.column);
    const cx = columnCenters[wrap]![object.column - bandStarts[wrap]!]!;
    const cy = rowCenters.get(object)!;
    const containerId = containerOf(object.lane);
    const mode = object.props.colorMode ?? parsed.colorMode;
    const fill = mode === "outline" ? "transparent" : mode === "bold" ? color : tint(color, 0.88);
    const textColor = mode === "bold" && object.type === "activity" ? { color: "#FFFFFF" } : {};
    const link = linkOf(object.props);
    const common = {
      tag: "Shape" as const,
      id: object.id,
      ...(containerId ? { containerId } : {}),
      x: cx - size.shapeWidth / 2,
      y: cy - size.shapeHeight / 2,
      width: size.shapeWidth,
      height: size.shapeHeight,
      color,
      bgColor: fill,
      ...(object.props.icon
        ? { icon: object.props.icon, iconColor: mode === "bold" ? "#FFFFFF" : color }
        : {}),
      ...(link ? { link } : {}),
    };
    let shape: ShapeElement;
    if (object.type === "activity") {
      shape = {
        ...common,
        shape: "rounded",
        texts: [{ text: labelOf(object), fontSize: ACTIVITY_FONT, fontWeight: 500, ...textColor }],
      };
    } else {
      const borderWidth =
        object.type === "gateway"
          ? 1.5
          : !incoming.has(object.name)
            ? 1.5
            : !outgoing.has(object.name)
              ? 3.5
              : 2.5;
      shape = {
        ...common,
        shape: object.type === "event" ? "oval" : "diamond",
        borderWidth,
        textPosition: "below",
        labelWidth: MARKER_LABEL_WIDTH,
        texts: [{ text: labelOf(object), fontSize: MARKER_FONT, fontWeight: 500 }],
      };
    }
    elements.push(shape);
  }

  parsed.connections.forEach((connection, index) => {
    const from = byName.get(connection.from)!;
    const to = byName.get(connection.to)!;
    let fromPort: Port = "auto";
    let toPort: Port = "auto";
    const fromWrap = wrapOf(from.column);
    const toWrap = wrapOf(to.column);
    if (toWrap !== fromWrap) {
      fromPort = toWrap > fromWrap ? "bottom" : "top";
      toPort = toWrap > fromWrap ? "left" : "right";
    } else if (to.column > from.column) {
      fromPort = "right";
      toPort = "left";
    } else if (to.column === from.column && from !== to) {
      const down = rowCenters.get(to)! > rowCenters.get(from)!;
      fromPort = down ? "bottom" : "top";
      toPort = down ? "top" : "bottom";
    }
    const head = connection.dotted ? "open" : "triangle";
    const relationship: RelationshipElement = {
      tag: "Relationship",
      id: `f${index + 1}`,
      from: from.id,
      to: to.id,
      fromPort,
      toPort,
      lineStyle: connection.dotted ? "dashed" : "solid",
      lineWidth: 1.5,
      startArrowhead: connection.startArrow ? head : "none",
      endArrowhead: connection.endArrow ? head : "none",
      ...(connection.color ? { color: connection.color } : {}),
      ...(connection.label ? { label: connection.label } : {}),
    };
    elements.push(relationship);
  });

  return {
    ...(title ? { title } : {}),
    layout: { mode: "fixed" },
    routing: { mode: "auto" },
    source: { tool: "eraser", syntax: "bpmn" },
    elements: parsed.legend
      ? placeLegend(elements, parsed.legend, { margin: { left, top: contentTop } })
      : elements,
  };
}
