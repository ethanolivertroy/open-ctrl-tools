import { describe, expect, it } from "vitest";

import { DotSyntaxError, outline, quoteId, rewriteAttribute, rewriteHtml, tokenize } from "./dot.js";

describe("the DOT lexer", () => {
  it("skips comments, preprocessor lines, and quoted and HTML strings", () => {
    const source = [
      "# 1 \"generated.dot\"",
      "// digraph not_this {",
      "/* graph nor { this } */",
      'strict digraph "a { b" {',
      '  x [label="}" tooltip=<<B>}</B>>]',
      "}",
    ].join("\n");
    const tokens = tokenize(source);
    expect(tokens.map((token) => token.kind)).toEqual([
      "id", "id", "string", "punct", "id", "punct", "id", "punct", "string", "id", "punct", "html", "punct", "punct",
    ]);
    expect(tokens[2]!.value).toBe("a { b");
    expect(outline(source, tokens)).toMatchObject({ directed: true, graphCount: 1 });
  });

  it("reads escaped quotes and line continuations inside strings", () => {
    const [token] = tokenize('"provider[\\"aws\\"] \\\nnext"');
    expect(token!.value).toBe('provider["aws"] next');
  });

  it("finds the root graph's braces and counts top-level graphs", () => {
    const source = "graph G { subgraph cluster_a { a } }\ndigraph H { b }";
    const found = outline(source);
    expect(found).toMatchObject({ directed: false, graphCount: 2 });
    expect(source.slice(found.bodyStart, found.bodyEnd)).toBe(" subgraph cluster_a { a } ");
  });

  it("reports unclosed strings, comments, HTML, and braces with the line", () => {
    expect(() => tokenize('digraph {\n a [label="open]\n}')).toThrow(/unclosed string starting on line 2/);
    expect(() => tokenize("digraph {\n/* open")).toThrow(/unclosed comment starting on line 2/);
    expect(() => tokenize("digraph { a [label=<<B>open</B>] }")).toThrow(DotSyntaxError);
    expect(() => outline("digraph { a")).toThrow(/no closing }/);
    expect(() => outline("digraph { a } }")).toThrow(/unmatched } on line 1/);
    expect(() => outline("a -> b")).toThrow(/no graph or digraph/);
  });
});

describe("rewriteAttribute", () => {
  it("replaces every assignment, joined strings as a whole, and leaves names and strings alone", () => {
    const source = 'digraph { fontname = Arial; a [fontname="Times" + "-Bold", label="fontname=x"]; fontname }';
    const out = rewriteAttribute(source, "fontname", (value) => quoteId(`<${value}>`));
    expect(out).toBe('digraph { fontname = "<Arial>"; a [fontname="<Times-Bold>", label="fontname=x"]; fontname }');
  });

  it("quotes values with embedded quotes", () => {
    expect(quoteId('say "hi"')).toBe('"say \\"hi\\""');
  });
});

describe("rewriteHtml", () => {
  it("rewrites only HTML strings", () => {
    const out = rewriteHtml('a [label=<<FONT POINT-SIZE="10">x</FONT>> tooltip="<b>"]', (html) => html.toLowerCase());
    expect(out).toBe('a [label=<<font point-size="10">x</font>> tooltip="<b>"]');
  });
});
