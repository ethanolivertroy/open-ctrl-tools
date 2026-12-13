import { describe, expect, it } from "vitest";

import { DiagramParseError, parseDiagram } from "../schema.js";
import { MAX_PNG_PIXELS, svgToPng } from "./png.js";

const canvas = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="10" height="10"/></svg>`;

describe("svgToPng", () => {
  it("renders a canvas inside the pixel budget", () => {
    const png = svgToPng(canvas(40, 30), { scale: 2 });
    expect(png.subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(png.readUInt32BE(16)).toBe(80);
    expect(png.readUInt32BE(20)).toBe(60);
  });

  it("refuses a canvas past the pixel budget before allocating it", () => {
    const side = Math.ceil(Math.sqrt(MAX_PNG_PIXELS)) + 1;
    expect(() => svgToPng(canvas(side, side), { scale: 1 })).toThrow(/pixel budget/);
  });

  it("counts the scale against the budget", () => {
    const side = Math.ceil(Math.sqrt(MAX_PNG_PIXELS) / 4) + 1;
    expect(() => svgToPng(canvas(side, side), { scale: 1 })).not.toThrow();
    expect(() => svgToPng(canvas(side, side), { scale: 4 })).toThrow(/lower --scale/);
  });
});

describe("fontSize ceiling", () => {
  it("rejects a Textbox or text block font size above 512", () => {
    for (const element of [
      { tag: "Textbox", id: "t", text: "Hi", x: 0, y: 0, fontSize: 1_000_000 },
      {
        tag: "Shape",
        id: "s",
        x: 0,
        y: 0,
        width: 100,
        height: 60,
        texts: [{ text: "Hi", fontSize: 513 }],
      },
    ]) {
      expect(() => parseDiagram({ elements: [element] })).toThrow(DiagramParseError);
    }
    expect(() =>
      parseDiagram({ elements: [{ tag: "Textbox", id: "t", text: "Hi", fontSize: 512 }] }),
    ).not.toThrow();
  });
});
