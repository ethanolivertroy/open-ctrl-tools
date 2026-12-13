import { describe, expect, it } from "vitest";

import { type Point, polylineLength, segmentCrossesBox } from "./geometry.js";
import { elbowRoute, routeOrthogonal } from "./route.js";

function isOrthogonal(points: readonly Point[]): boolean {
  return points.slice(1).every((point, i) => point.x === points[i]!.x || point.y === points[i]!.y);
}

describe("routeOrthogonal", () => {
  it("draws a straight line when nothing is in the way", () => {
    const points = routeOrthogonal({
      start: { x: 0, y: 0 },
      startDir: 0,
      end: { x: 200, y: 0 },
      endDir: 2,
      obstacles: [],
      used: [],
    });
    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 200, y: 0 },
    ]);
  });

  it("detours around an obstacle on the direct line", () => {
    const obstacle = { x: 80, y: -30, width: 40, height: 60 };
    const points = routeOrthogonal({
      start: { x: 0, y: 0 },
      startDir: 0,
      end: { x: 200, y: 0 },
      endDir: 2,
      obstacles: [obstacle],
      used: [],
    })!;
    expect(points).not.toBeNull();
    expect(isOrthogonal(points)).toBe(true);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[points.length - 1]).toEqual({ x: 200, y: 0 });
    for (let i = 1; i < points.length; i++) {
      expect(segmentCrossesBox(points[i - 1]!, points[i]!, obstacle)).toBe(false);
    }
  });

  it("leaves and enters along the port directions", () => {
    const points = routeOrthogonal({
      start: { x: 0, y: 0 },
      startDir: 1,
      end: { x: 150, y: 120 },
      endDir: 3,
      obstacles: [],
      used: [],
    })!;
    expect(points[1]!.x).toBe(0);
    expect(points[1]!.y).toBeGreaterThan(0);
    expect(points[points.length - 2]!.x).toBe(150);
    expect(points[points.length - 2]!.y).toBeLessThan(120);
  });

  it("keeps a port a fraction of a pixel off a grid line on that line", () => {
    const points = routeOrthogonal({
      start: { x: 100, y: 30.4 },
      startDir: 0,
      end: { x: 300, y: 30 },
      endDir: 2,
      obstacles: [
        { x: 0, y: 0.4, width: 100, height: 60 },
        { x: 300, y: 0, width: 100, height: 60 },
      ],
      used: [],
    })!;
    expect(polylineLength(points)).toBeLessThan(201);
  });

  it("stays inside the bounds it is given", () => {
    const bounds = { x: -50, y: -80, width: 300, height: 160 };
    const points = routeOrthogonal({
      start: { x: 0, y: 0 },
      startDir: 0,
      end: { x: 200, y: 0 },
      endDir: 2,
      obstacles: [{ x: 80, y: -60, width: 40, height: 120 }],
      used: [],
      bounds,
    })!;
    expect(points).not.toBeNull();
    for (const point of points) {
      expect(point.x).toBeGreaterThanOrEqual(bounds.x);
      expect(point.y).toBeGreaterThanOrEqual(bounds.y);
      expect(point.y).toBeLessThanOrEqual(bounds.y + bounds.height);
    }
  });

  it("returns null when the start is boxed in", () => {
    const wall = { x: -100, y: -100, width: 200, height: 200 };
    expect(
      routeOrthogonal({
        start: { x: 0, y: 0 },
        startDir: 0,
        end: { x: 400, y: 0 },
        endDir: 2,
        obstacles: [wall],
        used: [],
      }),
    ).toBeNull();
  });
});

describe("elbowRoute", () => {
  it("connects facing ports with a Z shape", () => {
    const points = elbowRoute(
      { start: { x: 0, y: 0 }, startDir: 0, end: { x: 200, y: 100 }, endDir: 2 },
      16,
    );
    expect(isOrthogonal(points)).toBe(true);
    expect(points[0]).toEqual({ x: 0, y: 0 });
    expect(points[points.length - 1]).toEqual({ x: 200, y: 100 });
  });
});
