import { describe, expect, it } from "vitest";

import { expandMarkers } from "./markers.js";
import { type SvgElement, parseSvg, serializeSvg, walk } from "./svgTree.js";

function groups(root: SvgElement): SvgElement[] {
  return [...walk(root)].filter((element) => element.name === "g" && element.attrs.has("transform"));
}

describe("expandMarkers", () => {
  it("draws marker-end at the last vertex, turned along the line and scaled by stroke width", () => {
    const { root } = parseSvg(
      '<svg><defs><marker id="m" markerWidth="10" markerHeight="10" refX="9" refY="5" viewBox="0 0 20 20" orient="auto">' +
        '<path d="M0 0L10 5L0 10z" fill="context-stroke"/></marker></defs>' +
        '<line x1="0" y1="0" x2="0" y2="100" stroke="red" stroke-width="2" marker-end="url(#m)"/></svg>',
    );
    expect(expandMarkers(root)).toEqual({ placed: 1, missing: 0 });
    const [group] = groups(root);
    expect(group!.attrs.get("transform")).toBe("translate(0 100) rotate(90) scale(1) translate(-9 -5)");
    expect(serializeSvg(group!)).toContain('fill="red"');
    expect(serializeSvg(root)).not.toContain("<marker");
    expect(serializeSvg(root)).not.toContain("marker-end");
  });

  it("reverses auto-start-reverse at the start and uses user units when asked", () => {
    const { root } = parseSvg(
      '<svg><marker id="m" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M0 0L4 2L0 4z"/></marker>' +
        '<path d="M10 10 C 20 10, 30 10, 40 10" stroke-width="3" style="marker-start:url(#m)"/></svg>',
    );
    expandMarkers(root);
    expect(groups(root)[0]!.attrs.get("transform")).toBe("translate(10 10) rotate(180) scale(1) translate(0 0)");
  });

  it("places marker-mid at interior vertices along the bisector, after the element's own transform", () => {
    const { root } = parseSvg(
      '<svg><marker id="dot" orient="auto" markerUnits="userSpaceOnUse"><circle r="1"/></marker>' +
        '<polyline points="0 0 10 0 10 10" marker-mid="url(#dot)" transform="translate(5 5)"/></svg>',
    );
    expandMarkers(root);
    expect(groups(root).map((group) => group.attrs.get("transform"))).toEqual([
      "translate(5 5) translate(10 0) rotate(45) scale(1) translate(0 0)",
    ]);
  });

  it("counts references to markers that do not exist", () => {
    const { root } = parseSvg('<svg><line x2="5" marker-end="url(#gone)"/></svg>');
    expect(expandMarkers(root)).toEqual({ placed: 0, missing: 1 });
  });
});
