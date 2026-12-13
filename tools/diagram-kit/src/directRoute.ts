import { type Box, type Point, center } from "./geometry.js";
import type { LaidOutNode } from "./measure.js";
import { meetOutline, nodeOutline } from "./outline.js";

/** Points sampled along an `arc` connector; the renderer smooths the polyline through them. */
const ARC_SAMPLES = 16;
/** How far an arc bows from the straight line, as a share of the line's length. */
const ARC_BEND = 0.2;

function boxPolygon(box: Box): Point[] {
  return [
    { x: box.x, y: box.y },
    { x: box.x + box.width, y: box.y },
    { x: box.x + box.width, y: box.y + box.height },
    { x: box.x, y: box.y + box.height },
  ];
}

/** Where a line from the node's center heading for `toward` crosses the node's outline. */
function exitPoint(node: LaidOutNode, toward: Point): Point {
  const from = center(node.box);
  const behind = { x: 2 * from.x - toward.x, y: 2 * from.y - toward.y };
  return meetOutline(from, behind, nodeOutline(node) ?? boxPolygon(node.box));
}

/**
 * Route for a freeform `straight` or `arc` connector: a line between the two
 * outlines along the line joining the centers, or a curve that bows to the
 * left of the direction of travel. Neither avoids other nodes, as in Eraser.
 */
export function directRoute(from: LaidOutNode, to: LaidOutNode, style: "straight" | "arc"): Point[] {
  const a = center(from.box);
  const b = center(to.box);
  if (style === "straight") return [exitPoint(from, b), exitPoint(to, a)];
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const bend = length * ARC_BEND;
  const control = {
    x: (a.x + b.x) / 2 + ((b.y - a.y) / length) * bend,
    y: (a.y + b.y) / 2 - ((b.x - a.x) / length) * bend,
  };
  const start = exitPoint(from, control);
  const end = exitPoint(to, control);
  const points: Point[] = [];
  for (let i = 0; i <= ARC_SAMPLES; i++) {
    const t = i / ARC_SAMPLES;
    const u = 1 - t;
    points.push({
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y,
    });
  }
  return points;
}
