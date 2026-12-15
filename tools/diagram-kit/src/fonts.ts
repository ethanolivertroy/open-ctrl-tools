import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

import type * as fontkit from "fontkit";

const require = createRequire(import.meta.url);
let fontkitModule: typeof fontkit | undefined;
function loadFontkit(): typeof fontkit {
  return (fontkitModule ??= require("fontkit") as typeof fontkit);
}

export const FONT_FAMILY = "Inter";

const FONT_DIR = fileURLToPath(new URL("../assets/fonts/", import.meta.url));

const WEIGHT_FILES = {
  400: "Inter-Regular.ttf",
  500: "Inter-Medium.ttf",
  600: "Inter-SemiBold.ttf",
  700: "Inter-Bold.ttf",
} as const;

type SupportedWeight = keyof typeof WEIGHT_FILES;

export function fontFiles(): string[] {
  return Object.values(WEIGHT_FILES).map((file) => `${FONT_DIR}${file}`);
}

/** Maps a CSS weight to the closest bundled face, matching what the rasterizer picks. */
export function nearestWeight(weight: number): SupportedWeight {
  if (weight < 450) return 400;
  if (weight < 550) return 500;
  if (weight < 650) return 600;
  return 700;
}

const fonts = new Map<SupportedWeight, fontkit.Font>();

function fontFor(weight: number): fontkit.Font {
  const resolved = nearestWeight(weight);
  let font = fonts.get(resolved);
  if (!font) {
    const path = `${FONT_DIR}${WEIGHT_FILES[resolved]}`;
    if (!existsSync(path)) throw new Error(`missing bundled font ${path}`);
    const opened = loadFontkit().openSync(path);
    if (!("layout" in opened))
      throw new Error(`${path} is a font collection, expected a single face`);
    font = opened;
    fonts.set(resolved, font);
  }
  return font;
}

const widths = new Map<string, number>();

export function measureText(text: string, fontSize: number, fontWeight = 400): number {
  if (text.length === 0) return 0;
  const key = `${nearestWeight(fontWeight)}|${text}`;
  let unitsWidth = widths.get(key);
  if (unitsWidth === undefined) {
    const font = fontFor(fontWeight);
    unitsWidth = font.layout(text).advanceWidth / font.unitsPerEm;
    widths.set(key, unitsWidth);
  }
  return unitsWidth * fontSize;
}

export const LINE_HEIGHT = 1.3;

export function lineHeight(fontSize: number): number {
  return fontSize * LINE_HEIGHT;
}

/** Distance from the top of a line box to its baseline. */
export function baselineOffset(fontSize: number): number {
  return fontSize * 0.98;
}

// Inter has no box-drawing glyphs, which diagram text uses for rules and arrows, and no heavy
// check marks or midline ellipsis, which have close equivalents it does draw.
const GLYPH_SUBSTITUTES: Record<string, string> = {
  "✔": "✓",
  "✘": "✗",
  "⋯": "…",
  "─": "—",
  "━": "—",
  "═": "—",
  "│": "|",
  "┃": "|",
  "║": "|",
  "┌": "+",
  "┐": "+",
  "└": "+",
  "┘": "+",
  "├": "+",
  "┤": "+",
  "┬": "+",
  "┴": "+",
  "┼": "+",
};
const MISSING_GLYPHS = new RegExp(`[${Object.keys(GLYPH_SUBSTITUTES).join("")}]`, "g");

/** Replaces characters Inter cannot draw with the closest glyph it has. */
export function substituteMissingGlyphs(text: string): string {
  return text.replace(MISSING_GLYPHS, (char) => GLYPH_SUBSTITUTES[char] ?? char);
}

// Whitespace, controls, variation selectors, and joiners shape other characters and draw nothing.
const DRAWS_NOTHING = /[\s\p{Cc}\p{Default_Ignorable_Code_Point}]/u;

/** Characters in already substituted text that the bundled faces cannot draw, each listed once. */
export function missingGlyphs(text: string): string[] {
  const font = fontFor(400);
  const missing = new Set<string>();
  for (const char of text) {
    if (DRAWS_NOTHING.test(char)) continue;
    if (!font.hasGlyphForCodePoint(char.codePointAt(0)!)) missing.add(char);
  }
  return [...missing];
}

/**
 * Splits on explicit newlines, then greedily wraps each paragraph at
 * `maxWidth`. Paragraphs that already fit keep their exact spacing. A single
 * word wider than `maxWidth` stays on its own line rather than being broken.
 */
export function wrapText(
  text: string,
  fontSize: number,
  fontWeight: number,
  maxWidth?: number,
): string[] {
  const lines: string[] = [];
  for (const paragraph of substituteMissingGlyphs(text).split("\n")) {
    if (maxWidth === undefined || measureText(paragraph, fontSize, fontWeight) <= maxWidth) {
      lines.push(paragraph);
      continue;
    }
    let line = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = line ? `${line} ${word}` : word;
      if (!line || measureText(candidate, fontSize, fontWeight) <= maxWidth) {
        line = candidate;
      } else {
        lines.push(line);
        line = word;
      }
    }
    lines.push(line);
  }
  return lines;
}
