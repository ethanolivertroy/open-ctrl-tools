import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { loadBrand } from "../brand.js";
import { enginesFor, languageFor, renderWithEngine } from "./registry.js";
import { EngineFeatureError, EngineInputError, EngineUnavailableError, type EngineSource } from "./types.js";
import {
  type LoadedVega,
  VEGA_PACKAGES,
  chartPalette,
  createVegaEngine,
  remoteReferences,
  schemaLanguage,
  tidyVegaSvg,
  vegaEngine,
} from "./vega.js";

const charts = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "examples", "charts");

function vl(spec: Record<string, unknown>): EngineSource {
  return {
    kind: "text",
    language: "vega-lite",
    text: JSON.stringify({ $schema: "https://vega.github.io/schema/vega-lite/v6.json", ...spec }),
  };
}

const bars = {
  data: {
    values: [
      { control: "AC-2", failures: 3 },
      { control: "AU-6", failures: 1 },
    ],
  },
  mark: "bar",
  encoding: { x: { field: "control", type: "nominal" }, y: { field: "failures", type: "quantitative" } },
};

/** The installed packages, imported by variable so the build type-checks without them. */
async function installed(): Promise<LoadedVega> {
  const [vega, vegaLite] = await Promise.all(["vega", "vega-lite"].map((specifier) => import(specifier)));
  return { vega, vegaLite } as LoadedVega;
}

function example(name: string): EngineSource {
  return { kind: "text", language: "vega-lite", text: readFileSync(join(charts, name), "utf8") };
}

describe("the vega engine in the registry", () => {
  it("claims .vl.json and .vg.json and is the engine for both languages", () => {
    expect(languageFor("trend.vl.json")?.id).toBe("vega-lite");
    expect(languageFor("CHART.VG.JSON")?.id).toBe("vega");
    expect(languageFor("diagram.json")).toBeUndefined();
    expect(enginesFor("text", "vega-lite").map((engine) => engine.id)).toEqual(["vega"]);
    expect(enginesFor("text", "vega").map((engine) => engine.id)).toEqual(["vega"]);
    expect(vegaEngine).toMatchObject({ inputs: ["text"], formats: ["png", "svg", "pdf"], features: [] });
  });

  it("points native users at vega, and refuses model-only features naming native", async () => {
    await expect(renderWithEngine("native", vl(bars))).rejects.toThrow(/does not draw Vega-Lite; use --engine vega/);
    await expect(renderWithEngine("vega", vl(bars), { forAudit: true })).rejects.toBeInstanceOf(EngineFeatureError);
    await expect(renderWithEngine("vega", vl(bars), { format: "drawio" })).rejects.toThrow(/does not write \.drawio/);
  });
});

describe("the vega engine", () => {
  it.each(readdirSync(charts).filter((file) => file.endsWith(".vl.json")))(
    "draws the %s example to SVG, PNG, and a vector PDF with selectable text",
    async (file) => {
      const svg = await vegaEngine.render(example(file), { format: "svg" });
      expect(svg.issues).toEqual([]);
      expect(svg.svg).toMatch(/^<svg\b[^>]*role="img"/);
      expect(svg.svg).toMatch(/<title>[^<]+<\/title><desc>[^<]+<\/desc>/);
      expect(svg.svg).not.toMatch(/<script|<style|opacity="0"/);
      expect(svg.width).toBeGreaterThan(300);

      const png = await vegaEngine.render(example(file), { format: "png", scale: 1 });
      expect(png.png!.subarray(1, 4).toString()).toBe("PNG");

      const pdf = await vegaEngine.render(example(file), { format: "pdf" });
      const bytes = pdf.pdf!.toString("latin1");
      expect(bytes.startsWith("%PDF-")).toBe(true);
      expect(bytes).toMatch(/Inter-Regular/);
      expect(bytes).not.toMatch(/\/Subtype\s*\/Image/);
      expect(pdf.notes).toEqual([]);
    },
  );

  it("draws a Gantt-style timeline with one bar per workstream and a today rule", async () => {
    const result = await vegaEngine.render(example("remediation-gantt.vl.json"));
    for (const label of ["Access review automation", "Evidence dry run", "Today", "At risk"])
      expect(result.svg).toContain(`>${label}<`);
    expect(result.svg.match(/aria-roledescription="bar"/g)).toHaveLength(6);
  });

  it("draws a Vega spec from a .vg.json source", async () => {
    const result = await vegaEngine.render({
      kind: "text",
      language: "vega",
      text: JSON.stringify({
        $schema: "https://vega.github.io/schema/vega/v6.json",
        width: 100,
        height: 50,
        marks: [{ type: "text", encode: { enter: { text: { value: "Vega" }, fill: { value: "steelblue" } } } }],
      }),
    });
    expect(result.svg).toMatch(/fill="#4682b4"[^>]*>Vega</);
  });

  it("measures text with the bundled Inter rather than Vega's guess", async () => {
    const result = await vegaEngine.render(
      vl({ ...bars, width: 200, title: { text: "WWWWWWWWWW iiiiiiiiii", anchor: "start" } }),
    );
    // Vega's fallback estimate gives every character the same width, which would center these two halves alike.
    expect(result.svg).toContain(">WWWWWWWWWW iiiiiiiiii<");
    expect(result.width).toBeLessThan(260);
  });

  it("paints the theme background, or none when asked", async () => {
    const painted = await vegaEngine.render(vl(bars));
    expect(painted.svg).toMatch(/^<svg[^>]*><rect x="0" y="0" width="[\d.]+" height="[\d.]+" fill="#FFFFFF"\/>/);
    const clear = await vegaEngine.render(vl(bars), { background: false });
    expect(clear.svg).not.toMatch(/fill="#FFFFFF"/);
  });

  it("colors series from the brand palette and warns about colors off it", async () => {
    const brand = loadBrand("northwind");
    const palette = chartPalette(brand);
    expect(palette.category.length).toBeGreaterThan(0);
    const result = await vegaEngine.render(
      vl({
        ...bars,
        encoding: { ...bars.encoding, color: { field: "control", type: "nominal" } },
      }),
      { brand: "northwind" },
    );
    expect(result.brand?.id).toBe("northwind");
    expect(result.svg).toContain(`fill="${palette.category[0]}"`);
    expect(result.svg).toContain(`fill="${brand.theme.background}"`);
    const off = await vegaEngine.render(vl({ ...bars, mark: { type: "bar", color: "#123456" } }), { brand: "northwind" });
    expect(off.issues).toEqual([expect.objectContaining({ level: "warning", code: "brand-off-palette" })]);
    expect(off.issues[0]!.message).toContain("#123456");
  });

  it("brands explicit title colors but leaves title text alone", async () => {
    const result = await vegaEngine.render(
      vl({ ...bars, title: { text: "#abcdef", subtitle: "#fedcba", color: "#123456", subtitleColor: "#654321" } }),
      { brand: "northwind" },
    );
    expect(result.svg).toContain("<title>#abcdef</title>");
    expect(result.svg).toContain(">#fedcba<");
    expect(result.issues).toEqual([expect.objectContaining({ level: "warning", code: "brand-off-palette" })]);
    expect(result.issues[0]!.message).toContain("#123456");
    expect(result.issues[0]!.message).toContain("#654321");
    expect(result.issues[0]!.message).not.toContain("#abcdef");
  });

  it("brands text mark styles but leaves text values alone", async () => {
    const result = await vegaEngine.render(
      vl({
        ...bars,
        mark: "text",
        encoding: { ...bars.encoding, text: { value: "#abcdef" } },
        config: { text: { color: "#123456" }, style: { text: { fill: "#654321" } } },
      }),
      { brand: "northwind" },
    );
    expect(result.svg).toContain(">#abcdef<");
    expect(result.issues).toEqual([expect.objectContaining({ level: "warning", code: "brand-off-palette" })]);
    expect(result.issues[0]!.message).toContain("#123456");
    expect(result.issues[0]!.message).toContain("#654321");
    expect(result.issues[0]!.message).not.toContain("#abcdef");
  });

  it("reports Vega-Lite warnings as chart warnings", async () => {
    const warned = await vegaEngine.render(
      vl({ ...bars, encoding: { ...bars.encoding, theta: { field: "failures", type: "quantitative" } } }),
    );
    expect(warned.issues).toEqual([
      expect.objectContaining({
        level: "warning",
        code: "chart-warning",
        message: 'vega-lite: theta dropped as it is incompatible with "bar".',
      }),
    ]);
  });

  it("refuses specs that would load data, images, or links, before Vega runs", async () => {
    await expect(vegaEngine.render(vl({ data: { url: "https://example.com/findings.csv" }, mark: "bar" }))).rejects.toThrow(
      /inline data only.*remove data\.url/,
    );
    await expect(
      vegaEngine.render(
        vl({
          data: { values: [{ a: 1, img: "file:///etc/passwd" }] },
          mark: "image",
          encoding: { x: { field: "a", type: "quantitative" }, url: { field: "img", type: "nominal" } },
        }),
      ),
    ).rejects.toThrow(/remove encoding\.url/);
    await expect(
      vegaEngine.render(vl({ ...bars, encoding: { ...bars.encoding, href: { value: "https://example.com" } } })),
    ).rejects.toThrow(/remove encoding\.href/);
  });

  it("keeps a data field named url, which is a value and not a reference", async () => {
    const result = await vegaEngine.render(
      vl({
        data: { values: [{ system: "portal", url: "https://portal.example.com", findings: 2 }] },
        mark: "bar",
        encoding: { x: { field: "system", type: "nominal" }, y: { field: "findings", type: "quantitative" } },
      }),
    );
    expect(result.svg).toContain(">portal<");
    expect(remoteReferences({ datasets: { a: [{ url: "x" }] }, usermeta: { href: "y" } })).toEqual([]);
    expect(remoteReferences({ data: { values: [], format: { parse: { url: "string", href: "string" } } } })).toEqual([]);
    expect(remoteReferences({ data: { format: { parse: {} }, url: "x.csv" } })).toEqual(["data.url"]);
    expect(remoteReferences({ parse: { url: "x.csv" } })).toEqual(["parse.url"]);
  });

  it("replaces the spec's own background with the theme, or none with --transparent", async () => {
    const spec = vl({ ...bars, background: "#fafafa", config: { background: "#eeeeee" } });
    const opaque = await vegaEngine.render(spec, { format: "svg" });
    expect(opaque.notes).toEqual(['background "#fafafa" is replaced by the theme background (none with --transparent)']);
    expect(opaque.svg).not.toMatch(/#fafafa|#eeeeee/i);
    const clear = await vegaEngine.render(spec, { format: "svg", background: false });
    expect(clear.svg).not.toMatch(/#fafafa|#eeeeee|fill="#FFFFFF"/i);
    const configOnly = await vegaEngine.render(vl({ ...bars, config: { background: "#eeeeee" } }), { format: "svg" });
    expect(configOnly.notes).toEqual(['background "#eeeeee" is replaced by the theme background (none with --transparent)']);
  });

  it("writes the spec description into the PNG metadata", async () => {
    const result = await vegaEngine.render(vl({ ...bars, description: "Coverage rose every quarter." }), { format: "png" });
    expect(result.png!.includes(Buffer.from("Coverage rose every quarter."))).toBe(true);
  });

  it("reads a spec saved with a byte order mark", async () => {
    const text = `\uFEFF${JSON.stringify({ $schema: "https://vega.github.io/schema/vega-lite/v6.json", ...bars })}`;
    const result = await vegaEngine.render({ kind: "text", language: "vega-lite", text });
    expect(result.svg).toContain("<svg");
  });

  it("rejects input that is not a Vega or Vega-Lite spec", async () => {
    await expect(vegaEngine.render({ kind: "text", language: "vega-lite", text: "{nope" })).rejects.toThrow(/not valid JSON/);
    await expect(vegaEngine.render({ kind: "text", language: "vega-lite", text: "[]" })).rejects.toThrow(/JSON object/);
    await expect(
      vegaEngine.render({ kind: "text", language: "vega-lite", text: JSON.stringify({ $schema: "https://example.com/x" }) }),
    ).rejects.toThrow(/not a Vega or Vega-Lite schema/);
    await expect(vegaEngine.render({ kind: "mermaid", text: "pie" })).rejects.toBeInstanceOf(EngineInputError);
    expect(schemaLanguage({ $schema: "https://vega.github.io/schema/vega/v6.json" })).toBe("vega");
    expect(schemaLanguage({ $schema: "https://vega.github.io/schema/vega-lite/v5.json" })).toBe("vega-lite");
  });

  it("is unavailable, with the install command, when the packages are missing or a different version", async () => {
    const missing = createVegaEngine({
      load: () => Promise.reject(new EngineUnavailableError("vega", 'the optional "vega" and "vega-lite" packages are not installed')),
    });
    expect(await missing.status()).toEqual({ available: false, reason: expect.stringMatching(/not installed/) });
    await expect(missing.render(vl(bars))).rejects.toBeInstanceOf(EngineUnavailableError);

    const real = await installed();
    const old = createVegaEngine({
      load: async () => ({ ...real, vegaLite: { ...real.vegaLite, version: "5.0.0" } }),
    });
    const status = await old.status();
    expect(status.available).toBe(false);
    if (!status.available) {
      expect(status.reason).toContain(`pinned to vega-lite ${VEGA_PACKAGES["vega-lite"]} but vega-lite 5.0.0 is installed`);
      expect(status.reason).toContain(`npm install --save-optional --save-exact vega@${VEGA_PACKAGES.vega}`);
    }
    expect(await vegaEngine.status()).toEqual({ available: true, version: VEGA_PACKAGES["vega-lite"] });
  });

  it("retries loading after a failure", async () => {
    let calls = 0;
    const real = await installed();
    const flaky = createVegaEngine({
      load: async () => {
        calls++;
        if (calls === 1) throw new Error("disk hiccup");
        return real;
      },
    });
    expect((await flaky.status()).available).toBe(false);
    expect((await flaky.status()).available).toBe(true);
    expect(calls).toBe(2);
  });
});

describe("tidyVegaSvg", () => {
  const svg = (body: string): string =>
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100" viewBox="0 0 200 100">${body}</svg>`;

  it("drops hidden labels, splits multi-line text, and spells weights and color names for the PDF writer", () => {
    const out = tidyVegaSvg(
      svg(
        '<g><text opacity="0">overlap</text><text x="5" y="20" font-weight="bold" fill="steelblue">' +
          '<tspan>Open findings</tspan><tspan x="5" dy="16">by severity</tspan></text>' +
          '<rect width="5" height="5" fill="nosuchcolor" stroke="none"/></g>',
      ),
      { title: "Findings", description: "Open findings by severity", color: (name) => (name === "steelblue" ? "#4682b4" : undefined) },
    );
    expect(out).not.toContain("overlap");
    expect(out).toContain('<text x="5" y="20" font-weight="700" fill="#4682b4">Open findings</text>');
    expect(out).toContain('<text x="5" y="36" font-weight="700" fill="#4682b4">by severity</text>');
    expect(out).toContain('fill="nosuchcolor" stroke="none"');
    expect(out).toMatch(/role="img"><title>Findings<\/title><desc>Open findings by severity<\/desc>/);
  });

  it("wraps a clipped mark group in an SVG the size of its clip, keeping the transform and inherited paint", () => {
    const out = tidyVegaSvg(
      svg(
        '<defs><clipPath id="clip1"><rect x="0" y="0" width="120" height="60"/></clipPath></defs>' +
          '<g fill="none" stroke-width="2"><g transform="translate(10,5)" clip-path="url(#clip1)"><path d="M0,0L200,200"/></g></g>',
      ),
      { description: "clipped" },
    );
    expect(out).toContain(
      '<g transform="translate(10,5)"><svg fill="none" stroke-width="2" x="0" y="0" width="120" height="60" viewBox="0 0 120 60">' +
        '<g clip-path="url(#clip1)"><path d="M0,0L200,200"/></g></svg></g>',
    );
  });

  it("leaves a group alone when its clip is not one rectangle", () => {
    const body =
      '<defs><clipPath id="c"><circle r="5"/></clipPath></defs><g clip-path="url(#c)"><rect width="9" height="9"/></g>';
    expect(tidyVegaSvg(svg(body), { description: "d" })).toContain('<g clip-path="url(#c)"><rect width="9" height="9"/></g>');
  });
});
