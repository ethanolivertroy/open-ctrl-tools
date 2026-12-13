import { describe, expect, it } from "vitest";

import { applyStylesheet, parseStylesheet } from "./stylesheet.js";
import { type SvgElement, parseSvg, styleDeclarations, walk } from "./svgTree.js";

/** Each element's resulting style, by id, as a property map. */
function styled(markup: string, css: string): Map<string, Record<string, string> | undefined> {
  const { root } = parseSvg(markup);
  applyStylesheet(root, parseStylesheet(css));
  const out = new Map<string, Record<string, string> | undefined>();
  for (const element of walk(root)) {
    const style = element.attrs.get("style");
    if (element.attrs.get("id"))
      out.set(element.attrs.get("id")!, style === undefined ? undefined : Object.fromEntries(styleDeclarations(style)));
  }
  return out;
}

describe("parseStylesheet", () => {
  it("drops at-rules, comments, and selectors a static picture never matches", () => {
    const sheet = parseStylesheet(`
      /* a { fill: red } */
      @import url("https://example.com/x.css");
      @font-face { font-family: f; src: url("data:font/woff;base64,AA;BB"); }
      @media print { .a { fill: blue } }
      .a:hover { fill: green }
      .b + .c { fill: green }
      .a, .b:hover { stroke: black }
    `);
    expect(sheet.atRules).toEqual(["import", "font-face", "media"]);
    expect(sheet.rules).toHaveLength(1);
    expect(sheet.rules[0]!.selectors).toHaveLength(1);
    expect(sheet.skippedSelectors).toBe(3);
  });
});

describe("applyStylesheet", () => {
  it("matches type, class, id, attribute, :root, descendant, and child selectors", () => {
    const result = styled(
      '<svg id="root" class="d2-1"><g id="g" class="shape"><rect id="r" class="fill-B1 big" data-k="v1 v2"/></g><text id="t" class="text"/></svg>',
      `
      .d2-1 .fill-B1 { fill: #0D32B2 }
      g > rect.big { stroke: red }
      #t { font-size: 12px }
      [data-k~="v2"] { opacity: 0.5 }
      [data-k="v1 v2"] > x, g [data-k="v1 v2"] { stroke-width: 3 }
      :root { color: navy }
      svg > rect { fill: never }
      `,
    );
    expect(result.get("r")).toEqual({ fill: "#0D32B2", stroke: "red", opacity: "0.5", "stroke-width": "3" });
    expect(result.get("t")).toEqual({ "font-size": "12px" });
    expect(result.get("root")).toEqual({ color: "navy" });
    expect(result.get("g")).toBeUndefined();
  });

  it("orders by specificity then source order; inline style beats the sheet except !important", () => {
    const result = styled(
      '<svg><rect id="a" class="x" style="stroke:blue;fill:inline"/><rect id="b" class="x y"/></svg>',
      `
      #a { fill: by-id }
      .x { fill: by-class; stroke: green !important }
      rect { fill: by-type }
      .x.y { fill: two-classes }
      .y { fill: later-class }
      `,
    );
    expect(result.get("a")).toEqual({ fill: "inline", stroke: "green" });
    expect(result.get("b")).toEqual({ fill: "two-classes", stroke: "green" });
  });

  it("leaves elements without a matching rule unchanged", () => {
    const { root } = parseSvg('<svg><rect fill="red"/></svg>');
    expect(applyStylesheet(root, parseStylesheet(".none { fill: blue }"))).toBe(0);
    const rect = root.children[0] as SvgElement;
    expect(rect.attrs.has("style")).toBe(false);
  });
});
