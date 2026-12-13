import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { renderDiagram } from "../index.js";
import { resolveIcon } from "./registry.js";
import { extractSvg, sanitizeSvgMarkup } from "./svg.js";
import type { CloudIconSet } from "./types.js";

const require = createRequire(import.meta.url);
const assets = fileURLToPath(new URL("../../assets/icons/", import.meta.url));
const icon = (inner: string, root = 'viewBox="0 0 10 10"') =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ${root}>${inner}</svg>`;
const body = (inner: string, root?: string) =>
  extractSvg(icon(inner, root), { keepRootPaint: true }).body;
const dataUri = (inner: string) =>
  `data:image/svg+xml;base64,${Buffer.from(icon(inner), "utf8").toString("base64")}`;
const rect = '<rect width="10" height="10"/>';

describe("SVG icon allowlist", () => {
  it("rejects an icon whose markup is not well formed", () => {
    for (const inner of [
      `<script>alert(1)${rect}`,
      `<foreignObject><body xmlns="http://www.w3.org/1999/xhtml" onload="alert(1)">${rect}`,
      `<image href=https://example.invalid/x.png width="5" height="5"/>`,
      `<rect width="10" height="10">`,
      `${rect}</g>`,
      `<rect width="1" height="1" fill="a<b"/>`,
      `<rect width="1" height="1" fill="red" fill="blue"/>`,
      `<text>&nbsp;</text>`,
    ]) {
      expect(() => extractSvg(icon(inner)), inner).toThrow();
    }
  });

  it("drops animation that sets a javascript: link or a handler", () => {
    for (const inner of [
      `<a><set attributeName="href" to="javascript:alert(1)" begin="0s"/>${rect}</a>`,
      `<set attributeName="onload" to="alert(1)"/>${rect}`,
      `<a><animate attributeName="href" values="javascript:alert(1)"/>${rect}</a>`,
      `<animateTransform attributeName="transform" type="rotate" from="0" to="90"/>${rect}`,
    ]) {
      const out = body(inner);
      expect(out, inner).not.toMatch(/javascript|onload|<set|<animate|<a\b/);
      expect(out).toContain("<rect");
    }
  });

  it("drops elements that embed documents, run handlers, or load other resources", () => {
    for (const inner of [
      `<iframe xmlns="http://www.w3.org/1999/xhtml" src="javascript:alert(1)"/>`,
      `<handler xmlns:ev="http://www.w3.org/2001/xml-events" ev:event="load">alert(1)</handler>`,
      `<embed src="http://127.0.0.1:9/e"/>`,
      `<object data="http://127.0.0.1:9/o"/>`,
      `<script>alert(1)</script>`,
      `<SCRIPT>alert(1)</SCRIPT>`,
      `<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">html</div></foreignObject>`,
      `<filter id="f"><feImage href="http://127.0.0.1:9/f"/></filter>`,
    ]) {
      const out = body(`${inner}${rect}`);
      expect(out, inner).not.toMatch(
        /iframe|handler|embed|object|script|alert|http:|foreign|feImage/i,
      );
      expect(out).toContain("<rect");
    }
  });

  it("drops src, data, and handler attributes, including ones in odd case", () => {
    const out = body(
      `<image src="http://127.0.0.1:9/i" width="5" height="5"/><rect width="1" height="1" ONLOAD="alert(1)" data="http://x"/>`,
    );
    expect(out).not.toMatch(/src=|data=|onload|http:/i);
    expect(out).toContain('<image width="5" height="5"/>');
  });

  it("keeps only in-document links and embedded raster images", () => {
    const png = "data:image/png;base64,iVBORw0KGgo=";
    const out = body(
      `<defs><linearGradient id="g"/></defs>` +
        `<use href="#g"/><use xlink:href="https://example.invalid/x.svg#g"/>` +
        `<use href="&#106;avascript:alert(1)"/>` +
        `<image href="${png}" width="5" height="5"/>` +
        `<image href="data:image/svg+xml;base64,PHN2Zy8+" width="5" height="5"/>` +
        `<image href="file:///etc/hosts" width="5" height="5"/>`,
    );
    expect(out).toContain('<use href="#g"/>');
    expect(out).toContain(`<image href="${png}" width="5" height="5"/>`);
    expect(out).not.toMatch(/example\.invalid|javascript|svg\+xml|file:/);
  });

  it("allows url() only to point inside the document, in attributes and CSS", () => {
    const out = body(
      `<defs><clipPath id="c"/></defs>` +
        `<rect width="1" height="1" clip-path="url(#c)" fill="url('https://example.invalid/p')"/>` +
        `<rect width="1" height="1" style="fill:url(https://example.invalid/s);stroke:#000"/>` +
        `<rect width="1" height="1" style="fill:#f00;stroke:rgb(0, 0, 0)"/>` +
        `<rect width="1" height="1" style="fill:u\\72l(https://example.invalid/e)"/>` +
        `<rect width="1" height="1" style="background:image-set('https://example.invalid/i' 1x)"/>` +
        `<style>@import url(https://example.invalid/c.css); .a{fill:red}</style>` +
        `<style><![CDATA[.b{fill:url(#c)}]]></style>`,
    );
    expect(out).toContain('clip-path="url(#c)"');
    expect(out).toContain('style="fill:#f00;stroke:rgb(0, 0, 0)"');
    expect(out).toContain("<style>.b{fill:url(#c)}</style>");
    expect(out).not.toMatch(/example\.invalid|@import|\\72/);
  });

  it("refuses CSS comments that could hide a second url() from the check", () => {
    const out = body(
      `<defs><filter id="f"/><mask id="m"/></defs>` +
        `<rect width="1" height="1" filter="url(#f/*)url(https://example.invalid/a)*/"/>` +
        `<rect width="1" height="1" mask="url(#m)/**/url(https://example.invalid/b)"/>` +
        `<rect width="1" height="1" fill="#f00/* note */"/>` +
        `<rect width="1" height="1" style="fill:url(#f/*);x:url(https://example.invalid/c)*/"/>` +
        `<style>.a{fill:url(#f/*)} .b{fill:url(https://example.invalid/d)*/}</style>` +
        `<rect width="1" height="1" filter="url(#f)"/>`,
    );
    expect(out).not.toMatch(/example\.invalid|\/\*/);
    expect(out).toContain('filter="url(#f)"');
  });

  it("checks the root paint it copies onto an outline icon", () => {
    const out = body(
      rect,
      'viewBox="0 0 10 10" fill="url(https://example.invalid/p)" stroke="#123"',
    );
    expect(out).toBe('<g stroke="#123"><rect width="10" height="10"/></g>');
  });

  it("refuses a viewBox that is not numbers", () => {
    expect(() => extractSvg(icon(rect, `viewBox='0 0 10 10" onload="alert(1)'`))).toThrow();
  });

  it("keeps text, CDATA, and character references as escaped text", () => {
    const out = body('<text x="1" y="5">A &amp; B &lt;C&gt; &#x1F512;<![CDATA[ <D> ]]></text>');
    expect(out).toBe('<text x="1" y="5">A &amp; B &lt;C&gt; \u{1F512} &lt;D&gt; </text>');
  });

  it("keeps markup characters in an inline raster icon inside its href", () => {
    const resolved = resolveIcon('data:image/png;base64,AAAA"/><script>alert(1)</script>');
    expect(resolved?.body).toMatch(/^<image href="data:image\/png;base64,AAAA[^"<>&]*" x="0"/);
    expect(resolved?.body).not.toContain("<script");
  });

  it("keeps a hostile icon's javascript: and onload out of the rendered page", async () => {
    const { svg } = await renderDiagram({
      elements: [
        {
          tag: "Icon",
          id: "i",
          x: 0,
          y: 0,
          icon: dataUri(
            `<a><set attributeName="href" to="javascript:alert(1)" begin="0s"/>${rect}</a>` +
              `<set attributeName="onload" to="alert(1)"/><embed src="http://127.0.0.1:9/e"/>`,
          ),
        },
      ],
    });
    expect(svg).not.toMatch(/javascript:|onload|<set|<embed|127\.0\.0\.1/);
    expect(svg).toContain('<rect width="10" height="10"/>');
  });
});

describe("SVG icon allowlist on the bundled icons", () => {
  it("keeps every lucide icon and bundled brand mark drawable", () => {
    const lucide = join(dirname(require.resolve("lucide-static/package.json")), "icons");
    const files = [
      ...readdirSync(lucide).map((name) => join(lucide, name)),
      ...readdirSync(join(assets, "brands")).map((name) => join(assets, "brands", name)),
    ].filter((file) => file.endsWith(".svg"));
    expect(files.length).toBeGreaterThan(1000);
    for (const file of files) {
      const source = readFileSync(file, "utf8");
      const drawn = (markup: string) =>
        markup.match(/<(path|rect|circle|ellipse|line|polyline|polygon|text|use)\b/g)?.length ?? 0;
      expect(drawn(extractSvg(source, { keepRootPaint: true }).body), file).toBe(drawn(source));
    }
  });

  it("changes nothing in the vendored cloud icons but inert editor attributes", () => {
    for (const provider of ["aws", "gcp", "azure"]) {
      const set = JSON.parse(
        readFileSync(join(assets, `${provider}.json`), "utf8"),
      ) as CloudIconSet;
      for (const [slug, entry] of Object.entries(set.icons)) {
        const expected = entry.body
          .replace(/\s(?:data-name|jetwayHookID)="[^"]*"/g, "")
          .replace(/\s+(\/?)>/g, "$1>");
        expect(sanitizeSvgMarkup(entry.body), `${provider}:${slug}`).toBe(expected);
      }
    }
  });
});
