import { describe, expect, it } from "vitest";

import { stripBidiControls, stripBidiControlsDeep } from "./bidi.js";
import { importDrawio } from "./drawio.js";
import { importEraserCode } from "./eraser.js";
import { renderDiagram } from "./index.js";
import { parseDiagram } from "./schema.js";

const CONTROLS = [
  "\u202A",
  "\u202B",
  "\u202C",
  "\u202D",
  "\u202E",
  "\u2066",
  "\u2067",
  "\u2068",
  "\u2069",
];
const ANY_CONTROL = /[\u202A-\u202E\u2066-\u2069]/;

describe("bidi controls", () => {
  it("removes every embedding, override, and isolate control and nothing else", () => {
    expect(stripBidiControls(`a${CONTROLS.join("")}b`)).toBe("ab");
    expect(stripBidiControls("\u200E\u05D0 \u0627 caf\u00E9")).toBe(
      "\u200E\u05D0 \u0627 caf\u00E9",
    );
    expect(
      stripBidiControlsDeep({ "k\u202E": ["x\u2066", 3, null, { y: "z\u202D" }], n: true }),
    ).toEqual({ k: ["x", 3, null, { y: "z" }], n: true });
  });

  it("keeps an override in an Eraser label out of the rendered SVG", async () => {
    const diagram = importEraserCode("safe\u202Eevil > other: go\u2067", "flowchart");
    expect(JSON.stringify(diagram)).not.toMatch(ANY_CONTROL);
    const { svg } = await renderDiagram(diagram, { format: "svg" });
    expect(svg).not.toMatch(ANY_CONTROL);
    expect(svg).toContain("safeevil");
  });

  it("drops overrides from draw.io labels", () => {
    const diagram = importDrawio(
      '<mxfile><diagram name="p"><mxGraphModel><root><mxCell id="0"/><mxCell id="1" parent="0"/>' +
        '<mxCell id="a" value="Pay &#x202E;0001$" vertex="1" parent="1">' +
        '<mxGeometry x="0" y="0" width="80" height="40" as="geometry"/></mxCell>' +
        "</root></mxGraphModel></diagram></mxfile>",
    );
    expect(JSON.stringify(diagram)).not.toMatch(ANY_CONTROL);
    expect(JSON.stringify(diagram)).toContain("Pay 0001$");
  });

  it("drops overrides from hand-written diagram JSON", () => {
    const diagram = parseDiagram({
      elements: [{ tag: "Shape", id: "a", x: 0, y: 0, text: "approved\u202Edenied" }],
    });
    expect(diagram.elements[0]).toMatchObject({ text: "approveddenied" });
  });
});
