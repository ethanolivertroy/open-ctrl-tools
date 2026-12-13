import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import {
  BrandSchema,
  applyBrand,
  brandColor,
  brandIds,
  brandTextColor,
  checkBrand,
  loadBrand,
  nearestPaletteColor,
  wordmarkMisspellings,
} from "./brand.js";
import { NAMED_COLORS } from "./colors.js";
import { contrastRatio, leastDeltaE } from "./contrast.js";
import { DEFAULT_THEME, layoutDiagram, renderDiagram } from "./index.js";
import type { Diagram, DividerElement, RelationshipElement } from "./schema.js";
import { importEraserCode } from "./eraser.js";
import { STARTER_DIAGRAM } from "./starter.js";
import { tempDir } from "./testFixtures.js";

const brand = loadBrand("northwind");
const palette = new Set(Object.values(brand.palette).map((color) => color.hex));

function diagramWith(elements: Diagram["elements"]): Diagram {
  return { layout: { mode: "auto" }, elements };
}

describe("brand profiles", () => {
  it("bundles the Northwind example profile and rejects unknown ids", () => {
    expect(brandIds()).toContain("northwind");
    expect(brand.name).toBe("Northwind");
    expect(brand.status).toBe("provisional");
    expect(() => loadBrand("acme")).toThrow(/unknown brand "acme"; available: .*northwind/);
  });

  it("maps the default theme and the starter's house colors into the palette", () => {
    const houseColors = [
      DEFAULT_THEME.textColor,
      DEFAULT_THEME.mutedTextColor,
      DEFAULT_THEME.lineColor,
      DEFAULT_THEME.groupColor,
      "#5c4400",
      "#fff2cc",
      "#b85450",
      "#8C4FFF",
      "#d79b00",
      "#9673a6",
      "#2f6fad",
    ];
    for (const color of houseColors) expect(palette).toContain(brandColor(color, brand));
  });

  it("maps an Eraser sequence lifeline onto a house color the brand can recolor", () => {
    const diagram = importEraserCode(
      ["Alice [color: blue]", "Bob [color: green]", "Alice > Bob: hello"].join("\n"),
      "sequence",
    );
    const lifelines = diagram.elements.filter(
      (element) => element.tag === "Divider" && element.id.endsWith("-lifeline"),
    );
    expect(lifelines.length).toBeGreaterThan(0);
    for (const line of lifelines) {
      expect(line.color && brand.colorMap[line.color]).toBeTruthy();
    }
    const branded = applyBrand(diagram, brand);
    for (const line of branded.elements) {
      if (line.tag !== "Divider" || !line.id.endsWith("-lifeline") || !line.color) continue;
      expect(palette.has(line.color)).toBe(true);
    }
    expect(checkBrand(branded, brand).filter((issue) => issue.code === "brand-off-palette")).toEqual([]);
  });

  it("keeps clear values and colors outside the house style for the check to report", () => {
    expect(brandColor("transparent", brand)).toBe("transparent");
    expect(brandColor("none", brand)).toBe("none");
    expect(brandColor("#123456", brand)).toBe("#123456");
    expect(brandColor("#fff", brand)).toBe("#FFFFFF");
    expect(brandColor("black", brand)).toBe(brand.palette.ink!.hex);
    expect(NAMED_COLORS.black).toBe(DEFAULT_THEME.textColor);
  });

  it("re-skins a diagram without touching its structure", () => {
    const branded = applyBrand(STARTER_DIAGRAM, brand);
    expect(branded.brand).toBe("northwind");
    expect(branded.theme).toMatchObject(brand.theme);
    expect(branded.elements.map((element) => element.id)).toEqual(
      STARTER_DIAGRAM.elements.map((element) => element.id),
    );
    const banner = branded.elements.find((element) => element.id === "classification");
    expect(banner).toMatchObject({
      text: "INTERNAL · DRAFT",
      color: brand.palette.ink!.hex,
      bgColor: brand.palette.mist!.hex,
    });
    const f1 = branded.elements.find((element) => element.id === "f1");
    expect(f1).toMatchObject({ color: brand.palette.accent!.hex });
    expect(STARTER_DIAGRAM.elements.find((element) => element.id === "f1")).toMatchObject({
      color: "#d79b00",
    });
  });

  it("recolors nested text and title colors", () => {
    const branded = applyBrand(
      diagramWith([
        { tag: "Group", id: "g", title: { text: "Zone", color: "#b85450" }, titleBgColor: "#eeeeee" },
        { tag: "Shape", id: "s", texts: [{ text: "Task", color: "#333333" }], iconColor: "#2f6fad" },
      ]),
      brand,
    );
    expect(branded.elements[0]).toMatchObject({
      title: { text: "Zone", color: brand.palette.ink!.hex },
      titleBgColor: brand.palette.mist!.hex,
    });
    expect(branded.elements[1]).toMatchObject({
      texts: [{ text: "Task", color: brand.palette.ink!.hex }],
      iconColor: brand.palette.slate!.hex,
    });
  });

  it("keeps text readable when its line color is too light for text: every house color as text clears 4.5:1", () => {
    const fills = new Set(["mist", "paper", "white"]);
    for (const [house, name] of Object.entries(brand.colorMap)) {
      const text = brandTextColor(house, brand);
      expect(palette, house).toContain(text);
      if (fills.has(name) || contrastRatio(brandColor(house, brand), brand.theme.background) >= 4.5) continue;
      expect(contrastRatio(text, brand.theme.background), house).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio(text, brand.palette.paper!.hex), house).toBeGreaterThanOrEqual(4.5);
    }
    const [boundary, note, legend] = applyBrand(
      diagramWith([
        { tag: "Group", id: "boundary", title: { text: "Trust boundary", color: "#B85450" }, color: "#B85450" },
        { tag: "Textbox", id: "note", text: "Owner", color: "#555555" },
        { tag: "Shape", id: "legend", color: "#1F4E79", texts: [{ text: "In scope", color: "#1F4E79" }] },
      ]),
      brand,
    ).elements;
    expect(boundary).toMatchObject({ color: brand.palette.alert!.hex, title: { color: brand.palette.ink!.hex } });
    expect(note).toMatchObject({ color: brand.palette.ink!.hex });
    expect(legend).toMatchObject({ color: brand.palette.accent!.hex, texts: [{ color: brand.palette.ink!.hex }] });
  });

  it("draws a divider's label in a readable color even when its line takes a light palette color", async () => {
    const divider: DividerElement = {
      tag: "Divider",
      id: "edge",
      start: [0, 0],
      end: [300, 0],
      label: "Trust boundary",
      color: "#B85450",
    };
    const labelColor = async (diagram: Diagram) => {
      const node = (await layoutDiagram(diagram)).nodeById.get("edge");
      return node?.kind === "divider" ? node.label?.lines[0]?.color : undefined;
    };
    expect(await labelColor(diagramWith([divider]))).toBe("#B85450");
    const branded = applyBrand(diagramWith([divider]), brand);
    expect(branded.elements[0]).toMatchObject({ color: brand.palette.alert!.hex });
    expect(await labelColor(branded)).toBe(brand.palette.ink!.hex);
  });

  it("passes the branded starter and flags off-palette colors with the nearest palette color", () => {
    expect(checkBrand(applyBrand(STARTER_DIAGRAM, brand), brand)).toEqual([]);
    const issues = checkBrand(
      applyBrand(
        diagramWith([
          { tag: "Shape", id: "box", text: "Box", bgColor: "#1166EE", color: "#b85450" },
          { tag: "Relationship", id: "e", from: "box", to: "box", color: "orange" },
        ]),
        brand,
      ),
      brand,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: "brand-off-palette",
        ids: ["box"],
        message: expect.stringContaining("#1166EE (nearest: accent)"),
      }),
      expect.objectContaining({ code: "brand-off-palette", ids: ["e"] }),
    ]);
    expect(nearestPaletteColor("#000000", brand)).toBe("ink");
  });

  it("flags a theme the brand does not own", () => {
    const issues = checkBrand({ ...diagramWith([]), theme: { background: "#000000" } }, brand);
    expect(issues).toEqual([
      expect.objectContaining({ code: "brand-off-palette", message: expect.stringContaining("theme") }),
      expect.objectContaining({ code: "brand-contrast", message: "theme textColor #0F172A is 1.17:1 on #000000; it needs 4.5:1" }),
      expect.objectContaining({ code: "brand-contrast", message: expect.stringContaining("theme mutedTextColor") }),
      expect.objectContaining({ code: "brand-contrast", message: expect.stringContaining("theme groupColor") }),
    ]);
  });

  it("gives each classification banner its own outline and fill, each at 3:1 or better", () => {
    const banners = [
      { id: "public", bgColor: "#d5e8d4", color: "#82b366" },
      { id: "customer-shareable", bgColor: "#dae8fc", color: "#6c8ebf" },
      { id: "internal", bgColor: "#fff2cc", color: "#d6b656" },
      { id: "confidential", bgColor: "#f8cecc", color: "#b85450" },
    ];
    const branded = applyBrand(
      diagramWith(banners.map((banner) => ({ tag: "Shape" as const, text: banner.id.toUpperCase(), ...banner }))),
      brand,
    ).elements as { id: string; color: string; bgColor: string }[];
    for (const banner of branded)
      expect(contrastRatio(banner.color, banner.bgColor), banner.id).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < branded.length; i++)
      for (let j = i + 1; j < branded.length; j++) {
        const [a, b] = [branded[i]!, branded[j]!];
        expect(`${a.color} on ${a.bgColor}`, `${a.id} vs ${b.id}`).not.toBe(`${b.color} on ${b.bgColor}`);
        expect(leastDeltaE(a.color, b.color).value, `${a.id} vs ${b.id} outlines`).toBeGreaterThanOrEqual(20);
      }
  });

  it("keeps the five house flow classes apart after branding, by color or by line style", () => {
    const flows = [
      { id: "customer-content", color: "#d79b00" },
      { id: "personal", color: "#9673a6" },
      { id: "credentials", color: "#b85450" },
      { id: "metadata", color: "#2f6fad" },
      { id: "public", color: "#777777" },
    ];
    const branded = applyBrand(
      diagramWith([
        { tag: "Shape", id: "a", text: "A" },
        ...flows.map((flow) => ({ tag: "Relationship" as const, from: "a", to: "a", ...flow })),
      ]),
      brand,
    ).elements.filter((element) => element.tag === "Relationship") as RelationshipElement[];
    const byId = new Map(branded.map((flow) => [flow.id, flow]));
    expect(byId.get("public")).toMatchObject({ color: brand.palette.slate!.hex, lineStyle: "dotted" });
    expect(byId.get("metadata")).toMatchObject({ color: brand.palette.slate!.hex });
    expect(byId.get("metadata")!.lineStyle).toBeUndefined();
    for (const flow of branded)
      expect(contrastRatio(flow.color!, brand.theme.background), flow.id).toBeGreaterThanOrEqual(3);
    for (let i = 0; i < branded.length; i++)
      for (let j = i + 1; j < branded.length; j++) {
        const [a, b] = [branded[i]!, branded[j]!];
        const sameStyle = (a.lineStyle ?? "solid") === (b.lineStyle ?? "solid");
        if (sameStyle)
          expect(leastDeltaE(a.color!, b.color!).value, `${a.id} vs ${b.id}`).toBeGreaterThanOrEqual(20);
      }
    expect(checkBrand(applyBrand(diagramWith(branded), brand), brand)).toEqual([]);
  });

  it("keeps a line style the connector sets itself", () => {
    const [, flow] = applyBrand(
      diagramWith([
        { tag: "Shape", id: "a", text: "A" },
        { tag: "Relationship", id: "e", from: "a", to: "a", color: "#777777", lineStyle: "dashed" },
      ]),
      brand,
    ).elements;
    expect(flow).toMatchObject({ color: brand.palette.slate!.hex, lineStyle: "dashed" });
  });

  it("keeps secondary text readable: every theme text color clears 4.5:1 on the background", () => {
    for (const key of ["textColor", "mutedTextColor"] as const)
      expect(contrastRatio(brand.theme[key], brand.theme.background), key).toBeGreaterThanOrEqual(4.5);
  });

  it("rejects a flow style for a color the profile does not map", () => {
    const raw = JSON.parse(readFileSync(new URL("../brands/northwind.json", import.meta.url), "utf8"));
    const result = BrandSchema.safeParse({ ...raw, flowStyles: { "#123456": "dotted" } });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe("flowStyles #123456 is not in colorMap");
  });

  it("flags connectors too light to see and connector colors too close to tell apart", () => {
    const issues = checkBrand(
      diagramWith([
        { tag: "Shape", id: "a", text: "A" },
        { tag: "Relationship", id: "metadata", from: "a", to: "a", color: "#64748B" },
        { tag: "Relationship", id: "public", from: "a", to: "a", color: "#94A3B8" },
        { tag: "Relationship", id: "dotted", from: "a", to: "a", color: "#94A3B8", lineStyle: "dotted" },
      ]),
      brand,
    );
    expect(issues).toEqual([
      expect.objectContaining({
        code: "brand-contrast",
        ids: ["public"],
        message: "public is drawn in #94A3B8, 2.56:1 on #FFFFFF; a connector needs 3:1, so use a darker palette color",
      }),
      expect.objectContaining({ code: "brand-contrast", ids: ["dotted"] }),
      expect.objectContaining({
        code: "brand-indistinct",
        ids: ["metadata", "public"],
        message: expect.stringMatching(/^solid connectors in #64748B \(metadata\) and #94A3B8 \(public\) differ by ΔE 18\.\d under protanopia vision/),
      }),
    ]);
  });

  it("flags misspelled brand names but not the preferred one or URLs", () => {
    expect(wordmarkMisspellings("North Wind and North-Wind and northwind", brand)).toEqual([
      "North Wind",
      "North-Wind",
      "northwind",
    ]);
    expect(wordmarkMisspellings("Northwind sends data", brand)).toEqual([]);
    expect(wordmarkMisspellings("see docs.example.com/northwind-diagrams", brand)).toEqual([]);
    expect(wordmarkMisspellings("North region", brand)).toEqual([]);
    const issues = checkBrand(
      diagramWith([
        { tag: "Icon", id: "i", icon: "lucide:user", texts: [{ text: "North Wind staff" }] },
        { tag: "Group", id: "g", title: "North-wind tenant" },
      ]),
      brand,
    );
    expect(issues.map((issue) => [issue.code, issue.ids[0]])).toEqual([
      ["brand-wordmark", "i"],
      ["brand-wordmark", "g"],
    ]);
  });

  it("flags logos the profile keeps out of diagrams", () => {
    const issues = checkBrand(
      diagramWith([{ tag: "Icon", id: "logo", icon: "lucide:compass", texts: [{ text: "Northwind" }] }]),
      brand,
    );
    expect(issues).toEqual([expect.objectContaining({ code: "brand-logo", ids: ["logo"] })]);
  });

  it("renders with the brand from an option or the file, and `none` keeps the house look", async () => {
    const branded = await renderDiagram(STARTER_DIAGRAM, { brand: "northwind", format: "png" });
    expect(branded.brand?.id).toBe("northwind");
    expect(branded.issues).toEqual([]);
    expect(branded.svg).toContain(`font-family="Inter, 'Helvetica Neue', Arial, sans-serif"`);
    expect(branded.svg).not.toContain("Northwind Sans");
    expect(branded.svg).toContain('stroke="#0284C7"');
    expect(branded.svg).not.toContain("#d79b00");
    expect(branded.png?.length).toBeGreaterThan(1000);

    const fromFile = await renderDiagram({ ...STARTER_DIAGRAM, brand: "northwind" });
    expect(fromFile.brand?.id).toBe("northwind");
    expect(fromFile.svg).toContain('stroke="#0284C7"');

    const house = await renderDiagram({ ...STARTER_DIAGRAM, brand: "northwind" }, { brand: "none" });
    expect(house.brand).toBeUndefined();
    expect(house.svg).toContain("font-family=\"Inter, 'Helvetica Neue', Arial, sans-serif\"");
    expect(house.svg).toContain('stroke="#d79b00"');

    await expect(renderDiagram(STARTER_DIAGRAM, { brand: "acme" })).rejects.toThrow(/unknown brand/);
  });
});

describe("brand cli", () => {
  const bin = join(dirname(fileURLToPath(import.meta.url)), "..", "bin", "diagram-kit");

  it("renders and checks with --brand and lists the profiles", { timeout: 20_000 }, () => {
    const dir = tempDir("brand-cli");
    const input = join(dir, "starter.json");
    writeFileSync(input, JSON.stringify(STARTER_DIAGRAM));

    const render = spawnSync(
      bin,
      ["render", input, "--brand", "northwind", "--strict", "-o", join(dir, "starter.svg")],
      { encoding: "utf8" },
    );
    expect(render.status).toBe(0);
    expect(render.stderr).toContain("the Northwind brand profile is provisional");
    expect(readFileSync(join(dir, "starter.svg"), "utf8")).toContain("#0284C7");

    const offBrand = join(dir, "off-brand.json");
    writeFileSync(
      offBrand,
      JSON.stringify({
        ...STARTER_DIAGRAM,
        elements: [...STARTER_DIAGRAM.elements, { tag: "Textbox", id: "note", text: "North Wind", color: "#00AA00" }],
      }),
    );
    const check = spawnSync(bin, ["check", offBrand, "--brand", "northwind", "--strict", "--json"], {
      encoding: "utf8",
    });
    expect(check.status).toBe(1);
    const report = JSON.parse(check.stdout) as Record<string, { code: string }[]>;
    expect(report[offBrand]!.map((issue) => issue.code).sort()).toEqual([
      "brand-off-palette",
      "brand-wordmark",
      "low-contrast",
    ]);

    expect(execFileSync(bin, ["brands"], { encoding: "utf8" })).toContain("northwind");
    expect(execFileSync(bin, ["brands", "northwind"], { encoding: "utf8" })).toContain(
      "accent     #0284C7",
    );
  });
});
