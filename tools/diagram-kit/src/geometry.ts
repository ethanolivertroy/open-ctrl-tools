export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function right(box: Box): number {
  return box.x + box.width;
}

export function bottom(box: Box): number {
  return box.y + box.height;
}

export function center(box: Box): Point {
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export function union(boxes: readonly Box[]): Box {
  if (boxes.length === 0) return { x: 0, y: 0, width: 0, height: 0 };
  let x1 = Infinity;
  let y1 = Infinity;
  let x2 = -Infinity;
  let y2 = -Infinity;
  for (const box of boxes) {
    x1 = Math.min(x1, box.x);
    y1 = Math.min(y1, box.y);
    x2 = Math.max(x2, right(box));
    y2 = Math.max(y2, bottom(box));
  }
  return { x: x1, y: y1, width: x2 - x1, height: y2 - y1 };
}

export function inflate(box: Box, by: number): Box {
  return { x: box.x - by, y: box.y - by, width: box.width + by * 2, height: box.height + by * 2 };
}

/** Area of the intersection; zero when the boxes only touch. */
export function overlapArea(a: Box, b: Box): number {
  const w = Math.min(right(a), right(b)) - Math.max(a.x, b.x);
  const h = Math.min(bottom(a), bottom(b)) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

export function contains(outer: Box, inner: Box, tolerance = 0): boolean {
  return (
    inner.x >= outer.x - tolerance &&
    inner.y >= outer.y - tolerance &&
    right(inner) <= right(outer) + tolerance &&
    bottom(inner) <= bottom(outer) + tolerance
  );
}

export function containsPoint(box: Box, point: Point): boolean {
  return point.x > box.x && point.x < right(box) && point.y > box.y && point.y < bottom(box);
}

/** True when an axis-aligned segment passes through the open interior of the box. */
export function segmentCrossesBox(a: Point, b: Point, box: Box): boolean {
  const x1 = Math.min(a.x, b.x);
  const x2 = Math.max(a.x, b.x);
  const y1 = Math.min(a.y, b.y);
  const y2 = Math.max(a.y, b.y);
  if (x1 === x2) {
    return x1 > box.x && x1 < right(box) && y2 > box.y && y1 < bottom(box);
  }
  if (y1 === y2) {
    return y1 > box.y && y1 < bottom(box) && x2 > box.x && x1 < right(box);
  }
  return x2 > box.x && x1 < right(box) && y2 > box.y && y1 < bottom(box);
}

export function simplifyPolyline(points: readonly Point[]): Point[] {
  const deduped: Point[] = [];
  for (const point of points) {
    const last = deduped[deduped.length - 1];
    if (!last || Math.abs(last.x - point.x) > 0.01 || Math.abs(last.y - point.y) > 0.01) {
      deduped.push({ x: point.x, y: point.y });
    }
  }
  const out: Point[] = [];
  for (const point of deduped) {
    const a = out[out.length - 2];
    const b = out[out.length - 1];
    if (a && b) {
      const collinearX = Math.abs(a.x - b.x) < 0.01 && Math.abs(b.x - point.x) < 0.01;
      const collinearY = Math.abs(a.y - b.y) < 0.01 && Math.abs(b.y - point.y) < 0.01;
      if (collinearX || collinearY) {
        out[out.length - 1] = point;
        continue;
      }
    }
    out.push(point);
  }
  return out;
}

/** Total length over which two orthogonal polylines run along the same line. */
export function sharedLength(a: readonly Point[], b: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < a.length; i++) {
    const p = a[i - 1]!;
    const q = a[i]!;
    for (let j = 1; j < b.length; j++) {
      const r = b[j - 1]!;
      const s = b[j]!;
      const horizontal = Math.abs(p.y - q.y) < 0.5 && Math.abs(r.y - s.y) < 0.5;
      const vertical = Math.abs(p.x - q.x) < 0.5 && Math.abs(r.x - s.x) < 0.5;
      if (horizontal && Math.abs(p.y - r.y) < 1) {
        const overlap =
          Math.min(Math.max(p.x, q.x), Math.max(r.x, s.x)) -
          Math.max(Math.min(p.x, q.x), Math.min(r.x, s.x));
        if (overlap > 0) total += overlap;
      } else if (vertical && Math.abs(p.x - r.x) < 1) {
        const overlap =
          Math.min(Math.max(p.y, q.y), Math.max(r.y, s.y)) -
          Math.max(Math.min(p.y, q.y), Math.min(r.y, s.y));
        if (overlap > 0) total += overlap;
      }
    }
  }
  return total;
}

export function polylineLength(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

/** Length of the segment from `a` to `b` that runs through the open interior of the box. */
export function lengthInBox(a: Point, b: Point, box: Box): number {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, q] of [
    [-dx, a.x - box.x],
    [dx, right(box) - a.x],
    [-dy, a.y - box.y],
    [dy, bottom(box) - a.y],
  ] as const) {
    if (Math.abs(p) < 1e-9) {
      if (q <= 0) return 0;
      continue;
    }
    const t = q / p;
    if (p < 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
  }
  return t1 > t0 ? (t1 - t0) * Math.hypot(dx, dy) : 0;
}

/** Run at each end of a connector that its arrowhead covers, with a little room around the tip. */
export const ARROW_RUN = 18;
/** Length of its own connector a label should leave showing, so the line still reads as one. */
export const MIN_VISIBLE_LINE = 20;

/**
 * What a label box leaves of its own connector: the length still showing, and
 * whether it covers the run an arrowhead sits on at either end.
 */
export function lineUnderLabel(
  points: readonly Point[],
  box: Box,
  arrowAt: { start: boolean; end: boolean },
): { covered: number; visible: number; hidesArrow: boolean } {
  const inner = inflate(box, -1);
  let covered = 0;
  for (let i = 1; i < points.length; i++) covered += lengthInBox(points[i - 1]!, points[i]!, inner);
  const coversRun = (run: readonly Point[]): boolean => {
    let left = ARROW_RUN;
    for (let i = 1; i < run.length && left > 0; i++) {
      const a = run[i - 1]!;
      const b = run[i]!;
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const t = Math.min(1, left / Math.max(length, 1e-9));
      if (lengthInBox(a, { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }, inner) > 0.5)
        return true;
      left -= length;
    }
    return false;
  };
  const hidesArrow =
    (arrowAt.end && coversRun([...points].reverse())) || (arrowAt.start && coversRun(points));
  return { covered, visible: polylineLength(points) - covered, hidesArrow };
}
