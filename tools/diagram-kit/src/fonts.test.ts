import { describe, expect, it } from "vitest";

import {
  measureText,
  missingGlyphs,
  nearestWeight,
  substituteMissingGlyphs,
  wrapText,
} from "./fonts.js";

describe("measureText", () => {
  it("scales with font size and weight", () => {
    const regular = measureText("Architecture", 14, 400);
    expect(regular).toBeGreaterThan(60);
    expect(measureText("Architecture", 28, 400)).toBeCloseTo(regular * 2, 5);
    expect(measureText("Architecture", 14, 700)).toBeGreaterThan(regular);
    expect(measureText("", 14)).toBe(0);
  });

  it("snaps weights to the bundled faces", () => {
    expect(nearestWeight(300)).toBe(400);
    expect(nearestWeight(500)).toBe(500);
    expect(nearestWeight(600)).toBe(600);
    expect(nearestWeight(900)).toBe(700);
  });
});

describe("wrapText", () => {
  it("keeps explicit newlines and wraps long paragraphs", () => {
    const lines = wrapText(
      "short\nthis paragraph is long enough that it has to wrap",
      14,
      400,
      120,
    );
    expect(lines[0]).toBe("short");
    expect(lines.length).toBeGreaterThan(3);
    for (const line of lines) expect(measureText(line, 14, 400)).toBeLessThanOrEqual(120);
  });

  it("keeps spacing on lines that already fit", () => {
    expect(wrapText("1  SQL, TLS", 12, 500, 300)).toEqual(["1  SQL, TLS"]);
  });

  it("leaves a single over-long word on its own line", () => {
    expect(wrapText("supercalifragilistic", 14, 400, 20)).toEqual(["supercalifragilistic"]);
  });
});

describe("missingGlyphs", () => {
  it("lists each character the bundled faces cannot draw once", () => {
    expect(missingGlyphs("Encrypted 🔒 数据 🔒")).toEqual(["🔒", "数", "据"]);
  });

  it("accepts Latin, Greek, Cyrillic, arrows, and marks Inter draws", () => {
    expect(missingGlyphs("Zürich Łódź αβγ Жя → ⇒ ✓ ✗ • ≥ € ½\t\n")).toEqual([]);
  });

  it("ignores variation selectors and joiners inside emoji sequences", () => {
    expect(missingGlyphs("⚠️")).toEqual([]);
    expect(missingGlyphs("👩‍💻")).toEqual(["👩", "💻"]);
  });

  it("finds nothing left after substitution", () => {
    expect(missingGlyphs(substituteMissingGlyphs("┌─┐ ✔ ✘ ⋯"))).toEqual([]);
  });
});
