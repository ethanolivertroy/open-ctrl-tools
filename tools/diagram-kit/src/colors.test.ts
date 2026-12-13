import { describe, expect, it } from "vitest";

import { resolveColor, tint } from "./colors.js";

describe("resolveColor", () => {
  it.each([
    [undefined, undefined],
    ["", undefined],
    ["#abc", "#ABC"],
    [' "#1a2b3c" ', "#1A2B3C"],
    ["Blue", "#3F72B8"],
    ["grey", "#6B7280"],
    ["#12", undefined],
    ["#ggg", undefined],
    ["chartreuse", undefined],
    ["url(#x)", undefined],
  ])("resolves %j to %j", (value, expected) => {
    expect(resolveColor(value)).toBe(expected);
  });
});

describe("tint", () => {
  it("mixes six- and three-digit hex colors with white", () => {
    expect(tint("#000000", 0.5)).toBe("#808080");
    expect(tint("#fff", 0.3)).toBe("#FFFFFF");
    expect(tint("#3F72B8", 0)).toBe("#3F72B8");
    expect(tint("#f00", 1)).toBe("#FFFFFF");
  });

  it("returns colors it cannot parse unchanged", () => {
    expect(tint("#12345678", 0.5)).toBe("#12345678");
    expect(tint("red", 0.5)).toBe("red");
  });
});
