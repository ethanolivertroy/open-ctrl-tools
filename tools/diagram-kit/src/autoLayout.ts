import { createRequire } from "node:module";

import type {
  ELK,
  ELKConstructorArguments,
  ElkExtendedEdge,
  ElkNode,
  ElkPort,
} from "elkjs/lib/elk-api.js";

import { DISPLAY_HEIGHT, DISPLAY_WIDTH, MIN_SHOWN_TEXT, MIN_SHOWN_WIDE } from "./check.js";
import { legendAnchorOf } from "./eraserDsl.js";
import { extentWithAutoLegend, pinAutoLegend } from "./eraserLegend.js";
import { diagramWithoutHostedTags, isHostedTag, placeHostedTags } from "./hosts.js";
import { lineHeight, measureText } from "./fonts.js";
import { inflate, segmentCrossesBox } from "./geometry.js";
import {
  GROUP_PADDING,
  type GroupInsets,
  type LaidOutNode,
  type Theme,
  groupInsets,
  hangsLabel,
  measureNode,
} from "./measure.js";
import type {
  Diagram,
  DiagramElement,
  DividerElement,
  NodeElement,
  RelationshipElement,
  Side,
} from "./schema.js";

const require = createRequire(import.meta.url);
const ElkConstructor = require("elkjs/lib/elk.bundled.js") as new (
  args?: ELKConstructorArguments,
) => ELK;

const NODE_PAD_X = 10;
const NODE_PAD_Y = 4;
/** Width over height that a wrapped layout aims for, close to a 16:9 slide once labels are added. */
const WRAP_ASPECT_RATIO = 1.8;

const ALL_SIDES: Side[] = ["left", "right", "top", "bottom"];
const ELK_SIDES: Record<Side, string> = {
  left: "WEST",
  right: "EAST",
  top: "NORTH",
  bottom: "SOUTH",
};

export function needsAutoPlacement(diagram: Diagram): boolean {
  if (diagram.layout?.mode === "auto") return true;
  if (diagram.layout?.mode === "fixed") return false;
  const containers = new Set(
    diagram.elements.flatMap((element) =>
      element.tag !== "Relationship" && element.containerId ? [element.containerId] : [],
    ),
  );
  // A group with no size fits around its children, so it needs no position of its own.
  const fits = (element: NodeElement) =>
    element.tag === "Group" &&
    element.width === undefined &&
    element.height === undefined &&
    containers.has(element.id);
  return diagram.elements.some(
    (element) =>
      element.tag !== "Relationship" &&
      element.tag !== "Divider" &&
      !isHostedTag(element) &&
      (element.x === undefined || element.y === undefined) &&
      !fits(element),
  );
}

type PlacedElement = Exclude<NodeElement, DividerElement>;

interface LeafInfo {
  element: PlacedElement;
  measured: LaidOutNode;
  width: number;
  height: number;
  /** Offset of the element's own (x, y) inside its ELK node. */
  offsetX: number;
  offsetY: number;
}

type Frame = { x: number; y: number; width: number; height: number };

/** How far a route may run past the nodes before it counts as looping around them. */
const WRAP_ESCAPE = 40;
/** A wrap route needs a gap at least this wide to sit between the two nodes. */
const MIN_GUTTER = 16;
/** How far a rewritten gutter stays off every node it does not connect. */
const GUTTER_CLEARANCE = 4;

function boxGap(a: Frame, b: Frame, axis: "x" | "y"): number | null {
  const start = axis === "x" ? a.x : a.y;
  const end = start + (axis === "x" ? a.width : a.height);
  const otherStart = axis === "x" ? b.x : b.y;
  const otherEnd = otherStart + (axis === "x" ? b.width : b.height);
  if (end <= otherStart) return otherStart - end;
  if (otherEnd <= start) return start - otherEnd;
  return null;
}

/**
 * A route through the narrow gap between two nodes. `axis` is the gap: `"x"`
 * is a vertical run between side-by-side columns, `"y"` a horizontal run
 * between stacked rows. `gutter` is the coordinate of that run.
 */
function gutterRoute(from: Frame, to: Frame, axis: "x" | "y", gutter: number): [number, number][] {
  if (axis === "x") {
    const fromIsLeft = from.x + from.width / 2 <= to.x + to.width / 2;
    const sy = from.y + from.height / 2;
    const ty = to.y + to.height / 2;
    return [
      [fromIsLeft ? from.x + from.width : from.x, sy],
      [gutter, sy],
      [gutter, ty],
      [fromIsLeft ? to.x : to.x + to.width, ty],
    ];
  }
  const fromIsAbove = from.y + from.height / 2 <= to.y + to.height / 2;
  const sx = from.x + from.width / 2;
  const tx = to.x + to.width / 2;
  return [
    [sx, fromIsAbove ? from.y + from.height : from.y],
    [sx, gutter],
    [tx, gutter],
    [tx, fromIsAbove ? to.y : to.y + to.height],
  ];
}

/** The open interval between two nodes on `axis`, or null when they overlap there. */
function gapInterval(from: Frame, to: Frame, axis: "x" | "y"): { low: number; high: number } | null {
  const fromIsFirst =
    axis === "x"
      ? from.x + from.width / 2 <= to.x + to.width / 2
      : from.y + from.height / 2 <= to.y + to.height / 2;
  const near =
    axis === "x"
      ? fromIsFirst
        ? from.x + from.width
        : to.x + to.width
      : fromIsFirst
        ? from.y + from.height
        : to.y + to.height;
  const far = axis === "x" ? (fromIsFirst ? to.x : from.x) : fromIsFirst ? to.y : from.y;
  const low = Math.min(near, far);
  const high = Math.max(near, far);
  if (high - low < MIN_GUTTER) return null;
  return { low, high };
}

function containsFrame(frame: Frame, inner: Frame): boolean {
  return (
    inner.x >= frame.x - 1 &&
    inner.y >= frame.y - 1 &&
    inner.x + inner.width <= frame.x + frame.width + 1 &&
    inner.y + inner.height <= frame.y + frame.height + 1
  );
}

/** A container around both ends. Its frame is not an obstacle for the route inside it. */
function coversBoth(frame: Frame, a: Frame, b: Frame): boolean {
  return containsFrame(frame, a) && containsFrame(frame, b);
}

/**
 * A container around only one end. The stub has to cross its padding to reach
 * the gutter, so the frame is not an obstacle. Nodes inside it, and its title
 * strip, still are.
 */
function holdsOne(frame: Frame, a: Frame, b: Frame): boolean {
  return containsFrame(frame, a) !== containsFrame(frame, b);
}

function routeHits(
  points: readonly [number, number][],
  positions: Map<string, Frame>,
  titles: readonly Frame[],
  from: Frame,
  to: Frame,
  skip: ReadonlySet<string>,
): boolean {
  for (let index = 1; index < points.length; index++) {
    const start = { x: points[index - 1]![0], y: points[index - 1]![1] };
    const end = { x: points[index]![0], y: points[index]![1] };
    for (const [id, frame] of positions) {
      if (skip.has(id) || coversBoth(frame, from, to) || holdsOne(frame, from, to)) continue;
      if (segmentCrossesBox(start, end, inflate(frame, GUTTER_CLEARANCE))) return true;
    }
    for (const title of titles) {
      if (segmentCrossesBox(start, end, inflate(title, GUTTER_CLEARANCE))) return true;
    }
  }
  return false;
}

/**
 * The same gutter route, shifted until its run sits in a part of the gap that
 * no other node occupies. A wider sibling in the column or row can reach past
 * the midpoint of the two ends.
 */
function clearGutterRoute(
  from: Frame,
  to: Frame,
  axis: "x" | "y",
  positions: Map<string, Frame>,
  titles: readonly Frame[],
  skip: ReadonlySet<string>,
  shift: number,
): [number, number][] | null {
  const gap = gapInterval(from, to, axis);
  if (!gap) return null;
  const low = gap.low + GUTTER_CLEARANCE;
  const high = gap.high - GUTTER_CLEARANCE;
  if (high - low < 4) return null;
  const mid = (gap.low + gap.high) / 2 + shift;
  const candidates = [mid];
  for (let delta = 4; delta <= high - low; delta += 4) {
    candidates.push(mid + delta, mid - delta);
  }
  for (const gutter of candidates) {
    if (gutter < low || gutter > high) continue;
    const points = gutterRoute(from, to, axis, gutter);
    if (!routeHits(points, positions, titles, from, to, skip)) return points;
  }
  return null;
}

/**
 * ELK's column and row wrapping sends the connector that jumps to the next
 * column or row the long way around the diagram. That loop is redrawn through
 * the narrow gap between its two nodes. `titles` are the group title strips,
 * which the new route must not cross.
 */
export function tameWrapRoutes(
  routes: Map<string, { points: [number, number][] }>,
  connectors: { relationship: RelationshipElement }[],
  positions: Map<string, Frame>,
  titles: readonly Frame[],
): void {
  const frames = [...positions.values()];
  if (frames.length === 0) return;
  const allLeft = Math.min(...frames.map((frame) => frame.x));
  const allTop = Math.min(...frames.map((frame) => frame.y));
  const allRight = Math.max(...frames.map((frame) => frame.x + frame.width));
  const allBottom = Math.max(...frames.map((frame) => frame.y + frame.height));
  const used = new Map<string, number>();
  for (const { relationship } of connectors) {
    const route = routes.get(relationship.id);
    const from = positions.get(relationship.from);
    const to = positions.get(relationship.to);
    if (!route || !from || !to) continue;
    const xs = route.points.map((point) => point[0]);
    const ys = route.points.map((point) => point[1]);
    const escapes =
      Math.min(...ys) < allTop - WRAP_ESCAPE ||
      Math.max(...ys) > allBottom + WRAP_ESCAPE ||
      Math.min(...xs) < allLeft - WRAP_ESCAPE ||
      Math.max(...xs) > allRight + WRAP_ESCAPE;
    if (!escapes) continue;
    const xGap = boxGap(from, to, "x");
    const yGap = boxGap(from, to, "y");
    const axis: "x" | "y" | null =
      xGap !== null && (yGap === null || xGap <= yGap) ? "x" : yGap !== null ? "y" : null;
    if (axis === null) continue;
    const gap = gapInterval(from, to, axis);
    if (!gap) continue;
    const key = `${axis}:${Math.round((gap.low + gap.high) / 2)}`;
    const slot = used.get(key) ?? 0;
    const shift = slot === 0 ? 0 : (slot % 2 === 0 ? 1 : -1) * Math.ceil(slot / 2) * 8;
    const points = clearGutterRoute(
      from,
      to,
      axis,
      positions,
      titles,
      new Set([relationship.from, relationship.to]),
      shift,
    );
    if (!points) continue;
    used.set(key, slot + 1);
    route.points = points;
  }
}

/**
 * The drawn bounds, including a label that hangs outside its icon or shape.
 * The ELK frame already contains that label; the shape's own box does not,
 * and a legend aligned to the box would cover the label.
 */
function visualBounds(
  positions: Map<string, Frame>,
  leaves: Map<string, LeafInfo>,
): { left: number; top: number; right: number; bottom: number } {
  const bounds = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const [id, frame] of positions) {
    const leaf = leaves.get(id);
    const drawn = leaf?.measured.bbox;
    const x = leaf && drawn ? frame.x + leaf.offsetX + drawn.x : frame.x;
    const y = leaf && drawn ? frame.y + leaf.offsetY + drawn.y : frame.y;
    const width = drawn ? drawn.width : frame.width;
    const height = drawn ? drawn.height : frame.height;
    bounds.left = Math.min(bounds.left, x);
    bounds.top = Math.min(bounds.top, y);
    bounds.right = Math.max(bounds.right, x + width);
    bounds.bottom = Math.max(bounds.bottom, y + height);
  }
  return bounds;
}

function defaultSides(direction: string): [Side, Side] {
  switch (direction) {
    case "down":
      return ["bottom", "top"];
    case "left":
      return ["left", "right"];
    case "up":
      return ["top", "bottom"];
    default:
      return ["right", "left"];
  }
}

function ancestors(id: string, parentOf: Map<string, string | undefined>): Set<string> {
  const out = new Set<string>();
  let current = parentOf.get(id);
  while (current && !out.has(current)) {
    out.add(current);
    current = parentOf.get(current);
  }
  return out;
}

interface LaneBand {
  /** The group around these lanes, such as a BPMN pool, if they sit in one. */
  pool?: PlacedElement;
  lanes: PlacedElement[];
}

/**
 * Lanes to lay out as stacked rows: every top-level node is a lane, or a pool
 * holding only lanes, and no lane nests a group of its own. Lanes read as
 * rows, so this only applies when the flow runs left or right.
 */
function laneBands(
  direction: string,
  childrenOf: Map<string | undefined, PlacedElement[]>,
): LaneBand[] | null {
  if (direction !== "right" && direction !== "left") return null;
  const kids = (element: PlacedElement) => childrenOf.get(element.id) ?? [];
  const isLane = (element: PlacedElement) =>
    element.tag === "Group" &&
    element.titleStyle === "lane" &&
    kids(element).every((child) => kids(child).length === 0);
  const bands: LaneBand[] = [];
  for (const element of childrenOf.get(undefined) ?? []) {
    if (isLane(element)) bands.push({ lanes: [element] });
    else if (element.tag === "Group" && kids(element).length > 0 && kids(element).every(isLane))
      bands.push({ pool: element, lanes: kids(element) });
    else return null;
  }
  return bands.reduce((count, band) => count + band.lanes.length, 0) >= 2 ? bands : null;
}

/**
 * Computes coordinates with ELK's layered algorithm. Groups become compound
 * nodes, icons and shapes with their text below get fixed ports at the shape's
 * mid-height so connectors meet the shape rather than its label block, and
 * edge routes and label positions come back as stored points so the renderer
 * keeps them.
 */
export async function autoPlace(source: Diagram, theme: Theme): Promise<Diagram> {
  // A control tag bound with hostId is positioned from its host after the graph
  // is placed, so it does not become a node of its own and it keeps its offset.
  const diagram: Diagram = {
    ...source,
    elements: [...diagramWithoutHostedTags(source.elements)],
  };
  const direction = diagram.layout?.direction ?? "right";
  const elkDirection = { right: "RIGHT", down: "DOWN", left: "LEFT", up: "UP" }[direction];
  const nodeElements = diagram.elements.filter(
    (element): element is PlacedElement =>
      element.tag !== "Relationship" && element.tag !== "Divider",
  );
  const ids = new Set(nodeElements.map((element) => element.id));
  // ELK only nests inside compound nodes, so a container must be a group, and a
  // containment cycle would make ELK reference a node that never gets built.
  const groupIds = new Set(
    nodeElements.filter((element) => element.tag === "Group").map((element) => element.id),
  );
  const parentOf = new Map<string, string | undefined>(
    nodeElements.map((element) => [
      element.id,
      element.containerId && groupIds.has(element.containerId) && element.containerId !== element.id
        ? element.containerId
        : undefined,
    ]),
  );
  for (const element of nodeElements) {
    const seen = new Set([element.id]);
    for (let current = parentOf.get(element.id); current; current = parentOf.get(current)) {
      if (seen.has(current)) {
        parentOf.set(element.id, undefined);
        break;
      }
      seen.add(current);
    }
  }
  const childrenOf = new Map<string | undefined, PlacedElement[]>();
  for (const element of nodeElements) {
    const parent = parentOf.get(element.id);
    const list = childrenOf.get(parent) ?? [];
    list.push(element);
    childrenOf.set(parent, list);
  }

  const leaves = new Map<string, LeafInfo>();
  const groupHeader = new Map<string, GroupInsets>();
  /** Each group's title box, measured with the group's corner at the origin. */
  const groupTitle = new Map<string, { box: Frame; lane: boolean }>();
  let smallestText = Infinity;
  for (const element of nodeElements) {
    const atOrigin: PlacedElement = { ...element, x: 0, y: 0 };
    const measured = measureNode(atOrigin, theme, undefined);
    for (const line of measured.kind === "group"
      ? measured.titleLines
      : measured.kind === "divider"
        ? []
        : measured.lines)
      smallestText = Math.min(smallestText, line.fontSize);
    if (element.tag === "Group") {
      // A lane without a height keeps its title on one line and grows to fit it.
      const header = measureNode(
        { ...element, x: 0, y: 0, height: element.height ?? 100_000 },
        theme,
        undefined,
      );
      if (header.kind === "group") {
        groupHeader.set(element.id, groupInsets(header));
        if (header.titleBox) {
          groupTitle.set(element.id, {
            box: header.titleBox,
            lane: element.titleStyle === "lane",
          });
        }
      }
      if ((childrenOf.get(element.id) ?? []).length > 0) continue;
    }
    const bbox = measured.bbox;
    leaves.set(element.id, {
      element,
      measured,
      width: bbox.width + NODE_PAD_X * 2,
      height: bbox.height + NODE_PAD_Y * 2,
      offsetX: -bbox.x + NODE_PAD_X,
      offsetY: -bbox.y + NODE_PAD_Y,
    });
  }
  for (const element of diagram.elements) {
    if (element.tag !== "Relationship" || !element.label) continue;
    const fontSize =
      { small: 12, medium: 14, large: 16 }[element.textSize ?? "small"] * theme.fontScale;
    smallestText = Math.min(smallestText, fontSize);
  }

  // Each connector end on a node with a label below gets its own port. Ends that share
  // a side sit side by side around the shape's midline, in `portOrder` (ids of the
  // `${relationship}|from` or `|to` ends), so ELK never merges them into one line.
  let portOrder = new Map<string, string[]>();
  const sideKey = (id: string, side: Side): string => `${id}|${side}`;
  const portId = (id: string, side: Side, end: string): string => {
    const index = portOrder.get(sideKey(id, side))?.indexOf(end) ?? -1;
    return `${id}::${side}::${Math.max(0, index)}`;
  };
  const ports = (info: LeafInfo): ElkPort[] | undefined => {
    if (!hangsLabel(info.measured)) return undefined;
    const box = info.measured.box;
    const midY = info.offsetY + box.y + box.height / 2;
    const midX = info.offsetX + box.x + box.width / 2;
    return ALL_SIDES.flatMap((side) => {
      const count = Math.max(1, portOrder.get(sideKey(info.element.id, side))?.length ?? 0);
      const vertical = side === "left" || side === "right";
      const span = vertical ? box.height : box.width;
      const spacing = Math.min(12, (span * 0.7) / Math.max(1, count - 1));
      return Array.from({ length: count }, (_, index): ElkPort => {
        const offset = (index - (count - 1) / 2) * spacing;
        return {
          id: `${info.element.id}::${side}::${index}`,
          x: vertical ? (side === "left" ? 0 : info.width) : midX + offset,
          y: vertical ? midY + offset : side === "top" ? 0 : info.height,
          width: 0,
          height: 0,
          layoutOptions: { "elk.port.side": ELK_SIDES[side] },
        };
      });
    });
  };

  const build = (element: PlacedElement): ElkNode => {
    const leaf = leaves.get(element.id);
    if (leaf) {
      const nodePorts = ports(leaf);
      return {
        id: element.id,
        width: leaf.width,
        height: leaf.height,
        ...(nodePorts
          ? {
              ports: nodePorts,
              layoutOptions: { "elk.portConstraints": "FIXED_POS" },
            }
          : {}),
      };
    }
    const header = groupHeader.get(element.id);
    const side = GROUP_PADDING;
    return {
      id: element.id,
      layoutOptions: {
        "elk.padding": `[top=${header?.top ?? 20},left=${header?.left ?? side},bottom=${side},right=${side}]`,
        // The title was measured at the group's own width, or a lane's height; a smaller
        // frame would wrap it onto more lines and push it into the children.
        "elk.nodeSize.constraints": "MINIMUM_SIZE",
        "elk.nodeSize.minimum": `(${header?.minWidth ?? 0}, ${header?.minHeight ?? 0})`,
        "elk.contentAlignment": "V_TOP H_CENTER",
      },
      children: (childrenOf.get(element.id) ?? []).map(build),
    };
  };

  const [defaultFrom, defaultTo] = defaultSides(direction);
  const relationships = diagram.elements.filter(
    (element): element is RelationshipElement => element.tag === "Relationship",
  );
  const connectors: {
    relationship: RelationshipElement;
    fromSide: Side;
    toSide: Side;
    labels: ElkExtendedEdge["labels"];
  }[] = [];
  for (const relationship of relationships) {
    if (
      !ids.has(relationship.from) ||
      !ids.has(relationship.to) ||
      relationship.from === relationship.to
    )
      continue;
    if (
      ancestors(relationship.from, parentOf).has(relationship.to) ||
      ancestors(relationship.to, parentOf).has(relationship.from)
    ) {
      continue;
    }
    const fromSide =
      relationship.fromPort && relationship.fromPort !== "auto"
        ? relationship.fromPort
        : defaultFrom;
    const toSide =
      relationship.toPort && relationship.toPort !== "auto" ? relationship.toPort : defaultTo;
    const labels = relationship.label
      ? (() => {
          const fontSize =
            { small: 12, medium: 14, large: 16 }[relationship.textSize ?? "small"] *
            theme.fontScale;
          const lines = relationship.label.split("\n");
          return [
            {
              id: `${relationship.id}::label`,
              text: relationship.label,
              width: Math.max(...lines.map((line) => measureText(line, fontSize, 500))) + 10,
              height: lines.length * lineHeight(fontSize) + 4,
            },
          ];
        })()
      : undefined;
    connectors.push({ relationship, fromSide, toSide, labels });
  }
  // Stacked lanes get one flat pass over their tasks, so a task's column follows the flow
  // across lanes; each lane then takes its own row.
  const legendAnchor = legendAnchorOf(diagram.source);
  if (legendAnchor) {
    for (const [parent, children] of childrenOf) {
      const next = children.filter((child) => child.id !== legendAnchor.id);
      if (next.length !== children.length) childrenOf.set(parent, next);
    }
  }
  const bands = laneBands(direction, childrenOf);
  const topLevel = bands
    ? bands.flatMap((band) => band.lanes.flatMap((lane) => childrenOf.get(lane.id) ?? []))
    : (childrenOf.get(undefined) ?? []);
  const inGraph = new Set<string>();
  const addToGraph = (element: PlacedElement): void => {
    inGraph.add(element.id);
    for (const child of childrenOf.get(element.id) ?? []) addToGraph(child);
  };
  topLevel.forEach(addToGraph);
  const elkConnectors = connectors.filter(
    ({ relationship }) => inGraph.has(relationship.from) && inGraph.has(relationship.to),
  );
  const routedByElk = new Set(
    bands ? [] : elkConnectors.map((connector) => connector.relationship.id),
  );
  const hasPorts = (id: string): boolean => {
    const leaf = leaves.get(id);
    return leaf !== undefined && hangsLabel(leaf.measured);
  };

  const run = (wrap: boolean): Promise<ElkNode> => {
    const endpoint = (id: string, side: Side, end: string): string =>
      hasPorts(id) ? portId(id, side, end) : id;
    const graph: ElkNode = {
      id: "__root__",
      layoutOptions: {
        "elk.algorithm": "layered",
        "elk.direction": elkDirection,
        "elk.hierarchyHandling": "INCLUDE_CHILDREN",
        "elk.edgeRouting": "ORTHOGONAL",
        "elk.layered.spacing.nodeNodeBetweenLayers": String(diagram.layout?.layerSpacing ?? 90),
        "elk.spacing.nodeNode": String(diagram.layout?.nodeSpacing ?? 44),
        "elk.layered.spacing.edgeNodeBetweenLayers": "24",
        "elk.spacing.edgeNode": "20",
        "elk.spacing.edgeEdge": "14",
        "elk.spacing.edgeLabel": "4",
        "elk.edgeLabels.placement": "CENTER",
        "elk.layered.nodePlacement.strategy": "NETWORK_SIMPLEX",
        "elk.layered.crossingMinimization.strategy": "LAYER_SWEEP",
        "elk.layered.considerModelOrder.strategy": "NODES_AND_EDGES",
        // Plain GREEDY may reverse forward edges to break a cycle, so one feedback edge to
        // the first step would start the chain halfway through.
        "elk.layered.cycleBreaking.strategy": "GREEDY_MODEL_ORDER",
        "elk.json.shapeCoords": "ROOT",
        "elk.json.edgeCoords": "ROOT",
        "elk.padding": "[top=24,left=24,bottom=24,right=24]",
        ...(wrap
          ? {
              "elk.layered.wrapping.strategy": "MULTI_EDGE",
              "elk.aspectRatio": String(WRAP_ASPECT_RATIO),
            }
          : {}),
      },
      children: topLevel.map(build),
      edges: elkConnectors.map(({ relationship, fromSide, toSide, labels }) => ({
        id: relationship.id,
        sources: [endpoint(relationship.from, fromSide, `${relationship.id}|from`)],
        targets: [endpoint(relationship.to, toSide, `${relationship.id}|to`)],
        ...(labels ? { labels } : {}),
      })),
    };
    return new ElkConstructor().layout(graph);
  };

  const positions = new Map<string, { x: number; y: number; width: number; height: number }>();
  const collect = (node: ElkNode): void => {
    if (node.id !== "__root__") {
      positions.set(node.id, {
        x: node.x ?? 0,
        y: node.y ?? 0,
        width: node.width ?? 0,
        height: node.height ?? 0,
      });
    }
    for (const child of node.children ?? []) collect(child);
  };
  // Wrapping folds every long chain, including short rows that read fine on one line, so
  // it only runs again when the first layout would shrink the text below the readable size.
  // The legend is pinned beside the content after layout, so its room counts here too.
  const extent = (node: ElkNode): { width: number; height: number } => {
    const content = { width: node.width ?? 1, height: node.height ?? 1 };
    return legendAnchor ? extentWithAutoLegend(diagram.elements, legendAnchor, content) : content;
  };
  const shownText = (node: ElkNode): number => {
    const { width, height } = extent(node);
    return smallestText * Math.min(1, DISPLAY_WIDTH / width, DISPLAY_HEIGHT / height);
  };
  const overBudget = (node: ElkNode): boolean => {
    const { width, height } = extent(node);
    const shownWide = (smallestText * DISPLAY_WIDTH) / width;
    const shownTall = (smallestText * DISPLAY_HEIGHT) / height;
    return (
      (width > DISPLAY_WIDTH && shownWide < MIN_SHOWN_WIDE) ||
      (height > DISPLAY_HEIGHT && shownTall < MIN_SHOWN_TEXT)
    );
  };
  let wrap = false;
  let result = await run(wrap);
  if (!bands && Number.isFinite(smallestText) && overBudget(result)) {
    const wrapped = await run(true);
    if (shownText(wrapped) > shownText(result)) {
      wrap = true;
      result = wrapped;
    }
  }
  collect(result);

  // The first pass shows where every connector's far end lands; order the ports
  // on each shared side to match, then lay out again with one port per end.
  const users = new Map<string, { end: string; along: number }[]>();
  for (const { relationship, fromSide, toSide } of elkConnectors) {
    for (const [id, side, other, end] of [
      [relationship.from, fromSide, relationship.to, "from"],
      [relationship.to, toSide, relationship.from, "to"],
    ] as const) {
      if (!hasPorts(id)) continue;
      const box = positions.get(other);
      if (!box) continue;
      const along =
        side === "left" || side === "right" ? box.y + box.height / 2 : box.x + box.width / 2;
      const list = users.get(sideKey(id, side)) ?? [];
      list.push({ end: `${relationship.id}|${end}`, along });
      users.set(sideKey(id, side), list);
    }
  }
  if ([...users.values()].some((list) => list.length > 1)) {
    portOrder = new Map(
      [...users].map(([key, list]) => [
        key,
        [...list].sort((a, b) => a.along - b.along).map((user) => user.end),
      ]),
    );
    result = await run(wrap);
    collect(result);
  }

  if (bands) {
    stackLanes(bands, childrenOf, groupHeader, positions, diagram.layout?.nodeSpacing ?? 44);
  }

  const routes = new Map<string, { points: [number, number][] }>();
  const collectEdges = (node: ElkNode): void => {
    for (const edge of node.edges ?? []) {
      const section = edge.sections?.[0];
      if (!section) continue;
      const points: [number, number][] = [
        [section.startPoint.x, section.startPoint.y],
        ...(section.bendPoints ?? []).map((point): [number, number] => [point.x, point.y]),
        [section.endPoint.x, section.endPoint.y],
      ];
      routes.set(edge.id, { points });
    }
    for (const child of node.children ?? []) collectEdges(child);
  };
  collectEdges(result);
  // A lane's strip runs its full height, which is only known once it is placed.
  const titleStrips = [...groupTitle].flatMap(([id, { box, lane }]): Frame[] => {
    const frame = positions.get(id);
    if (!frame) return [];
    return [
      lane
        ? { x: frame.x, y: frame.y, width: box.width, height: frame.height }
        : { x: frame.x + box.x, y: frame.y + box.y, width: box.width, height: box.height },
    ];
  });
  tameWrapRoutes(routes, elkConnectors, positions, titleStrips);

  // Stacked lanes share one column span, so a divider across them goes between the
  // columns of their tasks. Their ELK routes are stale and dropped, so they are not scored.
  const tasksIn = new Map<string | undefined, PlacedElement[]>();
  for (const band of bands ?? []) {
    const tasks = band.lanes.flatMap((lane) => childrenOf.get(lane.id) ?? []);
    tasksIn.set(undefined, [...(tasksIn.get(undefined) ?? []), ...tasks]);
    if (band.pool) tasksIn.set(band.pool.id, tasks);
  }
  const dividerLines = placeDividers(
    diagram.elements.filter((element): element is DividerElement => element.tag === "Divider"),
    childrenOf,
    tasksIn,
    positions,
    bands ? new Map() : routes,
    theme,
  );

  const placed: DiagramElement[] = diagram.elements.map((element) => {
    if (element.tag === "Divider") return { ...element, ...dividerLines.get(element.id) };
    if (element.tag === "Relationship") {
      const route = routes.get(element.id);
      if (!route || !routedByElk.has(element.id)) {
        const { points: _points, x: _x, y: _y, ...rest } = element;
        return rest;
      }
      const points = snapToElements(route.points, element, leaves, positions);
      const { x: _x, y: _y, ...rest } = element;
      return { ...rest, points };
    }
    const position = positions.get(element.id);
    if (!position) return element;
    const leaf = leaves.get(element.id);
    switch (element.tag) {
      case "Group":
        return {
          ...element,
          x: position.x,
          y: position.y,
          width: position.width,
          height: position.height,
        };
      case "Icon":
      case "Textbox":
      case "Shape":
        return {
          ...element,
          x: position.x + (leaf?.offsetX ?? 0),
          y: position.y + (leaf?.offsetY ?? 0),
        };
      default: {
        const exhaustive: never = element;
        return exhaustive;
      }
    }
  });

  const elements = legendAnchor
    ? pinAutoLegend(placed, legendAnchor, { left: 24, top: 24 }, visualBounds(positions, leaves))
    : placed;
  const hostBoxes = new Map(
    [...leaves].map(([id, leaf]) => [
      id,
      { width: leaf.measured.box.width, height: leaf.measured.box.height },
    ]),
  );
  return {
    ...diagram,
    layout: { ...diagram.layout, mode: "fixed" },
    routing: { ...diagram.routing, mode: "preserve" },
    elements: [...placeHostedTags(elements, source.elements, hostBoxes)],
  };
}

/** Room kept between a divider and the content beside it, and how far it runs past that content. */
const DIVIDER_CLEARANCE = 16;
/** Room kept between a divider's label and a connector that crosses the divider. */
const DIVIDER_LABEL_GAP = 6;

/**
 * Places each divider in the widest free gap between the columns (a vertical
 * divider) or rows (a horizontal one) of its container's content, spanning the
 * content. `gapsFrom` names the nodes whose gaps count instead, for stacked
 * lanes. The authored start and end only give the direction and the order of
 * dividers that share a container, and each takes a gap after the one before
 * it that leaves a gap for each that follows. A gap too narrow for the label
 * is widened when the divider is at the top level or across stacked lanes:
 * what lies past the gap moves over, and the frames across the gap that hold
 * it grow, as do all stacked lanes and pools. The label goes where no
 * connector crosses the rule.
 */
function placeDividers(
  dividers: DividerElement[],
  childrenOf: Map<string | undefined, PlacedElement[]>,
  gapsFrom: Map<string | undefined, PlacedElement[]>,
  positions: Map<string, Frame>,
  routes: Map<string, { points: [number, number][] }>,
  theme: Theme,
): Map<string, Pick<DividerElement, "start" | "end">> {
  const lines = new Map<string, Pick<DividerElement, "start" | "end">>();
  const byAuthored = [...dividers].sort((a, b) => {
    const at = (divider: DividerElement) =>
      vertical(divider) ? divider.start[0] + divider.end[0] : divider.start[1] + divider.end[1];
    return at(a) - at(b);
  });
  const containerOf = new Map<string, string | undefined>();
  const home = (divider: DividerElement) =>
    divider.containerId && childrenOf.has(divider.containerId) ? divider.containerId : undefined;
  const frames = (elements: PlacedElement[] | undefined) =>
    (elements ?? []).flatMap((child) => positions.get(child.id) ?? []);
  const parentOf = new Map<string, string>();
  for (const [parent, children] of childrenOf) {
    if (parent !== undefined) for (const child of children) parentOf.set(child.id, parent);
  }
  for (const [order, divider] of byAuthored.entries()) {
    const container = home(divider);
    const content = frames(childrenOf.get(container));
    if (content.length === 0) continue;
    const following = byAuthored
      .slice(order + 1)
      .filter((next) => home(next) === container && vertical(next) === vertical(divider)).length;
    const across = vertical(divider) ? "x" : "y";
    const along = vertical(divider) ? "y" : "x";
    const index = across === "x" ? 0 : 1;
    const size = (axis: "x" | "y") => (axis === "x" ? "width" : "height");
    const measured = measureNode({ ...divider, start: [0, 0], end: [0, 0] }, theme, undefined);
    const labelBox = measured.kind === "divider" ? measured.label?.box : undefined;
    const labelAcross = labelBox ? labelBox[size(across)] : 0;
    const labelAlong = labelBox ? labelBox[size(along)] : 0;

    const gapContent = gapsFrom.has(container) ? frames(gapsFrom.get(container)) : content;
    const spans = (gapContent.length ? gapContent : content)
      .map((frame) => [frame[across], frame[across] + frame[size(across)]] as const)
      .sort((a, b) => a[0] - b[0]);
    const gaps: { start: number; end: number }[] = [];
    let reach = spans[0]![1];
    for (const [start, end] of spans.slice(1)) {
      if (start > reach) gaps.push({ start: reach, end: start });
      reach = Math.max(reach, end);
    }
    const ruled = [...lines]
      .filter(([id, line]) => containerOf.get(id) === container)
      .filter(([, line]) => line.start[index] === line.end[index])
      .map(([, line]) => line.start[index]);
    const after = Math.max(-Infinity, ...ruled);
    const open = gaps.filter((gap) => gap.start >= after);
    const free = open.slice(0, Math.max(1, open.length - following));
    const gap = free.length
      ? free.reduce((best, next) => (next.end - next.start > best.end - best.start ? next : best))
      : { start: reach, end: reach + DIVIDER_CLEARANCE * 2 + labelAcross };
    const needed = labelAcross + DIVIDER_CLEARANCE * 2;
    const widenBy = needed - (gap.end - gap.start);
    if (widenBy > 0 && (container === undefined || gapsFrom.has(container)) && free.length) {
      const moved = gap.end - 0.5;
      const points = [
        ...[...routes.values()].flatMap((route) => route.points),
        ...[...lines.values()].flatMap((line) => [line.start, line.end]),
      ];
      // A frame across the gap grows when anything inside it moves. Every stacked lane and
      // pool grows too, moved or not, so they keep the one right edge they share.
      const holders = new Set<string>();
      const hold = (child: string) => {
        for (let id = parentOf.get(child); id !== undefined; id = parentOf.get(id)) holders.add(id);
      };
      for (const [moving, frame] of positions) if (frame[across] >= moved) hold(moving);
      for (const task of gapsFrom.get(undefined) ?? []) hold(task.id);
      for (const [id, frame] of positions) {
        if (frame[across] >= moved) frame[across] += widenBy;
        else if (holders.has(id) && frame[across] + frame[size(across)] > moved)
          frame[size(across)] += widenBy;
      }
      for (const point of points) if (point[index] >= moved) point[index] += widenBy;
      gap.end += widenBy;
    }
    const at = (gap.start + gap.end) / 2;

    const box = container === undefined ? undefined : positions.get(container);
    const lo = Math.max(
      Math.min(...content.map((frame) => frame[along])) - DIVIDER_CLEARANCE,
      box ? box[along] : -Infinity,
    );
    const hi = Math.min(
      Math.max(...content.map((frame) => frame[along] + frame[size(along)])) + DIVIDER_CLEARANCE,
      box ? box[along] + box[size(along)] : Infinity,
    );
    const crossings: number[] = [];
    for (const route of routes.values()) {
      for (let i = 1; i < route.points.length; i++) {
        const a = route.points[i - 1]!;
        const b = route.points[i]!;
        if ((a[index] - at) * (b[index] - at) > 0 || a[index] === b[index]) continue;
        const t = (at - a[index]) / (b[index] - a[index]);
        crossings.push(a[1 - index]! + (b[1 - index]! - a[1 - index]!) * t);
      }
    }
    const inside = crossings.filter((value) => value > lo && value < hi).sort((a, b) => a - b);
    const cuts = [lo, ...inside, hi];
    // The label sits at the rule's midpoint, so the rule runs past the content by as much as
    // the label sits off the content's middle: keep it as near the middle as a free stretch allows.
    const centre = (lo + hi) / 2;
    let middle = centre;
    let best = Infinity;
    for (let i = 1; labelAlong && i < cuts.length; i++) {
      const start = cuts[i - 1]! + (i > 1 ? DIVIDER_LABEL_GAP : 0) + labelAlong / 2;
      const end = cuts[i]! - (i < cuts.length - 1 ? DIVIDER_LABEL_GAP : 0) - labelAlong / 2;
      if (end < start) continue;
      const candidate = Math.min(Math.max(centre, start), end);
      if (Math.abs(candidate - centre) < best) {
        best = Math.abs(candidate - centre);
        middle = candidate;
      }
    }
    const half = Math.max(middle - lo, hi - middle);
    const point = (value: number): [number, number] => (across === "x" ? [at, value] : [value, at]);
    const forward = divider.end[index === 0 ? 1 : 0] >= divider.start[index === 0 ? 1 : 0];
    const [start, end] = forward ? [middle - half, middle + half] : [middle + half, middle - half];
    lines.set(divider.id, { start: point(start), end: point(end) });
    containerOf.set(divider.id, container);
  }
  return lines;
}

function vertical(divider: DividerElement): boolean {
  return Math.abs(divider.end[1] - divider.start[1]) >= Math.abs(divider.end[0] - divider.start[0]);
}

/** Room around the lanes inside a pool: a lane-style pool's strip, or a frame's title and padding. */
function poolInsets(pool: PlacedElement | undefined, header: GroupInsets | undefined) {
  if (!pool) return { left: 0, top: 0, right: 0, bottom: 0 };
  if (pool.tag === "Group" && pool.titleStyle === "lane")
    return { left: (header?.left ?? GROUP_PADDING) - GROUP_PADDING, top: 0, right: 0, bottom: 0 };
  return {
    left: header?.left ?? GROUP_PADDING,
    top: header?.top ?? 20,
    right: GROUP_PADDING,
    bottom: GROUP_PADDING,
  };
}

/**
 * Turns one flat layered pass over every lane's tasks into stacked lanes, in
 * source order. Tasks keep the column the pass gave them, so a hand-off still
 * runs forward, and each lane packs its own tasks into a row of its own. Lanes
 * share one width, and neighbouring lanes touch as they do on a swimlane.
 */
function stackLanes(
  bands: LaneBand[],
  childrenOf: Map<string | undefined, PlacedElement[]>,
  groupHeader: Map<string, GroupInsets>,
  positions: Map<string, Frame>,
  spacing: number,
): void {
  const tasks = (lane: PlacedElement) => childrenOf.get(lane.id) ?? [];
  const frames = bands.flatMap((band) =>
    band.lanes.flatMap((lane) => tasks(lane).flatMap((task) => positions.get(task.id) ?? [])),
  );
  const contentLeft = frames.length ? Math.min(...frames.map((frame) => frame.x)) : 0;
  const contentWidth = frames.length
    ? Math.max(...frames.map((frame) => frame.x + frame.width)) - contentLeft
    : 0;

  // Each lane's tasks in column order, each as high as the tasks it shares columns with allow.
  const rows = new Map<string, { offsets: Map<string, number>; height: number }>();
  for (const lane of bands.flatMap((band) => band.lanes)) {
    const placed: Frame[] = [];
    const offsets = new Map<string, number>();
    const byY = tasks(lane)
      .flatMap((task) => {
        const frame = positions.get(task.id);
        return frame ? [{ id: task.id, frame }] : [];
      })
      .sort((a, b) => a.frame.y - b.frame.y || a.frame.x - b.frame.x);
    for (const { id, frame } of byY) {
      const y = Math.max(
        0,
        ...placed
          .filter((other) => other.x < frame.x + frame.width && frame.x < other.x + other.width)
          .map((other) => other.y + other.height + spacing / 2),
      );
      placed.push({ ...frame, y });
      offsets.set(id, y);
    }
    rows.set(lane.id, {
      offsets,
      height: placed.length ? Math.max(...placed.map((frame) => frame.y + frame.height)) : 0,
    });
  }

  const origin = 24;
  const insetsOf = (band: LaneBand) =>
    poolInsets(band.pool, band.pool ? groupHeader.get(band.pool.id) : undefined);
  const laneLeft = (lane: PlacedElement) => groupHeader.get(lane.id)?.left ?? GROUP_PADDING;
  const contentX = Math.max(
    ...bands.flatMap((band) =>
      band.lanes.map((lane) => origin + insetsOf(band).left + laneLeft(lane)),
    ),
  );
  const outerRight = Math.max(
    ...bands.map((band) => contentX + contentWidth + GROUP_PADDING + insetsOf(band).right),
    ...bands.flatMap((band) =>
      band.pool ? [origin + (groupHeader.get(band.pool.id)?.minWidth ?? 0)] : [],
    ),
  );

  let y = origin;
  bands.forEach((band, index) => {
    const insets = insetsOf(band);
    const previous = bands[index - 1];
    if (previous && (band.pool || previous.pool)) y += spacing;
    const top = y;
    const laneX = origin + insets.left;
    const laneWidth = outerRight - insets.right - laneX;
    y += insets.top;
    for (const lane of band.lanes) {
      const header = groupHeader.get(lane.id);
      const row = rows.get(lane.id)!;
      const padTop = header?.top ?? GROUP_PADDING;
      const height = Math.max(
        padTop + Math.max(row.height, 40) + GROUP_PADDING,
        header?.minHeight ?? 0,
      );
      // Centre a short row in a lane its title made taller.
      const slack = (height - padTop - GROUP_PADDING - row.height) / 2;
      for (const task of tasks(lane)) {
        const frame = positions.get(task.id);
        const offset = row.offsets.get(task.id);
        if (!frame || offset === undefined) continue;
        positions.set(task.id, {
          ...frame,
          x: contentX + frame.x - contentLeft,
          y: y + padTop + Math.max(0, slack) + offset,
        });
      }
      positions.set(lane.id, { x: laneX, y, width: laneWidth, height });
      y += height;
    }
    y += insets.bottom;
    if (band.pool)
      positions.set(band.pool.id, {
        x: origin,
        y: top,
        width: outerRight - origin,
        height: y - top,
      });
  });
}

/**
 * ELK ends connectors on the padded node frame, which also spans a label
 * below the node. Extend the first and last runs to the element's own edge:
 * the icon or shape itself, or the bottom of the label block below it.
 */
function snapToElements(
  points: [number, number][],
  relationship: RelationshipElement,
  leaves: Map<string, LeafInfo>,
  positions: Map<string, { x: number; y: number; width: number; height: number }>,
): [number, number][] {
  const out = points.map((point): [number, number] => [point[0], point[1]]);
  const snap = (index: number, neighbor: number, id: string): void => {
    const leaf = leaves.get(id);
    const frame = positions.get(id);
    const point = out[index];
    const next = out[neighbor];
    if (!leaf || !frame || !point || !next) return;
    const originX = frame.x + leaf.offsetX;
    const originY = frame.y + leaf.offsetY;
    const box = leaf.measured.box;
    const left = originX + box.x;
    const top = originY + box.y;
    const bottomEdge = hangsLabel(leaf.measured)
      ? originY + leaf.measured.bbox.y + leaf.measured.bbox.height
      : top + box.height;
    if (Math.abs(point[1] - next[1]) <= 0.5) {
      if (Math.abs(point[0] - frame.x) < 1) point[0] = left;
      else if (Math.abs(point[0] - (frame.x + frame.width)) < 1) point[0] = left + box.width;
    } else if (Math.abs(point[0] - next[0]) <= 0.5) {
      if (Math.abs(point[1] - frame.y) < 1) point[1] = top;
      else if (Math.abs(point[1] - (frame.y + frame.height)) < 1) point[1] = bottomEdge;
    }
  };
  snap(0, 1, relationship.from);
  snap(out.length - 1, out.length - 2, relationship.to);
  return out;
}
