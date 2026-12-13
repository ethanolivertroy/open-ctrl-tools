import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import type { Issue } from "./check.js";
import { resolveColor } from "./colors.js";
import {
  GRAPHIC_CONTRAST,
  contrastRatio,
  formatRatio,
  leastDeltaE,
  opaqueHex,
} from "./contrast.js";
import { type Diagram, type DiagramElement, LineStyleSchema, type TextSpec } from "./schema.js";

/** Smallest CIE76 difference, under any simulated color vision, at which two flow colors read as different classes. */
const DISTINCT_DELTA_E = 20;
/** WCAG 2.1 minimum for body text. */
const TEXT_CONTRAST = 4.5;

const BRANDS_DIR = fileURLToPath(new URL("../brands/", import.meta.url));

const Hex = z.string().regex(/^#[0-9A-F]{6}$/, "an upper-case #RRGGBB color");

export const BrandSchema = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    name: z.string().min(1),
    /** `provisional` until every rule is confirmed against the brand owner's source. */
    status: z.enum(["provisional", "confirmed"]),
    statusNote: z.string(),
    sources: z.array(z.object({ name: z.string(), url: z.string(), used: z.string() })).min(1),
    theme: z.object({
      background: Hex,
      textColor: Hex,
      mutedTextColor: Hex,
      lineColor: Hex,
      groupColor: Hex,
    }),
    palette: z.record(z.string(), z.object({ hex: Hex, use: z.string() })),
    /** House-style color to the name of the palette color that replaces it. */
    colorMap: z.record(Hex, z.string()),
    /**
     * House-style text color to the palette color text in it takes, where the
     * `colorMap` color is fine for a line or fill but too light for text.
     */
    textColorMap: z.record(Hex, z.string()).default({}),
    /**
     * House-style connector color to the line style its flows take, for flow
     * classes whose palette colors are too close to tell apart by color alone.
     * A connector that sets its own `lineStyle` keeps it.
     */
    flowStyles: z.record(Hex, LineStyleSchema).default({}),
    fonts: z.object({
      primary: z.string(),
      stack: z.string(),
      allowed: z.array(z.string()).min(1),
      note: z.string(),
    }),
    naming: z.object({ preferred: z.string(), pattern: z.string(), note: z.string() }),
    logo: z.object({ inDiagrams: z.boolean(), iconRefs: z.array(z.string()), note: z.string() }),
  })
  .superRefine((brand, ctx) => {
    const hexes = new Set(Object.values(brand.palette).map((color) => color.hex));
    for (const [from, to] of Object.entries(brand.colorMap))
      if (!brand.palette[to])
        ctx.addIssue({ code: "custom", message: `colorMap ${from} names unknown color ${to}` });
    for (const [from, to] of Object.entries(brand.textColorMap))
      if (!brand.palette[to])
        ctx.addIssue({ code: "custom", message: `textColorMap ${from} names unknown color ${to}` });
    for (const from of Object.keys(brand.flowStyles))
      if (!brand.colorMap[from])
        ctx.addIssue({ code: "custom", message: `flowStyles ${from} is not in colorMap` });
    for (const [key, value] of Object.entries(brand.theme))
      if (!hexes.has(value))
        ctx.addIssue({ code: "custom", message: `theme.${key} ${value} is not in the palette` });
  });
export type Brand = z.infer<typeof BrandSchema>;

/** Ids of the bundled brand profiles. */
export function brandIds(): string[] {
  return readdirSync(BRANDS_DIR)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .sort();
}

export function loadBrand(id: string): Brand {
  const ids = brandIds();
  if (!ids.includes(id))
    throw new Error(`unknown brand "${id}"; available: ${ids.join(", ") || "none"}`);
  const raw = JSON.parse(readFileSync(`${BRANDS_DIR}${id}.json`, "utf8")) as unknown;
  const result = BrandSchema.safeParse(raw);
  if (!result.success)
    throw new Error(
      `brand ${id} is invalid: ${result.error.issues.map((issue) => issue.message).join("; ")}`,
    );
  return result.data;
}

function paletteHexes(brand: Brand): Set<string> {
  return new Set(Object.values(brand.palette).map((color) => color.hex));
}

function isClear(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return lower === "transparent" || lower === "none";
}

/** Upper-case #RRGGBB for a hex code or an Eraser color name, else undefined. */
function normalize(value: string): string | undefined {
  const resolved = resolveColor(value);
  if (!resolved) return undefined;
  if (/^#[0-9A-F]{3}$/.test(resolved))
    return `#${[...resolved.slice(1)].map((c) => c + c).join("")}`;
  return /^#[0-9A-F]{6}$/.test(resolved) ? resolved : undefined;
}

/** The palette color a house-style color maps to; anything else is left alone for the check to report. */
export function brandColor(value: string, brand: Brand): string {
  if (isClear(value)) return value;
  const hex = normalize(value);
  if (!hex) return value;
  const name = brand.colorMap[hex];
  return name ? brand.palette[name]!.hex : hex;
}

/** The palette color house-style text in `value` takes. */
export function brandTextColor(value: string, brand: Brand): string {
  const name = brand.textColorMap[normalize(value) ?? ""];
  return name ? brand.palette[name]!.hex : brandColor(value, brand);
}

const COLOR_KEYS = ["color", "bgColor", "titleBgColor", "iconColor"] as const;

function recolorText<T extends TextSpec>(spec: T, brand: Brand): T {
  return spec.color ? { ...spec, color: brandTextColor(spec.color, brand) } : spec;
}

function recolor(element: DiagramElement, brand: Brand): DiagramElement {
  const out: Record<string, unknown> = { ...element };
  if (
    (element.tag === "Relationship" || element.tag === "Divider") &&
    element.lineStyle === undefined &&
    element.color !== undefined
  ) {
    const style = brand.flowStyles[normalize(element.color) ?? ""];
    if (style) out.lineStyle = style;
  }
  for (const key of COLOR_KEYS) {
    const value = out[key];
    if (typeof value !== "string") continue;
    out[key] = key === "color" && element.tag === "Textbox" ? brandTextColor(value, brand) : brandColor(value, brand);
  }
  if (Array.isArray(out.texts))
    out.texts = (out.texts as TextSpec[]).map((spec) => recolorText(spec, brand));
  if (out.title && typeof out.title === "object")
    out.title = recolorText(out.title as TextSpec, brand);
  return out as DiagramElement;
}

/**
 * Re-skins a diagram drawn in the house style: the brand's theme replaces the
 * theme colors (font scale is kept) and every house-style color on an element
 * becomes its palette equivalent. Colors outside the house style are kept, so
 * `checkBrand` can report them.
 */
export function applyBrand(diagram: Diagram, brand: Brand): Diagram {
  return {
    ...diagram,
    brand: brand.id,
    theme: { ...diagram.theme, ...brand.theme },
    elements: diagram.elements.map((element) => recolor(element, brand)),
  };
}

function hexDistance(a: string, b: string): number {
  const channels = (hex: string): number[] =>
    [1, 3, 5].map((i) => Number.parseInt(hex.slice(i, i + 2), 16));
  const [x, y] = [channels(a), channels(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
}

/** The palette color closest to `hex`, by name. */
export function nearestPaletteColor(hex: string, brand: Brand): string {
  let best = "";
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const [name, color] of Object.entries(brand.palette)) {
    const distance = hexDistance(hex, color.hex);
    if (distance < bestDistance) {
      best = name;
      bestDistance = distance;
    }
  }
  return best;
}

/** House-style colors every bundled brand maps, so a generated color can be recolored later. */
export function mappableHouseColors(): string[] {
  const brands = brandIds().map((id) => loadBrand(id));
  const first = brands[0];
  if (!first) return [];
  let keys = Object.keys(first.colorMap);
  for (const brand of brands.slice(1)) {
    const theirs = new Set(Object.keys(brand.colorMap));
    keys = keys.filter((key) => theirs.has(key));
  }
  return keys;
}

/**
 * House color closest to `hex` that stays readable as a line on white and maps,
 * on every bundled brand, to a palette color with the same contrast. Generated
 * strokes such as sequence lifelines use it so they land on the active palette
 * instead of a tint `checkBrand` rejects.
 */
export function nearestMappableColor(hex: string): string {
  const normalized = normalize(hex);
  const colors = mappableHouseColors();
  if (!normalized || colors.length === 0) return hex;
  const readable = colors.filter((color) => strokeOnEveryBrand(color));
  const pool = readable.length > 0 ? readable : colors;
  let best = pool[0]!;
  let bestDistance = hexDistance(normalized, best);
  for (const color of pool.slice(1)) {
    const distance = hexDistance(normalized, color);
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * House color closest to `hex` that clears WCAG body text on white and that
 * every bundled brand maps. Frame titles use it; a connector gray is often
 * just under 4.5:1.
 */
export function nearestMappableText(hex: string): string {
  const normalized = normalize(hex);
  const colors = mappableHouseColors().filter((color) => contrastRatio(color, "#FFFFFF") >= TEXT_CONTRAST);
  const pool = colors.length > 0 ? colors : mappableHouseColors();
  if (!normalized || pool.length === 0) return hex;
  let best = pool[0]!;
  let bestDistance = hexDistance(normalized, best);
  for (const color of pool.slice(1)) {
    const distance = hexDistance(normalized, color);
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

/**
 * House fill closest to `hex` that every bundled brand maps. Generated fills
 * such as sequence headers and activation bars use it. Fills are the house
 * colors too light to be a connector, so this does not reuse the stroke picker.
 */
export function nearestMappableFill(hex: string): string {
  const normalized = normalize(hex);
  const colors = mappableHouseColors();
  const lights = colors.filter((color) => contrastRatio(color, "#FFFFFF") < GRAPHIC_CONTRAST);
  const pool = lights.length > 0 ? lights : colors;
  if (!normalized || pool.length === 0) return hex;
  let best = pool[0]!;
  let bestDistance = hexDistance(normalized, best);
  for (const color of pool.slice(1)) {
    const distance = hexDistance(normalized, color);
    if (distance < bestDistance) {
      best = color;
      bestDistance = distance;
    }
  }
  return best;
}

/** True when `house` and the palette color it becomes on every brand clear a connector's contrast. */
function strokeOnEveryBrand(house: string): boolean {
  if (contrastRatio(house, "#FFFFFF") < GRAPHIC_CONTRAST) return false;
  for (const id of brandIds()) {
    const brand = loadBrand(id);
    const name = brand.colorMap[house];
    const mapped = name ? brand.palette[name]?.hex : undefined;
    if (!mapped || contrastRatio(mapped, brand.theme.background) < GRAPHIC_CONTRAST) return false;
  }
  return true;
}

function elementColors(element: DiagramElement): string[] {
  const record = element as Record<string, unknown>;
  const colors = COLOR_KEYS.map((key) => record[key]).filter(
    (value): value is string => typeof value === "string",
  );
  const specs: TextSpec[] = [
    ...(Array.isArray(record.texts) ? (record.texts as TextSpec[]) : []),
    ...(record.title && typeof record.title === "object" ? [record.title as TextSpec] : []),
  ];
  for (const spec of specs) if (spec.color) colors.push(spec.color);
  return colors;
}

function elementTexts(element: DiagramElement): string[] {
  const record = element as Record<string, unknown>;
  const texts: string[] = [];
  for (const key of ["text", "label", "title"])
    if (typeof record[key] === "string") texts.push(record[key]);
  if (record.title && typeof record.title === "object") texts.push((record.title as TextSpec).text);
  if (Array.isArray(record.texts)) for (const spec of record.texts as TextSpec[]) texts.push(spec.text);
  return texts;
}

function elementIcons(element: DiagramElement): string[] {
  const record = element as Record<string, unknown>;
  const icons = [record.icon];
  if (record.title && typeof record.title === "object")
    icons.push((record.title as Record<string, unknown>).icon);
  return icons.filter((icon): icon is string => typeof icon === "string");
}

/** Spellings of the brand name that differ from the preferred one. Words inside URLs and slugs are skipped. */
export function wordmarkMisspellings(text: string, brand: Brand): string[] {
  const pattern = new RegExp(`(?<![\\w./-])(?:${brand.naming.pattern})(?![\\w./-])`, "gi");
  return [...text.matchAll(pattern)]
    .map((match) => match[0])
    .filter((found) => found !== brand.naming.preferred);
}

/**
 * Brand compliance for a diagram the brand has been applied to: colors outside
 * the palette, misspelled brand names, and logos the profile keeps out of
 * diagrams. Cloud and vendor icons keep their own colors and are not checked.
 */
export function checkBrand(diagram: Diagram, brand: Brand): Issue[] {
  const issues: Issue[] = [];
  const allowed = paletteHexes(brand);
  const offPalette = (values: string[]): string[] => [
    ...new Set(
      values
        .filter((value) => !isClear(value))
        .map((value) => normalize(value) ?? value)
        .filter((hex) => !allowed.has(hex)),
    ),
  ];
  const describe = (colors: string[]): string =>
    colors
      .map((color) => {
        if (!/^#[0-9A-F]{6}$/.test(color)) return color;
        const mapped = brand.colorMap[color];
        return `${color} (${mapped ? `maps to ${mapped}` : `nearest: ${nearestPaletteColor(color, brand)}`})`;
      })
      .join(", ");

  const theme = diagram.theme ?? {};
  const themeColors = offPalette(
    (["background", "textColor", "mutedTextColor", "lineColor", "groupColor"] as const)
      .map((key) => theme[key])
      .filter((value): value is string => typeof value === "string"),
  );
  if (themeColors.length > 0)
    issues.push({
      level: "warning",
      code: "brand-off-palette",
      message: `theme uses ${describe(themeColors)}, outside the ${brand.name} palette`,
      ids: [],
    });

  const logos = new Set(brand.logo.iconRefs.map((ref) => ref.toLowerCase()));
  for (const element of diagram.elements) {
    const colors = offPalette(elementColors(element));
    if (colors.length > 0)
      issues.push({
        level: "warning",
        code: "brand-off-palette",
        message: `${element.id} uses ${describe(colors)}, outside the ${brand.name} palette`,
        ids: [element.id],
      });
    for (const text of elementTexts(element))
      for (const found of new Set(wordmarkMisspellings(text, brand)))
        issues.push({
          level: "warning",
          code: "brand-wordmark",
          message: `${element.id} writes "${found}"; write ${brand.naming.preferred}`,
          ids: [element.id],
        });
    if (!brand.logo.inDiagrams)
      for (const icon of elementIcons(element))
        if (logos.has(icon.toLowerCase()))
          issues.push({
            level: "warning",
            code: "brand-logo",
            message: `${element.id} uses ${icon}; ${brand.logo.note}`,
            ids: [element.id],
          });
  }
  issues.push(...flowContrastIssues(diagram, brand));
  return issues;
}

/**
 * The branded theme's text and lines against its background, every connector
 * against the background, and connector colors that share a line style but
 * that someone with normal or color-deficient vision cannot tell apart.
 */
function flowContrastIssues(diagram: Diagram, brand: Brand): Issue[] {
  const theme = { ...brand.theme, ...diagram.theme };
  const page = opaqueHex(theme.background);
  if (!page) return [];
  const issues: Issue[] = [];
  const minimums = [
    ["textColor", TEXT_CONTRAST],
    ["mutedTextColor", TEXT_CONTRAST],
    ["lineColor", GRAPHIC_CONTRAST],
    ["groupColor", GRAPHIC_CONTRAST],
  ] as const;
  for (const [key, minimum] of minimums) {
    const color = opaqueHex(theme[key]);
    if (!color) continue;
    const ratio = contrastRatio(color, page);
    if (ratio < minimum)
      issues.push({
        level: "warning",
        code: "brand-contrast",
        message: `theme ${key} ${color} is ${formatRatio(ratio)} on ${page}; it needs ${minimum}:1`,
        ids: [],
      });
  }

  const treatments = new Map<string, { color: string; style: string; ids: string[] }>();
  for (const element of diagram.elements) {
    if (element.tag !== "Relationship" && element.tag !== "Divider") continue;
    const color = opaqueHex(element.color ?? theme.lineColor);
    if (!color) continue;
    const ratio = contrastRatio(color, page);
    if (ratio < GRAPHIC_CONTRAST)
      issues.push({
        level: "warning",
        code: "brand-contrast",
        message:
          `${element.id} is drawn in ${color}, ${formatRatio(ratio)} on ${page}; ` +
          `a connector needs ${GRAPHIC_CONTRAST}:1, so use a darker palette color`,
        ids: [element.id],
      });
    const style = element.lineStyle ?? "solid";
    const key = `${color} ${style}`;
    const entry = treatments.get(key) ?? { color, style, ids: [] };
    entry.ids.push(element.id);
    treatments.set(key, entry);
  }
  const list = [...treatments.values()];
  for (let i = 0; i < list.length; i++)
    for (let j = i + 1; j < list.length; j++) {
      const [a, b] = [list[i]!, list[j]!];
      if (a.style !== b.style) continue;
      const least = leastDeltaE(a.color, b.color);
      if (least.value >= DISTINCT_DELTA_E) continue;
      issues.push({
        level: "warning",
        code: "brand-indistinct",
        message:
          `${a.style} connectors in ${a.color} (${a.ids[0]}) and ${b.color} (${b.ids[0]}) differ by ` +
          `ΔE ${least.value.toFixed(1)} under ${least.vision} vision; give one a different lineStyle or color`,
        ids: [a.ids[0]!, b.ids[0]!],
      });
    }
  return issues;
}
