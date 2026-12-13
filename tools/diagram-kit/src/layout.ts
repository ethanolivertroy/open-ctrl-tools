import { autoPlace, needsAutoPlacement } from "./autoLayout.js";
import { diagramWithoutHostedTags, isHostedTag, placeHostedTags } from "./hosts.js";
import { baselineOffset, lineHeight, measureText, substituteMissingGlyphs } from "./fonts.js";
import {
  type Box,
  type Point,
  bottom,
  center,
  containsPoint,
  inflate,
  lineUnderLabel,
  MIN_VISIBLE_LINE,
  overlapArea,
  polylineLength,
  right,
  segmentCrossesBox,
  simplifyPolyline,
  union,
} from "./geometry.js";
import { directRoute } from "./directRoute.js";
import { explainMissingIcon } from "./icons/registry.js";
import {
  type Arrowhead,
  type LaidOutNode,
  type TextLine,
  type Theme,
  alignLaneHeaders,
  arrowheadOf,
  clearWidenedLaneStrips,
  fitGroups,
  groupIconRef,
  hangsLabel,
  measureNode,
  resolveTheme,
  settleInheritedColors,
} from "./measure.js";
import { meetOutline, nodeOutline } from "./outline.js";
import {
  DEFAULT_ROUTE_OPTIONS,
  type Direction,
  type Segment,
  elbowRoute,
  routeOrthogonal,
} from "./route.js";
import type { Diagram, DiagramElement, RelationshipElement, Side } from "./schema.js";

export type {
  Arrowhead,
  DividerNode,
  GroupNode,
  IconNode,
  LaidOutNode,
  ShapeNode,
  TextLine,
  TextboxNode,
  Theme,
} from "./measure.js";
export { DEFAULT_THEME } from "./measure.js";

export interface EdgeLabel {
  lines: TextLine[];
  box: Box;
}

export interface LaidOutEdge {
  id: string;
  element: RelationshipElement;
  from: string;
  to: string;
  points: Point[];
  color: string;
  width: number;
  dash: string | null;
  startArrow: Arrowhead | null;
  endArrow: Arrowhead | null;
  label: EdgeLabel | null;
  route: "auto" | "preserved" | "fallback";
}

export interface Layout {
  title: string | undefined;
  theme: Theme;
  nodes: LaidOutNode[];
  nodeById: Map<string, LaidOutNode>;
  edges: LaidOutEdge[];
  bounds: Box;
  /** Elements whose icon reference did not resolve, and why, phrased to follow `"<id>" uses`. */
  missingIcons: { id: string; icon: string; problem: string }[];
  /** Relationships that point at ids that do not exist. */
  danglingEdges: { id: string; missing: string[] }[];
}

export interface LayoutOptions {
  /** Directory for resolving `file:` icons. */
  baseDir?: string;
  /** Ignore stored relationship points and route everything. */
  reroute?: boolean;
  /** Padding around the content, in px. */
  padding?: number;
}

const SIDES: Record<Side, Direction> = { right: 0, bottom: 1, left: 2, top: 3 };
const ALL_SIDES: Side[] = ["right", "bottom", "left", "top"];

function portAnchor(node: LaidOutNode, side: Side, offset: number): Point {
  const shape = node.box;
  const portBottom = hangsLabel(node) ? bottom(node.bbox) : bottom(shape);
  const mid = center(shape);
  switch (side) {
    case "left":
      return { x: shape.x, y: mid.y + offset };
    case "right":
      return { x: right(shape), y: mid.y + offset };
    case "top":
      return { x: mid.x + offset, y: shape.y };
    case "bottom":
      return { x: mid.x + offset, y: portBottom };
    default: {
      const exhaustive: never = side;
      throw new Error(`unknown side ${String(exhaustive)}`);
    }
  }
}

function onBoxEdge(point: Point, box: Box): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const withinX = point.x > box.x - 0.5 && point.x < right(box) + 0.5;
  const withinY = point.y > box.y - 0.5 && point.y < bottom(box) + 0.5;
  return (
    (withinY && (near(point.x, box.x) || near(point.x, right(box)))) ||
    (withinX && (near(point.y, box.y) || near(point.y, bottom(box))))
  );
}

/** True when a connector reaching `end` from `previous` stops on the box while heading into it. */
function arrivesAtBox(end: Point, previous: Point, box: Box): boolean {
  const length = Math.hypot(end.x - previous.x, end.y - previous.y);
  if (length < 1e-6 || !onBoxEdge(end, box)) return false;
  const ahead = {
    x: end.x + (end.x - previous.x) / length,
    y: end.y + (end.y - previous.y) / length,
  };
  return containsPoint(inflate(box, -0.5), ahead);
}

/**
 * Ports sit on bounding boxes. Carries a connector end that stops on one along
 * its last segment to the outline the shape draws, so lines reach the edges of
 * diamonds, ovals, and slanted sides instead of stopping short of them.
 */
function attachToOutlines(points: Point[], from: LaidOutNode, to: LaidOutNode): Point[] {
  if (points.length < 2) return points;
  const out = [...points];
  const last = out.length - 1;
  const fromOutline = nodeOutline(from);
  if (fromOutline && arrivesAtBox(out[0]!, out[1]!, from.box))
    out[0] = meetOutline(out[0]!, out[1]!, fromOutline);
  const toOutline = nodeOutline(to);
  if (toOutline && arrivesAtBox(out[last]!, out[last - 1]!, to.box))
    out[last] = meetOutline(out[last]!, out[last - 1]!, toOutline);
  return out;
}

/** How far a self-loop runs along its node and stands off it, so it reads as a loop rather than a stub. */
const LOOP_ALONG = 36;
const LOOP_OUT = 24;
/** Room kept between a self-loop and any other connector. */
const LOOP_CLEARANCE = 8;

/**
 * Candidate self-loops, in order of preference: a loop around the top right
 * corner, then a handle on each side, then the other corners. Each starts and
 * ends on the node's box, leaving moving outward and arriving moving inward.
 */
function loopCandidates(box: Box): Point[][] {
  const out: Point[][] = [];
  const corner = (cx: number, cy: number, sx: number, sy: number) => {
    const alongY = Math.min(LOOP_ALONG / 2, box.height * 0.4);
    const alongX = Math.min(LOOP_ALONG / 2, box.width * 0.4);
    out.push([
      { x: cx, y: cy - sy * alongY },
      { x: cx + sx * LOOP_OUT, y: cy - sy * alongY },
      { x: cx + sx * LOOP_OUT, y: cy + sy * LOOP_OUT },
      { x: cx - sx * alongX, y: cy + sy * LOOP_OUT },
      { x: cx - sx * alongX, y: cy },
    ]);
  };
  const handle = (side: Side) => {
    const horizontal = side === "top" || side === "bottom";
    const length = horizontal ? box.width : box.height;
    if (length < LOOP_ALONG + 8) return;
    const mid = center(box);
    const edge = { top: box.y, bottom: bottom(box), left: box.x, right: right(box) }[side];
    const away = side === "top" || side === "left" ? -LOOP_OUT : LOOP_OUT;
    const at = (along: number, off: number): Point =>
      horizontal ? { x: along, y: edge + off } : { x: edge + off, y: along };
    const start = (horizontal ? mid.x : mid.y) - LOOP_ALONG / 2;
    const end = start + LOOP_ALONG;
    out.push([at(start, 0), at(start, away), at(end, away), at(end, 0)]);
  };
  corner(right(box), box.y, 1, -1);
  for (const side of ["top", "right", "bottom", "left"] as const) handle(side);
  corner(right(box), bottom(box), 1, 1);
  corner(box.x, box.y, -1, -1);
  corner(box.x, bottom(box), -1, 1);
  return out;
}

/** The first candidate loop that keeps clear of other connectors and other nodes, or the least crowded one. */
function routeSelfLoop(
  node: LaidOutNode,
  nodes: readonly LaidOutNode[],
  others: readonly Segment[],
): Point[] {
  let best: { score: number; points: Point[] } | null = null;
  for (const [index, points] of loopCandidates(node.box).entries()) {
    const zone = inflate(
      union(points.map((point) => ({ ...point, width: 0, height: 0 }))),
      LOOP_CLEARANCE,
    );
    let score = index;
    for (const segment of others) if (segmentCrossesBox(segment.a, segment.b, zone)) score += 100;
    for (let i = 1; i < points.length; i++) {
      for (const other of nodes) {
        const boxes =
          other === node ? node.obstacles.filter((box) => box !== node.box) : other.obstacles;
        if (boxes.some((box) => segmentCrossesBox(points[i - 1]!, points[i]!, inflate(box, -1))))
          score += 1000;
      }
    }
    if (!best || score < best.score) best = { score, points };
  }
  return best!.points;
}

function isAncestor(
  nodeById: Map<string, LaidOutNode>,
  ancestorId: string,
  node: LaidOutNode,
): boolean {
  let current = node.containerId;
  const seen = new Set<string>();
  while (current && !seen.has(current)) {
    if (current === ancestorId) return true;
    seen.add(current);
    current = nodeById.get(current)?.containerId;
  }
  return false;
}

/** Picks facing sides from the gap between the two shapes. */
function chooseSides(
  from: LaidOutNode,
  to: LaidOutNode,
  nodeById: Map<string, LaidOutNode>,
): [Side, Side] {
  if (from === to) return ["right", "top"];
  const a = hangsLabel(from) ? from.bbox : from.box;
  const b = hangsLabel(to) ? to.bbox : to.box;
  if (isAncestor(nodeById, to.id, from) || isAncestor(nodeById, from.id, to)) {
    const inner = isAncestor(nodeById, to.id, from) ? a : b;
    const outer = isAncestor(nodeById, to.id, from) ? b : a;
    const distances: [Side, number][] = [
      ["left", inner.x - outer.x],
      ["right", right(outer) - right(inner)],
      ["top", inner.y - outer.y],
      ["bottom", bottom(outer) - bottom(inner)],
    ];
    distances.sort((p, q) => p[1] - q[1]);
    const side = distances[0]![0];
    return [side, side];
  }
  const horizontalGap = Math.max(b.x - right(a), a.x - right(b));
  const verticalGap = Math.max(b.y - bottom(a), a.y - bottom(b));
  const ca = center(a);
  const cb = center(b);
  if (horizontalGap >= verticalGap) return cb.x >= ca.x ? ["right", "left"] : ["left", "right"];
  return cb.y >= ca.y ? ["bottom", "top"] : ["top", "bottom"];
}

function oppositeSide(side: Side): Side {
  return ({ left: "right", right: "left", top: "bottom", bottom: "top" } as const)[side];
}

/** Gap between a label moved off its connector and that connector or the shapes it joins. */
const LABEL_GAP = 4;

const DX = [1, 0, -1, 0] as const;
const DY = [0, 1, 0, -1] as const;

/** Stub length that fits between two ports facing each other across a narrow gap. */
function stubFor(start: Point, startDir: Direction, end: Point, endDir: Direction): number {
  const stub = DEFAULT_ROUTE_OPTIONS.stub;
  if ((startDir + 2) % 4 !== endDir) return stub;
  const gap = (end.x - start.x) * DX[startDir] + (end.y - start.y) * DY[startDir];
  return gap > 0 && gap < stub * 2 ? Math.max(1, gap / 2) : stub;
}

function intersects(a: Box, b: Box): boolean {
  return a.x <= right(b) && b.x <= right(a) && a.y <= bottom(b) && b.y <= bottom(a);
}

/**
 * Obstacle windows to try, smallest first: most connectors join nearby nodes,
 * and a router grid built over every obstacle in a large diagram costs far more
 * than the route needs.
 */
function routeWindows(start: Point, end: Point): (Box | null)[] {
  const span = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
  const around = (pad: number): Box =>
    inflate(
      union([
        { ...start, width: 0, height: 0 },
        { ...end, width: 0, height: 0 },
      ]),
      pad,
    );
  return [around(Math.max(160, span * 0.25)), around(Math.max(480, span)), null];
}

function edgeStyle(
  element: RelationshipElement,
  theme: Theme,
): Pick<LaidOutEdge, "color" | "width" | "dash"> {
  const width = element.lineWidth ?? 1.5;
  const dash =
    element.lineStyle === "dashed"
      ? `${Math.max(5, width * 3)} ${Math.max(4, width * 2)}`
      : element.lineStyle === "dotted"
        ? `${Math.max(1.5, width)} ${Math.max(3, width * 2)}`
        : null;
  return { color: element.color ?? theme.lineColor, width, dash };
}

function storedPoints(element: RelationshipElement): Point[] | null {
  if (!element.points || element.points.length < 2) return null;
  const ox = element.x ?? 0;
  const oy = element.y ?? 0;
  return element.points.map((point) =>
    Array.isArray(point)
      ? { x: ox + point[0], y: oy + point[1] }
      : { x: ox + point.x, y: oy + point.y },
  );
}

function crossesOtherNodes(
  points: readonly Point[],
  nodes: readonly LaidOutNode[],
  from: LaidOutNode,
  to: LaidOutNode,
): boolean {
  for (let i = 1; i < points.length; i++) {
    for (const node of nodes) {
      if (node === from || node === to) continue;
      for (const obstacle of node.obstacles) {
        if (segmentCrossesBox(points[i - 1]!, points[i]!, inflate(obstacle, -1))) return true;
      }
    }
  }
  return false;
}

function segmentsOf(points: readonly Point[]): Segment[] {
  const out: Segment[] = [];
  for (let i = 1; i < points.length; i++) out.push({ a: points[i - 1]!, b: points[i]! });
  return out;
}

function placeLabel(
  edge: LaidOutEdge,
  text: string,
  theme: Theme,
  avoid: readonly Box[],
  placed: readonly Box[],
  otherSegments: readonly Segment[],
  endBoxes: readonly Box[],
): EdgeLabel {
  const size = edge.element.textSize ?? "small";
  const fontSize = { small: 12, medium: 14, large: 16 }[size] * theme.fontScale;
  const fontWeight = 500;
  const raw = substituteMissingGlyphs(text).split("\n");
  const widths = raw.map((line) => measureText(line, fontSize, fontWeight));
  const width = Math.max(...widths) + 10;
  const height = raw.length * lineHeight(fontSize) + 4;
  const pinned = edge.element.labelPosition;
  let best: { score: number; at: Point } | null = pinned
    ? { score: 0, at: { x: pinned.x, y: pinned.y } }
    : null;
  const segments = pinned ? [] : segmentsOf(edge.points);
  const longest = Math.max(
    1,
    ...segments.map((seg) => Math.abs(seg.b.x - seg.a.x) + Math.abs(seg.b.y - seg.a.y)),
  );
  const arrowAt = { start: edge.startArrow !== null, end: edge.endArrow !== null };
  const visibleWanted = Math.min(MIN_VISIBLE_LINE, polylineLength(edge.points) / 2);
  const loopArea =
    edge.from === edge.to && edge.points.length > 1
      ? union(edge.points.map((point) => ({ ...point, width: 0, height: 0 })))
      : null;
  for (const segment of segments) {
    const length = Math.abs(segment.b.x - segment.a.x) + Math.abs(segment.b.y - segment.a.y);
    if (length < 1) continue;
    const horizontal = Math.abs(segment.a.y - segment.b.y) < 0.5;
    const room = horizontal ? length - width : length - height;
    // Beside the stroke, then clear of both ends, for when the label would hide its own line.
    const clear = horizontal ? height / 2 + LABEL_GAP : width / 2 + LABEL_GAP;
    const ends = union(endBoxes);
    // On a loop the label would sit across the bend that makes it read as a loop.
    const offsets = edge.from === edge.to ? [Number.NaN, -clear, clear] : [0, -clear, clear];
    if (horizontal)
      offsets.push(ends.y - height / 2 - LABEL_GAP, bottom(ends) + height / 2 + LABEL_GAP);
    else offsets.push(ends.x - width / 2 - LABEL_GAP, right(ends) + width / 2 + LABEL_GAP);
    for (const t of [0.5, 0.35, 0.65, 0.2, 0.8]) {
      const onLine = {
        x: segment.a.x + (segment.b.x - segment.a.x) * t,
        y: segment.a.y + (segment.b.y - segment.a.y) * t,
      };
      offsets.forEach((offset, index) => {
        if (Number.isNaN(offset)) return;
        const at =
          index < 3
            ? horizontal
              ? { x: onLine.x, y: onLine.y + offset }
              : { x: onLine.x + offset, y: onLine.y }
            : horizontal
              ? { x: onLine.x, y: offset }
              : { x: offset, y: onLine.y };
        const box = { x: at.x - width / 2, y: at.y - height / 2, width, height };
        let score = 0;
        for (const other of avoid) score += overlapArea(box, other) * 4;
        for (const other of placed) score += overlapArea(box, other) * 8;
        if (loopArea) score += overlapArea(box, loopArea) * 8;
        for (const other of otherSegments)
          if (segmentCrossesBox(other.a, other.b, box)) score += 400;
        const own = lineUnderLabel(edge.points, box, arrowAt);
        if (own.hidesArrow) score += 1500;
        if (own.covered > 0 && own.visible < visibleWanted)
          score += (visibleWanted - own.visible) * 40;
        if (room < 0 && index === 0) score += -room * 6;
        score += Math.abs(t - 0.5) * 40;
        score += (1 - length / longest) * 60;
        if (!horizontal) score += 30;
        score += Math.hypot(at.x - onLine.x, at.y - onLine.y) * 2;
        if (!best || score < best.score) best = { score, at };
      });
    }
  }
  const at = best?.at ?? edge.points[0] ?? { x: 0, y: 0 };
  const box = { x: at.x - width / 2, y: at.y - height / 2, width, height };
  const lines = raw.map((line, index) => ({
    text: line,
    x: at.x,
    y: box.y + 2 + index * lineHeight(fontSize) + baselineOffset(fontSize),
    width: widths[index]!,
    fontSize,
    fontWeight,
    color: theme.textColor,
    anchor: "middle" as const,
  }));
  return { lines, box };
}

/**
 * Pins hosted tags onto a diagram that was not sent through ELK. Host sizes
 * come from the same measurement the rest of layout uses, so a tag with no
 * coordinates lands on the host's corner and every other coordinate stays put.
 */
function pinHostedTags(
  placed: readonly DiagramElement[],
  source: readonly DiagramElement[],
  theme: Theme,
  baseDir: string | undefined,
): DiagramElement[] {
  const boxes = new Map<string, { width: number; height: number }>();
  for (const element of placed) {
    if (element.tag === "Relationship" || element.tag === "Divider" || isHostedTag(element)) {
      continue;
    }
    const node = measureNode(element, theme, baseDir);
    boxes.set(element.id, { width: node.box.width, height: node.box.height });
  }
  return [...placeHostedTags(placed, source, boxes)];
}

/**
 * Measures every element, assigns connector routes, and places labels. Runs
 * automatic placement first when the diagram asks for it or leaves nodes
 * without coordinates.
 */
export async function layoutDiagram(input: Diagram, options: LayoutOptions = {}): Promise<Layout> {
  const theme: Theme = resolveTheme(stripUndefined(input.theme ?? {}));
  const autoPlaced = needsAutoPlacement(input);
  const hosted = input.elements.some(isHostedTag);
  const arranged = autoPlaced
    ? await autoPlace(input, theme)
    : {
        ...input,
        elements: hosted
          ? pinHostedTags(
              fitGroups(diagramWithoutHostedTags(input.elements), theme, options.baseDir),
              input.elements,
              theme,
              options.baseDir,
            )
          : fitGroups(input.elements, theme, options.baseDir),
      };
  const preserve = !options.reroute && (arranged.routing?.mode === "preserve" || autoPlaced);

  const measureAll = (elements: readonly DiagramElement[]): LaidOutNode[] =>
    elements.flatMap((element) =>
      element.tag === "Relationship" ? [] : [measureNode(element, theme, options.baseDir)],
    );
  const firstPass = measureAll(arranged.elements);
  const cleared = clearWidenedLaneStrips(arranged.elements, firstPass);
  const diagram =
    cleared === arranged.elements ? arranged : { ...arranged, elements: [...cleared] };
  const nodes = settleInheritedColors(
    alignLaneHeaders(
      cleared === arranged.elements ? firstPass : measureAll(cleared),
      theme,
    ),
    theme,
  );
  const nodeById = new Map<string, LaidOutNode>();
  for (const node of nodes) {
    if ("obstacle" in node.element && node.element.obstacle === false) node.obstacles = [];
    nodeById.set(node.id, node);
  }
  for (const node of nodes) {
    let depth = 0;
    let current = node.containerId;
    const seen = new Set<string>();
    while (current && !seen.has(current) && nodeById.has(current)) {
      seen.add(current);
      depth++;
      current = nodeById.get(current)?.containerId;
    }
    node.depth = depth;
  }

  const missingIcons: Layout["missingIcons"] = [];
  for (const node of nodes) {
    if (node.kind !== "icon" && node.kind !== "group" && node.kind !== "shape") continue;
    const reference = node.kind === "group" ? groupIconRef(node.element) : node.element.icon;
    if (reference && !node.icon) {
      const problem = explainMissingIcon(reference, { baseDir: options.baseDir });
      missingIcons.push({ id: node.id, icon: reference, problem });
    }
  }

  const relationships = diagram.elements.filter(
    (element): element is RelationshipElement => element.tag === "Relationship",
  );
  const danglingEdges: Layout["danglingEdges"] = [];

  interface Pending {
    element: RelationshipElement;
    from: LaidOutNode;
    to: LaidOutNode;
    fromSide: Side;
    toSide: Side;
    fixed: Point[] | null;
    direct: "straight" | "arc" | null;
  }
  const pending: Pending[] = [];
  for (const element of relationships) {
    const from = nodeById.get(element.from);
    const to = nodeById.get(element.to);
    if (!from || !to) {
      danglingEdges.push({
        id: element.id,
        missing: [element.from, element.to].filter((id) => !nodeById.has(id)),
      });
      continue;
    }
    let fixed = preserve ? storedPoints(element) : null;
    // ELK routes into a group through its top padding, where the title sits. Routes it produced
    // that cross a title or another node are re-routed; routes a person approved are kept.
    if (fixed && autoPlaced && crossesOtherNodes(fixed, nodes, from, to)) fixed = null;
    const [autoFrom, autoTo] = chooseSides(from, to, nodeById);
    const fromSide = element.fromPort && element.fromPort !== "auto" ? element.fromPort : autoFrom;
    const toSide =
      element.toPort && element.toPort !== "auto"
        ? element.toPort
        : element.fromPort && element.fromPort !== "auto" && autoFrom !== fromSide
          ? oppositeSide(fromSide)
          : autoTo;
    const style = element.connectorStyle;
    const direct =
      (style === "straight" || style === "arc") &&
      from !== to &&
      !isAncestor(nodeById, from.id, to) &&
      !isAncestor(nodeById, to.id, from)
        ? style
        : null;
    pending.push({ element, from, to, fromSide, toSide, fixed: direct ? null : fixed, direct });
  }
  // A self-loop with no ports set is drawn once every other connector is down, clear of them.
  const isFreeLoop = (item: Pending): boolean =>
    item.from === item.to &&
    !item.fixed &&
    (item.element.fromPort ?? "auto") === "auto" &&
    (item.element.toPort ?? "auto") === "auto";

  // Spread connectors that share a side of the same node so they do not overlap at the port.
  const portUsers = new Map<string, { key: string; along: number }[]>();
  const portKey = (nodeId: string, side: Side): string => `${nodeId}|${side}`;
  pending.forEach((item, index) => {
    if (item.fixed || item.direct || isFreeLoop(item)) return;
    for (const [node, side, other] of [
      [item.from, item.fromSide, item.to],
      [item.to, item.toSide, item.from],
    ] as const) {
      const key = portKey(node.id, side);
      const otherCenter = center(other.box);
      const along = side === "left" || side === "right" ? otherCenter.y : otherCenter.x;
      const list = portUsers.get(key) ?? [];
      list.push({ key: `${index}|${node === item.from ? "from" : "to"}`, along });
      portUsers.set(key, list);
    }
  });
  const portOffsets = new Map<string, number>();
  for (const [key, users] of portUsers) {
    const [nodeId, side] = key.split("|") as [string, Side];
    const node = nodeById.get(nodeId)!;
    const sideLength = side === "left" || side === "right" ? node.box.height : node.box.width;
    const spacing = Math.min(12, (sideLength * 0.7) / Math.max(1, users.length - 1));
    users.sort((p, q) => p.along - q.along);
    users.forEach((user, index) =>
      portOffsets.set(user.key, (index - (users.length - 1) / 2) * spacing),
    );
  }

  const edges: LaidOutEdge[] = [];
  const used: Segment[] = [];
  pending.forEach((item, index) => {
    const { element, from, to } = item;
    const style = edgeStyle(element, theme);
    let points: Point[];
    let route: LaidOutEdge["route"];
    if (isFreeLoop(item)) {
      points = [];
      route = "auto";
    } else if (item.direct) {
      points = directRoute(from, to, item.direct);
      route = "auto";
    } else if (item.fixed) {
      points = simplifyPolyline(item.fixed);
      route = "preserved";
    } else {
      // A node's own group is reached from inside: leave or arrive moving toward its wall.
      const fromInsideTo = isAncestor(nodeById, to.id, from);
      const toInsideFrom = isAncestor(nodeById, from.id, to);
      const request = (fromSide: Side, toSide: Side, offsets: boolean, window: Box | null) => {
        const start = portAnchor(
          from,
          fromSide,
          offsets ? (portOffsets.get(`${index}|from`) ?? 0) : 0,
        );
        const end = portAnchor(to, toSide, offsets ? (portOffsets.get(`${index}|to`) ?? 0) : 0);
        const startDir = SIDES[toInsideFrom ? oppositeSide(fromSide) : fromSide];
        const endDir = SIDES[fromInsideTo ? oppositeSide(toSide) : toSide];
        const stub = stubFor(start, startDir, end, endDir);
        // The router keeps `margin` px clear of obstacles; shrink the endpoints' own boxes
        // so the port stubs still clear them when the stub is short.
        const ownShrink = Math.max(0, DEFAULT_ROUTE_OPTIONS.margin - stub + 1);
        const obstacles: Box[] = [];
        for (const node of nodes) {
          const own = (node === from || node === to) && node.kind !== "group";
          for (const obstacle of node.obstacles) {
            if (window && !intersects(inflate(obstacle, DEFAULT_ROUTE_OPTIONS.margin), window))
              continue;
            if (own) {
              const shrunk = inflate(obstacle, -ownShrink);
              if (shrunk.width > 0 && shrunk.height > 0) obstacles.push(shrunk);
              continue;
            }
            if (
              containsPoint(inflate(obstacle, 2), start) ||
              containsPoint(inflate(obstacle, 2), end)
            )
              continue;
            obstacles.push(obstacle);
          }
        }
        const nearby = window
          ? used.filter((segment) =>
              intersects(
                {
                  x: Math.min(segment.a.x, segment.b.x),
                  y: Math.min(segment.a.y, segment.b.y),
                  width: Math.abs(segment.a.x - segment.b.x),
                  height: Math.abs(segment.a.y - segment.b.y),
                },
                window,
              ),
            )
          : used;
        return {
          start,
          startDir,
          end,
          endDir,
          obstacles,
          used: nearby,
          stub,
          ...(window ? { bounds: window } : {}),
        };
      };
      const preferredEnds = request(item.fromSide, item.toSide, true, null);
      const windows = routeWindows(preferredEnds.start, preferredEnds.end);
      let routed: Point[] | null = null;
      for (const window of windows) {
        routed = routeOrthogonal(request(item.fromSide, item.toSide, true, window));
        if (routed) break;
      }
      // Other port sides are a last resort; keep their searches small so a node with no
      // clear route costs a bounded amount of time.
      // A port can be boxed in by a neighbor; try the other sides the element's ports allow.
      if (!routed) {
        const fromSides =
          element.fromPort && element.fromPort !== "auto" ? [item.fromSide] : ALL_SIDES;
        const toSides = element.toPort && element.toPort !== "auto" ? [item.toSide] : ALL_SIDES;
        let best: Point[] | null = null;
        for (const fromSide of fromSides) {
          for (const toSide of toSides) {
            if (fromSide === item.fromSide && toSide === item.toSide) continue;
            if (from === to && fromSide === toSide) continue;
            const candidate = routeOrthogonal({
              ...request(fromSide, toSide, false, windows[1]!),
              maxExpansions: 60_000,
            });
            if (candidate && (!best || polylineLength(candidate) < polylineLength(best)))
              best = candidate;
          }
        }
        routed = best;
      }
      points = routed ?? elbowRoute(preferredEnds, preferredEnds.stub);
      route = routed ? "auto" : "fallback";
    }
    if (!item.direct) points = attachToOutlines(points, from, to);
    used.push(...segmentsOf(points));
    edges.push({
      id: element.id,
      element,
      from: from.id,
      to: to.id,
      points,
      ...style,
      startArrow: arrowheadOf(element.startArrowhead, null),
      endArrow: arrowheadOf(element.endArrowhead, "triangle"),
      label: null,
      route,
    });
  });
  pending.forEach((item, index) => {
    if (!isFreeLoop(item)) return;
    const points = attachToOutlines(routeSelfLoop(item.from, nodes, used), item.from, item.to);
    edges[index]!.points = points;
    used.push(...segmentsOf(points));
  });

  const labelAvoid = nodes.flatMap((node) => node.obstacles);
  // A label on a divider's rule would hide the boundary it marks.
  const rules = nodes.flatMap((node) =>
    node.kind === "divider" ? [{ a: node.start, b: node.end }] : [],
  );
  const placed: Box[] = [];
  for (const edge of edges) {
    const text = edge.element.label;
    if (!text) continue;
    const others = [
      ...edges.filter((other) => other !== edge).flatMap((other) => segmentsOf(other.points)),
      ...rules,
    ];
    const ends = [edge.from, edge.to].map((id) => nodeById.get(id)!.box);
    edge.label = placeLabel(edge, text, theme, labelAvoid, placed, others, ends);
    placed.push(edge.label.box);
  }

  const padding = options.padding ?? 32;
  const content = union([
    ...nodes.map((node) => node.bbox),
    ...edges.flatMap((edge) =>
      edge.points.map((point) => ({ x: point.x, y: point.y, width: 0, height: 0 })),
    ),
    ...placed,
  ]);
  const bounds = inflate(content, padding);
  return {
    title: diagram.title,
    theme,
    nodes,
    nodeById,
    edges,
    bounds,
    missingIcons,
    danglingEdges,
  };
}

function stripUndefined<T extends object>(value: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined),
  ) as Partial<T>;
}
