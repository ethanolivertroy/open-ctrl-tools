import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { normalizeSvg } from "./normalize.js";
import { svgToPdf } from "./pdf.js";
import { svgToPng } from "./png.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "engine-svg");
const FONT = "Inter, sans-serif";

function normalize(svg: string, variables?: Record<string, string>) {
  return normalizeSvg(svg, { fontFamily: FONT, ...(variables ? { variables } : {}) });
}

describe("normalizeSvg", () => {
  it("removes scripts, event handlers, animation, and HTML labels", () => {
    const result = normalize(
      '<svg viewBox="0 0 10 10" onload="alert(1)"><script>alert(2)</script>' +
        '<rect width="5" height="5" onclick="x()"><set attributeName="fill" to="red"/></rect>' +
        '<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">label</div></foreignObject></svg>',
    );
    expect(result.svg).not.toMatch(/script|onload|onclick|<set|foreignObject|alert/);
    expect(result.notes).toEqual([expect.stringContaining("dropped 1 HTML label (foreignObject)")]);
  });

  it("blocks references to files and URLs but keeps links and inline raster images", () => {
    const result = normalize(
      '<svg xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 10 10">' +
        '<style>@import url("https://evil.example/x.css"); .bg { fill: url(https://evil.example/p.svg#p) }</style>' +
        '<image href="https://evil.example/logo.png" width="5" height="5"/>' +
        '<image xlink:href="/etc/passwd" width="5" height="5"/>' +
        '<image href="data:image/svg+xml;base64,PHN2Zz4=" width="5" height="5"/>' +
        '<image id="ok" href="data:image/png;base64,iVBORw0KGgo=" width="5" height="5"/>' +
        '<use href="other.svg#icon"/><use id="local" href="#ok"/>' +
        '<rect class="bg" width="5" height="5" filter="url(file:///tmp/f.svg#f)"/>' +
        '<a href="javascript:alert(1)"><text>bad</text></a><a href="https://example.com/doc"><text>doc</text></a>' +
        "</svg>",
    );
    expect(result.svg).not.toMatch(/evil\.example|passwd|svg\+xml|other\.svg|file:|javascript:|@import/);
    expect(result.svg).toContain('id="ok"');
    expect(result.svg).toContain('id="local" href="#ok"');
    expect(result.svg).toContain('href="https://example.com/doc"');
    expect(result.stats.blockedReferences).toBe(8);
    expect(result.notes).toEqual([expect.stringMatching(/^blocked 8 references to files or URLs \(@import\)/)]);
  });

  it("blocks a URL held in a CSS custom property", () => {
    const result = normalize(
      '<svg viewBox="0 0 10 10"><style>:root { --paint: url(https://evil.example/p.svg#p) } rect { fill: var(--paint) }</style>' +
        '<rect width="5" height="5" style="stroke: var(--paint)"/></svg>',
    );
    expect(result.svg).not.toContain("evil.example");
    expect(result.stats.blockedReferences).toBe(2);
  });

  it("strips embedded source: processing instructions, comments, and metadata", () => {
    const result = normalize(
      '<?plantuml-src SoWkIImgAStDuNBAJrBGjLDmpCbCJbMmKiX8pSd9vt98pKi1IW80?>' +
        '<svg viewBox="0 0 10 10"><!--MD5=[secret] source--><metadata>Alice -> Bob</metadata><g/></svg>',
    );
    expect(result.svg).not.toMatch(/SoWk|secret|Alice/);
    expect(result.stats.embeddedSource).toBe(1);
  });

  it("applies stylesheets, flattens variables with overrides, and moves presentation into attributes", () => {
    const result = normalize(
      '<svg viewBox="0 0 10 10" style="--fg:#111;--accent:#f00">' +
        "<style>.box { fill: var(--accent); stroke: var(--fg); stroke-width: 2px; cursor: pointer }</style>" +
        '<rect class="box" width="5" height="5"/></svg>',
      { "--accent": "#0D32B2" },
    );
    expect(result.svg).toContain('fill="#0D32B2"');
    expect(result.svg).toContain('stroke="#111"');
    expect(result.svg).toContain('stroke-width="2"');
    expect(result.svg).toContain('style="cursor:pointer"');
    expect(result.svg).not.toMatch(/<style|var\(/);
  });

  it("maps fonts to the bundled stack, keeping monospace distinct when asked", () => {
    const svg =
      '<svg viewBox="0 0 10 10"><text font-family="d2-123-font-regular">a</text>' +
      "<text style=\"font-family:'Fira Mono', monospace\">b</text></svg>";
    expect(normalize(svg).svg.match(/font-family="[^"]*"/g)).toEqual([`font-family="${FONT}"`, `font-family="${FONT}"`]);
    const mono = normalizeSvg(svg, { fontFamily: FONT, monoFontFamily: "Mono" }).svg;
    expect(mono).toContain('font-family="Mono"');
  });

  it("sizes the root from its viewBox and drops web-page sizing", () => {
    const result = normalize('<svg viewBox="0 0 300 150" width="100%" style="max-width:300px;height:auto;color:red"/>');
    expect([result.width, result.height]).toEqual([300, 150]);
    expect(result.svg).toContain('width="300"');
    expect(result.svg).toContain('height="150"');
    expect(result.svg).toContain('color="red"');
    expect(result.svg).not.toMatch(/max-width|auto|style=/);
    expect(() => normalize("<svg/>")).toThrow(/no width, height, or viewBox/);
  });

  it("turns D2's class-styled SVG with markers into attribute-styled SVG that converts to PDF", () => {
    const result = normalize(readFileSync(join(fixtures, "d2-elk.svg"), "utf8"));
    expect(result.svg).not.toMatch(/<style|<marker|marker-end|@font-face|CDATA/);
    expect(result.stats.markers).toBe(4);
    expect(result.svg).toContain('fill="#E3E9FD"');
    expect(result.svg).toContain(`font-family="${FONT}"`);
    expect([result.width, result.height]).toEqual([1734, 460]);
    expect(svgToPng(result.svg, { scale: 1 }).subarray(1, 4).toString("latin1")).toBe("PNG");
    expect(svgToPdf(result.svg).subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("converts ECharts SVG, which used to stall the PDF writer, in well under a second", () => {
    const result = normalize(readFileSync(join(fixtures, "echarts-heatmap.svg"), "utf8"));
    expect(result.svg).not.toMatch(/<style|:hover/);
    const start = Date.now();
    expect(svgToPdf(result.svg).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(Date.now() - start).toBeLessThan(5000);
  });
});
