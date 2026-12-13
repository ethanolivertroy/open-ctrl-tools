import { type Box, type Point, bottom, right } from "./geometry.js";
import type { LaidOutNode } from "./measure.js";
import type { ShapeElement } from "./schema.js";

export type ShapeKind = NonNullable<ShapeElement["shape"]>;

/** Corners of the outlines drawn as polygons; null for outlines with curves. */
export function shapePolygon(shape: ShapeKind, box: Box): Point[] | null {
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  const cy = y + h / 2;
  switch (shape) {
    case "diamond":
      return [
        { x: cx, y },
        { x: x + w, y: cy },
        { x: cx, y: y + h },
        { x, y: cy },
      ];
    case "hexagon": {
      const inset = Math.min(h / 2, w * 0.15);
      return [
        { x: x + inset, y },
        { x: x + w - inset, y },
        { x: x + w, y: cy },
        { x: x + w - inset, y: y + h },
        { x: x + inset, y: y + h },
        { x, y: cy },
      ];
    }
    case "parallelogram": {
      const skew = Math.min(h * 0.5, w * 0.15);
      return [
        { x: x + skew, y },
        { x: x + w, y },
        { x: x + w - skew, y: y + h },
        { x, y: y + h },
      ];
    }
    case "trapezoid": {
      const inset = w * 0.15;
      return [
        { x: x + inset, y },
        { x: x + w - inset, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    }
    case "triangle":
      return [
        { x: cx, y },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    case "note": {
      const fold = noteFold(box);
      return [
        { x, y },
        { x: x + w - fold, y },
        { x: x + w, y: y + fold },
        { x: x + w, y: y + h },
        { x, y: y + h },
      ];
    }
    case "star": {
      const points: Point[] = [];
      for (let i = 0; i < 10; i++) {
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        const radius = i % 2 === 0 ? 1 : 0.45;
        points.push({
          x: cx + Math.cos(angle) * (w / 2) * radius,
          y: cy + Math.sin(angle) * (h / 2) * radius,
        });
      }
      return points;
    }
    case "rectangle":
    case "rounded":
    case "pill":
    case "oval":
    case "ellipse":
    case "cylinder":
    case "document":
    case "datastore":
      return null;
    default: {
      const exhaustive: never = shape;
      throw new Error(`unknown shape ${String(exhaustive)}`);
    }
  }
}

/** Rounded corner radius the renderer draws for each rectangle-based outline. */
export function cornerRadius(shape: "rectangle" | "rounded" | "pill", box: Box): number {
  switch (shape) {
    case "rectangle":
      return 2;
    case "rounded":
      return 10;
    case "pill":
      return box.height / 2;
    default: {
      const exhaustive: never = shape;
      throw new Error(`unknown shape ${String(exhaustive)}`);
    }
  }
}

const ARC_STEPS = 16;

function arc(
  center: Point,
  rx: number,
  ry: number,
  from: number,
  to: number,
  steps = ARC_STEPS,
): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const angle = from + ((to - from) * i) / steps;
    points.push({ x: center.x + Math.cos(angle) * rx, y: center.y + Math.sin(angle) * ry });
  }
  return points;
}

function quadratic(start: Point, control: Point, end: Point, steps = ARC_STEPS): Point[] {
  const points: Point[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    points.push({
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    });
  }
  return points;
}

function roundedRect(box: Box, radius: number): Point[] {
  // Matches SVG: a specified rx also sets ry, then each is capped at half the side.
  const rx = Math.min(radius, box.width / 2);
  const ry = Math.min(radius, box.height / 2);
  const x2 = right(box);
  const y2 = bottom(box);
  return [
    ...arc({ x: x2 - rx, y: box.y + ry }, rx, ry, -Math.PI / 2, 0),
    ...arc({ x: x2 - rx, y: y2 - ry }, rx, ry, 0, Math.PI / 2),
    ...arc({ x: box.x + rx, y: y2 - ry }, rx, ry, Math.PI / 2, Math.PI),
    ...arc({ x: box.x + rx, y: box.y + ry }, rx, ry, Math.PI, (Math.PI * 3) / 2),
  ];
}

/**
 * The drawn outline as a closed polygon, curves sampled to well under a pixel,
 * or null when the outline is its bounding box.
 */
export function outlinePolygon(shape: ShapeKind, box: Box): Point[] | null {
  const polygon = shapePolygon(shape, box);
  if (polygon) return polygon;
  const { x, y, width: w, height: h } = box;
  const cx = x + w / 2;
  switch (shape) {
    case "rectangle":
    case "datastore":
      return null;
    case "rounded":
    case "pill":
      return roundedRect(box, cornerRadius(shape, box));
    case "oval":
    case "ellipse":
      return arc({ x: cx, y: y + h / 2 }, w / 2, h / 2, 0, Math.PI * 2, ARC_STEPS * 4).slice(1);
    case "cylinder": {
      const ry = cylinderCapRadius(box);
      return [
        ...arc({ x: cx, y: y + ry }, w / 2, ry, Math.PI, Math.PI * 2, ARC_STEPS * 2),
        ...arc({ x: cx, y: y + h - ry }, w / 2, ry, 0, Math.PI, ARC_STEPS * 2),
      ];
    }
    case "document": {
      const wave = documentWave(box);
      const base = y + h - wave;
      return [
        { x, y },
        { x: x + w, y },
        ...quadratic(
          { x: x + w, y: base },
          { x: x + w * 0.75, y: base - wave * 2 },
          { x: cx, y: base },
        ),
        ...quadratic(
          { x: cx, y: base },
          { x: x + w * 0.25, y: base + wave * 2 },
          { x, y: base },
        ).slice(1),
      ];
    }
    case "diamond":
    case "hexagon":
    case "parallelogram":
    case "trapezoid":
    case "triangle":
    case "note":
    case "star":
      return null;
    default: {
      const exhaustive: never = shape;
      throw new Error(`unknown shape ${String(exhaustive)}`);
    }
  }
}

/** The outline connectors attach to, when it is not the node's box. */
export function nodeOutline(node: LaidOutNode): Point[] | null {
  return node.kind === "shape" ? outlinePolygon(node.element.shape ?? "rounded", node.box) : null;
}

/** Vertical radius of a cylinder's elliptical caps. */
export function cylinderCapRadius(box: Box): number {
  return Math.min(12, box.height * 0.12);
}

/** Depth of a document's wavy bottom edge. */
export function documentWave(box: Box): number {
  return box.height * 0.08;
}

/** Size of a note's folded top-right corner, as in the GRC house style. */
export function noteFold(box: Box): number {
  return Math.min(14, box.width / 3, box.height / 3);
}

function cross(a: Point, b: Point): number {
  return a.x * b.y - a.y * b.x;
}

/**
 * Follows the line from `previous` through `end` past `end` and returns where
 * it first meets the polygon, or `end` when it misses. A connector that stops
 * on a shape's bounding box then reaches the drawn outline.
 */
export function meetOutline(end: Point, previous: Point, polygon: readonly Point[]): Point {
  const length = Math.hypot(end.x - previous.x, end.y - previous.y);
  if (length < 1e-6) return end;
  const direction = { x: (end.x - previous.x) / length, y: (end.y - previous.y) / length };
  let nearest = Infinity;
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const edge = { x: q.x - p.x, y: q.y - p.y };
    const denominator = cross(direction, edge);
    if (Math.abs(denominator) < 1e-9) continue;
    const offset = { x: p.x - end.x, y: p.y - end.y };
    const t = cross(offset, edge) / denominator;
    const s = cross(offset, direction) / denominator;
    if (t >= -1e-6 && s >= -1e-9 && s <= 1 + 1e-9) nearest = Math.min(nearest, Math.max(0, t));
  }
  if (!Number.isFinite(nearest)) return end;
  return { x: end.x + direction.x * nearest, y: end.y + direction.y * nearest };
}

function distanceToSegment(point: Point, a: Point, b: Point): number {
  const along = { x: b.x - a.x, y: b.y - a.y };
  const squared = along.x * along.x + along.y * along.y;
  const t =
    squared < 1e-12
      ? 0
      : Math.max(0, Math.min(1, ((point.x - a.x) * along.x + (point.y - a.y) * along.y) / squared));
  return Math.hypot(point.x - (a.x + along.x * t), point.y - (a.y + along.y * t));
}

/** Inside the polygon and clear of its outline, so a line drawn on the outline is not inside. */
function insidePolygon(point: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i]!;
    const b = polygon[j]!;
    if (distanceToSegment(point, a, b) < 0.5) return false;
    if (a.y > point.y !== b.y > point.y) {
      const x = a.x + ((point.y - a.y) * (b.x - a.x)) / (b.y - a.y);
      if (point.x < x) inside = !inside;
    }
  }
  return inside;
}

/** Length of the segment from `a` to `b` that lies inside the polygon. */
export function lengthInside(a: Point, b: Point, polygon: readonly Point[]): number {
  const along = { x: b.x - a.x, y: b.y - a.y };
  const length = Math.hypot(along.x, along.y);
  if (length < 1e-6) return 0;
  const cuts = [0, 1];
  for (let i = 0; i < polygon.length; i++) {
    const p = polygon[i]!;
    const q = polygon[(i + 1) % polygon.length]!;
    const edge = { x: q.x - p.x, y: q.y - p.y };
    const denominator = cross(along, edge);
    if (Math.abs(denominator) < 1e-9) continue;
    const offset = { x: p.x - a.x, y: p.y - a.y };
    const t = cross(offset, edge) / denominator;
    const s = cross(offset, along) / denominator;
    if (t > 0 && t < 1 && s >= 0 && s <= 1) cuts.push(t);
  }
  cuts.sort((p, q) => p - q);
  let inside = 0;
  for (let i = 1; i < cuts.length; i++) {
    const mid = (cuts[i - 1]! + cuts[i]!) / 2;
    if (insidePolygon({ x: a.x + along.x * mid, y: a.y + along.y * mid }, polygon))
      inside += (cuts[i]! - cuts[i - 1]!) * length;
  }
  return inside;
}
