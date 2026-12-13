import { describe, expect, it } from "vitest";

import { SvgParseError, parseSvg, serializeSvg, styleDeclarations, walk } from "./svgTree.js";

describe("parseSvg", () => {
  it("round-trips names, attributes, and escaped text", () => {
    const source =
      '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">' +
      '<use xlink:href="#a" data-x="1 &amp; 2"/><text>a &lt; b &amp; c</text></svg>';
    const { root } = parseSvg(source);
    expect(root.attrs.get("viewBox")).toBe("0 0 10 10");
    const use = [...walk(root)].find((element) => element.name === "use")!;
    expect(use.attrs.get("xlink:href")).toBe("#a");
    expect(use.attrs.get("data-x")).toBe("1 & 2");
    expect(serializeSvg(root)).toBe(source.replace("</text></svg>", "</text></svg>"));
  });

  it("reads CDATA as text and writes it back escaped", () => {
    const { root } = parseSvg("<svg><style><![CDATA[a > b { fill: red }]]></style></svg>");
    const style = root.children[0];
    expect(style?.type === "element" && style.children[0]).toEqual({ type: "text", value: "a > b { fill: red }" });
    expect(serializeSvg(root)).toBe("<svg><style>a &gt; b { fill: red }</style></svg>");
  });

  it("drops a DOCTYPE without expanding the entities it declares", () => {
    const source =
      '<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY lol "lol"><!ENTITY lol2 "&lol;&lol;">]><svg><text>&lol2;</text></svg>';
    const { root } = parseSvg(source);
    expect(serializeSvg(root)).toBe("<svg><text>&amp;lol2;</text></svg>");
  });

  it("records processing instructions and drops comments", () => {
    const parsed = parseSvg('<?plantuml-src SoWkIImgAStDuN?><svg><!-- secret --><g/></svg><?plantuml 1.2026.9?>');
    expect(parsed.instructions).toEqual(["plantuml-src", "plantuml"]);
    expect(parsed.comments).toBe(1);
    expect(serializeSvg(parsed.root)).toBe("<svg><g/></svg>");
  });

  it("recovers from stray characters and unclosed tags without stalling", () => {
    const start = Date.now();
    const { root } = parseSvg('<svg width="10" " = ><g><rect x="1" / ></svg>');
    expect(Date.now() - start).toBeLessThan(1000);
    expect([...walk(root)].map((element) => element.name)).toEqual(["svg", "g", "rect"]);
  });

  it("rejects a document whose root is not <svg>", () => {
    expect(() => parseSvg("<html><svg/></html>")).toThrow(SvgParseError);
    expect(() => parseSvg("not xml")).toThrow(SvgParseError);
  });
});

describe("styleDeclarations", () => {
  it("splits on semicolons outside parentheses and quotes", () => {
    expect(styleDeclarations('fill:red; src:url("data:x;base64,AA"); font-family:"a;b"')).toEqual([
      ["fill", "red"],
      ["src", 'url("data:x;base64,AA")'],
      ["font-family", '"a;b"'],
    ]);
  });
});
