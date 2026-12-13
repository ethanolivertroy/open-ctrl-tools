import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { resolveIcon } from "../icons/registry.js";
import { normalizeSvg } from "../render/normalize.js";
import { svgToPdf } from "../render/pdf.js";
import { svgToPng } from "../render/png.js";
import { type D2SvgOptions, prepareD2Svg } from "./d2Svg.js";
import { d2IconReference } from "./d2.js";

const fixtures = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "fixtures", "engine-svg");
const fixture = (name: string): string => readFileSync(join(fixtures, name), "utf8");
const FONT = "Inter, sans-serif";

const noIcons: D2SvgOptions = { resolveIcon: () => null, iconColor: "#000000" };
const bundled: D2SvgOptions = {
  iconColor: "#111111",
  resolveIcon: (reference: string) => {
    const lookup = d2IconReference(reference);
    return lookup.ok ? resolveIcon(lookup.ref) : null;
  },
};

/** The full path an engine's SVG takes: the D2 pass, then the shared normalize. */
function pipeline(svg: string, options: D2SvgOptions = noIcons): { svg: string; notes: string[] } {
  const prepared = prepareD2Svg(svg, options);
  const normalized = normalizeSvg(prepared.svg, { fontFamily: FONT });
  return { svg: normalized.svg, notes: [...prepared.notes, ...normalized.notes] };
}

const isVectorPdf = (svg: string): boolean => !svgToPdf(svg).includes(Buffer.from("/Subtype /Image"));

describe("prepareD2Svg", () => {
  it("lifts the drawing out of D2's wrapper and inlines its CDATA stylesheet", () => {
    const { svg } = prepareD2Svg(fixture("d2-sequence.svg"), noIcons);
    expect(svg).not.toMatch(/<style|CDATA|@font-face/);
    expect(svg.match(/<svg\b/g)).toHaveLength(1);
    expect(svg).toMatch(/^<svg[^>]* viewBox="-89 -49 665 867"/);
    expect(svg).toContain('width="665"');
  });

  it("turns D2's font-face names into weights, which normalize would otherwise lose", () => {
    const { svg } = pipeline(fixture("d2-tala-labels.svg"));
    expect(svg).toMatch(/<text[^>]*font-weight="700"[^>]*>API gateway<\/text>/);
    expect(svg).toMatch(new RegExp(`<text[^>]*font-family="${FONT}"[^>]*>mTLS</text>`));
    expect(svg).not.toMatch(/<text[^>]*font-weight="700"[^>]*>mTLS<\/text>/);
  });

  it("replaces label cut-out masks with chips in the color behind the label, under the label text", () => {
    const { svg, notes } = pipeline(fixture("d2-sequence.svg"));
    expect(svg).not.toMatch(/<mask|mask=/);
    expect(notes).toEqual([]);
    const chips = /<g class="d2-label-chips">(.*?)<\/g>/.exec(svg)?.[1] ?? "";
    expect(chips.match(/<rect /g)).toHaveLength(6);
    expect(chips).toMatch(/<rect [^>]*fill="#FFFFFF"\/><text[^>]*>GET \/payroll<\/text>/);
    expect(isVectorPdf(svg)).toBe(true);
  });

  it("keeps TALA's translucent cut-outs translucent and colors chips from the container behind them", () => {
    const { svg } = pipeline(fixture("d2-tala-labels.svg"));
    const chips = /<g class="d2-label-chips">(.*?)<\/g>/.exec(svg)?.[1] ?? "";
    expect(chips.match(/fill-opacity="0.75"/g)).toHaveLength(5);
    // mTLS sits inside the trust boundary, whose fill is B4.
    expect(chips).toMatch(/<rect [^>]*fill="#E3E9FD" fill-opacity="0.75"\/><text[^>]*>mTLS<\/text>/);
    expect(chips).toMatch(/<rect [^>]*fill="#FFFFFF" fill-opacity="0.75"\/><text[^>]*>MFA<\/text>/);
    expect(isVectorPdf(svg)).toBe(true);
  });

  it("moves a markdown run right by the width of the space D2 put at its start", () => {
    const raw = fixture("d2-markdown.svg");
    expect(raw).toMatch(/<text x="80.234"[^>]*> text<\/text>/);
    const { svg } = prepareD2Svg(raw, noIcons);
    const shifted = /<text x="([\d.]+)"[^>]*>text<\/text>/.exec(svg);
    expect(Number(shifted?.[1])).toBeGreaterThan(84);
    expect(Number(shifted?.[1])).toBeLessThan(86);
  });

  it("inlines bundled and data icons, removes a URL icon, and writes no image references", () => {
    const { svg, notes } = pipeline(fixture("d2-icons.svg"), bundled);
    expect(notes).toEqual(['removed icon "https://example.com/x.svg" that could not be inlined']);
    expect(svg).not.toMatch(/example\.com|href="(aws|lucide):/);
    expect(svg.match(/preserveAspectRatio="xMidYMid meet"/g)?.length).toBeGreaterThanOrEqual(3);
    expect(svg).toMatch(/stroke="#111111"/);
    expect(svg).toContain("data:image/png;base64,");
    expect(svgToPng(svg, { scale: 1 }).subarray(1, 4).toString("latin1")).toBe("PNG");
  });

  it("drops D2's canvas rectangle for a transparent background", () => {
    const opaque = prepareD2Svg(fixture("d2-sequence.svg"), noIcons).svg;
    const clear = prepareD2Svg(fixture("d2-sequence.svg"), { ...noIcons, background: false }).svg;
    expect(opaque).toMatch(/^<svg[^>]*><rect x="-89" y="-49" width="665" height="867"/);
    expect(clear).not.toMatch(/^<svg[^>]*><rect x="-89" y="-49" width="665" height="867"/);
  });

  it("leaves a mask that is not a label cut-out alone and says the PDF draws it as an image", () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><mask id="m"><circle r="3" fill="white"/></mask>' +
      '<rect width="10" height="10" mask="url(#m)"/></svg>';
    const result = prepareD2Svg(svg, noIcons);
    expect(result.svg).toContain('mask="url(#m)"');
    expect(result.notes).toEqual(["D2 drew a mask other than a label cut-out; the PDF draws that part as an image"]);
  });
});
