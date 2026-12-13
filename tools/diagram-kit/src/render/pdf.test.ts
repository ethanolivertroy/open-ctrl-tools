import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { renderDiagram } from "../index.js";
import { layoutDiagram } from "../layout.js";
import { parseDiagram } from "../schema.js";
import { tempDir } from "../testFixtures.js";
import { PdfConversionError, svgToPdf } from "./pdf.js";
import { svgToPng } from "./png.js";
import { renderSvg } from "./svg.js";

const source = {
  title: "Evidence pack",
  description: "Orders flow to the database. Ünïcode kept.",
  elements: [
    { tag: "Textbox", id: "banner", text: "INTERNAL · DRAFT", x: 0, y: 0, bgColor: "#fff2cc", color: "#5c4400" },
    {
      tag: "Shape",
      id: "api",
      text: "API",
      x: 0,
      y: 48,
      width: 120,
      height: 64,
      link: "https://example.com/api?x=1&y=2",
    },
    { tag: "Icon", id: "lock", icon: "lock", x: 160, y: 48 },
    { tag: "Shape", id: "db", text: "Database", x: 280, y: 48, width: 140, height: 64, shape: "cylinder" },
    { tag: "Relationship", id: "flow", from: "api", to: "db", label: "SQL over TLS" },
  ],
};

/** Reads a one-page PDF back as pixels at 72 dpi and names the color at a point. */
function pixels(pdf: Buffer): { at(x: number, y: number): string } {
  const dir = tempDir("pdf");
  const file = join(dir, "page.pdf");
  writeFileSync(file, pdf);
  execFileSync("pdftoppm", ["-r", "72", "-singlefile", file, join(dir, "page")]);
  const ppm = readFileSync(join(dir, "page.ppm"));
  const header = /^P6\s+(\d+)\s+(\d+)\s+255\s/.exec(ppm.subarray(0, 32).toString("latin1"))!;
  const width = Number(header[1]);
  const offset = header[0].length;
  return {
    at(x: number, y: number): string {
      const i = offset + (y * width + x) * 3;
      return ppm[i]! > 200 && ppm[i + 2]! < 80 ? "red" : ppm[i + 2]! > 200 && ppm[i]! < 80 ? "blue" : "other";
    },
  };
}

describe("svgToPdf", () => {
  it("embeds the SVG title and description and is byte-stable", async () => {
    const result = await renderDiagram(source, { format: "pdf" });
    const pdf = result.pdf!;
    expect(pdf.subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(pdf.includes(Buffer.from("/CreationDate"))).toBe(false);
    const stable = { title: "Evidence pack", description: "Orders flow to the database. Ünïcode kept." };
    expect(svgToPdf(result.svg, stable).equals(svgToPdf(result.svg, stable))).toBe(true);

    const dir = tempDir("pdf");
    const file = join(dir, "evidence.pdf");
    writeFileSync(file, pdf);
    const info = execFileSync("pdfinfo", [file], { encoding: "utf8" });
    expect(info).toContain("Title:           Evidence pack");
    expect(info).toContain("Ünïcode kept.");
    expect(info).toContain("API to Database: SQL over TLS.");
    const text = execFileSync("pdftotext", [file, "-"], { encoding: "utf8" });
    expect(text).toContain("INTERNAL · DRAFT");
    expect(text).toContain("API");
    expect(text).toContain("Database");
    expect(text).toContain("SQL over TLS");
    expect(pdf.includes(Buffer.from("https://example.com/api?x=1&y=2"))).toBe(true);

    const layout = await layoutDiagram(parseDiagram(source));
    expect(info).toContain(`Page size:       ${layout.bounds.width} x ${layout.bounds.height} pts`);
  });

  it("keeps punctuation in a later PDF after a bold middle dot was subset", () => {
    const bold = (text: string): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="48" viewBox="0 0 420 48">` +
      `<text x="4" y="28" font-size="16" font-weight="700">${text}</text></svg>`;
    svgToPdf(bold("INTERNAL · DRAFT"));
    const dir = tempDir("pdf");
    const file = join(dir, "second.pdf");
    writeFileSync(file, svgToPdf(bold("OAuth 2.0")));
    expect(execFileSync("pdftotext", ["-raw", file, "-"], { encoding: "utf8" })).toContain("2.0");
  });

  it("reads the title and description back out of the SVG when none are passed", async () => {
    const layout = await layoutDiagram(parseDiagram(source));
    const svg = renderSvg(layout, { description: "Orders flow to the database." });
    const dir = tempDir("pdf");
    const file = join(dir, "from-svg.pdf");
    writeFileSync(file, svgToPdf(svg));
    const info = execFileSync("pdfinfo", [file], { encoding: "utf8" });
    expect(info).toContain("Title:           Evidence pack");
    expect(info).toContain("Orders flow to the database.");
  });

  it("reads CDATA style blocks and stray attribute characters without stalling", () => {
    const start = Date.now();
    for (const svg of [
      '<svg width="10" height="10"><style><![CDATA[.a:hover { fill: red } a > b {}]]></style><rect width="5" height="5"/></svg>',
      '<svg width="10" height="10"><g "><rect width="5" height="5"/></g></svg>',
      '<svg width="10" height="10"><svg width="10" height="10"><style><![CDATA[.m{fill:red}]]></style>' +
        '<rect width="5" height="5" mask="url(#m)"/><mask id="m"><rect width="5" height="5" fill="#fff"/></mask></svg></svg>',
    ])
      expect(svgToPdf(svg).subarray(0, 5).toString("latin1")).toBe("%PDF-");
    expect(Date.now() - start).toBeLessThan(5000);
  });

  it("stops with PdfConversionError once the time limit passes", () => {
    const rects = Array.from({ length: 600 }, (_, i) => `<rect x="${i}" width="1" height="1"/>`).join("");
    const svg = `<svg width="600" height="10">${rects}</svg>`;
    expect(() => svgToPdf(svg, { timeLimitMs: -1 })).toThrow(PdfConversionError);
    expect(() => svgToPdf(svg)).not.toThrow();
  });

  it("draws image islands and raster pages upright and turned with their transform", () => {
    const gradient =
      '<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">' +
      '<stop offset="0.5" stop-color="#ff0000"/><stop offset="0.5" stop-color="#0000ff"/></linearGradient></defs>';
    const page = (body: string): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">${gradient}${body}</svg>`;
    const upright = page('<rect width="40" height="40" fill="url(#g)"/>');
    const turned = page('<rect width="40" height="40" fill="url(#g)" transform="matrix(0,-1,1,0,0,40)"/>');
    const flat = page('<rect width="40" height="20" fill="#ff0000"/><rect y="20" width="40" height="20" fill="#0000ff"/>');
    const up = pixels(svgToPdf(upright));
    expect([up.at(20, 5), up.at(20, 35)]).toEqual(["red", "blue"]);
    const rotated = pixels(svgToPdf(turned));
    expect([rotated.at(5, 20), rotated.at(35, 20)]).toEqual(["red", "blue"]);
    const raster = svgToPdf(flat, { raster: true });
    expect(raster.includes(Buffer.from("/Subtype /Image"))).toBe(true);
    expect(raster.includes(Buffer.from("/Font"))).toBe(false);
    const rasterPixels = pixels(raster);
    expect([rasterPixels.at(20, 5), rasterPixels.at(20, 35)]).toEqual(["red", "blue"]);
  });

  it("draws an inline raster <image> upright where it is placed, and skips one that points at a file", () => {
    const halves = svgToPng(
      '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="4" fill="#ff0000"/><rect y="4" width="8" height="4" fill="#0000ff"/></svg>',
      { scale: 1 },
    );
    const page = (href: string): string =>
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="40" height="40" viewBox="0 0 40 40">` +
      `<image x="10" y="10" width="20" height="20" xlink:href="${href}"/></svg>`;
    const placed = pixels(svgToPdf(page(`data:image/png;base64,${halves.toString("base64")}`)));
    expect([placed.at(20, 13), placed.at(20, 27), placed.at(3, 3)]).toEqual(["red", "blue", "other"]);
    expect(svgToPdf(page("file:///etc/hosts")).includes(Buffer.from("/Subtype /Image"))).toBe(false);
  });

  it("draws class-styled shapes, as icon SVGs use, in their stylesheet colors", () => {
    const icon =
      '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40">' +
      '<svg width="40" height="40" viewBox="0 0 4 4"><defs><style> .st1 { fill: #ff0000; } .st2 { fill: #0000ff; } </style></defs>' +
      '<rect class="st1" width="4" height="2"/><rect class="st2" y="2" width="4" height="2"/></svg></svg>';
    const pdf = svgToPdf(icon);
    expect(pdf.includes(Buffer.from("/Subtype /Image"))).toBe(false);
    const drawn = pixels(pdf);
    expect([drawn.at(20, 5), drawn.at(20, 35)]).toEqual(["red", "blue"]);
  });

  it("keeps a nested drawing vector when only some of its shapes are masked", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="40" viewBox="0 0 200 40">' +
      '<svg width="200" height="40" viewBox="0 0 200 40"><mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="40">' +
      '<rect width="200" height="40" fill="white"/><rect x="90" width="20" height="40" fill="black"/></mask>' +
      '<path d="M0 30 L200 30" stroke="#0000ff" stroke-width="4" mask="url(#m)"/>' +
      '<clipPath id="unused"><rect x="150" width="40" height="20" fill="#ff0000"/></clipPath>' +
      '<text x="4" y="16" font-size="12">Label</text></svg></svg>';
    const dir = tempDir("pdf");
    const file = join(dir, "masked.pdf");
    const pdf = svgToPdf(svg);
    writeFileSync(file, pdf);
    expect(execFileSync("pdftotext", [file, "-"], { encoding: "utf8" })).toContain("Label");
    const drawn = pixels(pdf);
    expect([drawn.at(20, 30), drawn.at(100, 30), drawn.at(180, 30)]).toEqual(["blue", "other", "blue"]);
    expect([drawn.at(100, 5), drawn.at(170, 10)]).toEqual(["other", "other"]);
  });
});
