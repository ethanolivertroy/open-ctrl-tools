import { describe, expect, it } from "vitest";

import { lengthInside, meetOutline, outlinePolygon } from "./outline.js";

const box = { x: 0, y: 0, width: 200, height: 100 };
const diamond = outlinePolygon("diamond", box)!;

describe("outlinePolygon", () => {
  it("has no outline apart from the box for rectangles", () => {
    expect(outlinePolygon("rectangle", box)).toBeNull();
  });

  it("samples ovals on the ellipse", () => {
    for (const point of outlinePolygon("oval", box)!)
      expect(((point.x - 100) / 100) ** 2 + ((point.y - 50) / 50) ** 2).toBeCloseTo(1, 9);
  });

  it("cuts a note's folded corner, so a connector into that corner meets the fold", () => {
    const note = outlinePolygon("note", box)!;
    expect(note).toEqual([
      { x: 0, y: 0 },
      { x: 186, y: 0 },
      { x: 200, y: 14 },
      { x: 200, y: 100 },
      { x: 0, y: 100 },
    ]);
    const end = meetOutline({ x: 195, y: 0 }, { x: 195, y: -40 }, note);
    expect(end.y).toBeCloseTo(9, 9);
    expect(outlinePolygon("note", { x: 0, y: 0, width: 30, height: 24 })![1]).toEqual({
      x: 22,
      y: 0,
    });
  });
});

describe("meetOutline", () => {
  it("carries an end on the box along its last segment to the outline", () => {
    const end = meetOutline({ x: 60, y: 0 }, { x: 60, y: -40 }, diamond);
    expect(end.x).toBeCloseTo(60, 9);
    expect(end.y).toBeCloseTo(20, 9);
  });

  it("keeps an end that is already on the outline", () => {
    expect(meetOutline({ x: 60, y: 20 }, { x: 60, y: -40 }, diamond)).toEqual({ x: 60, y: 20 });
  });

  it("keeps the end when the line heads away from the outline", () => {
    expect(meetOutline({ x: 0, y: 0 }, { x: 10, y: 10 }, diamond)).toEqual({ x: 0, y: 0 });
  });
});

describe("lengthInside", () => {
  it("measures the part of a segment inside the outline", () => {
    expect(lengthInside({ x: -50, y: 50 }, { x: 250, y: 50 }, diamond)).toBeCloseTo(200, 6);
  });

  it("does not count a segment that stops on the outline", () => {
    expect(lengthInside({ x: 60, y: -40 }, { x: 60, y: 20 }, diamond)).toBeCloseTo(0, 6);
  });

  it("does not count a segment drawn along the outline", () => {
    const rounded = outlinePolygon("rounded", box)!;
    expect(lengthInside({ x: 0, y: 20 }, { x: 0, y: 80 }, rounded)).toBe(0);
  });
});
