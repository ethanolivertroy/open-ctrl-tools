import { type Brand, loadBrand } from "../brand.js";
import type { Issue } from "../check.js";
import { DEFAULT_THEME, type Theme } from "../measure.js";
import { normalizeSvg } from "../render/normalize.js";
import { svgToPdf } from "../render/pdf.js";
import { svgToPng } from "../render/png.js";
import { assertSvgSize, MAX_SVG_BYTES } from "../render/svgLimit.js";
import {
  type DiagramEngine,
  type EngineInputKind,
  type EngineLanguage,
  type EngineRenderOptions,
  type EngineRenderResult,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
} from "./types.js";

/** The bundled font first, so text measured with Inter is drawn with Inter. */
export const DEFAULT_FONT_STACK = "Inter, 'Helvetica Neue', Arial, sans-serif";

export interface SvgDrawContext {
  /** Brand profile, or undefined for the house look. */
  brand?: Brand;
  /** Background, text, and line colors from the brand or the house theme. */
  theme: Pick<Theme, "background" | "textColor" | "mutedTextColor" | "lineColor" | "groupColor">;
  /** Font stack to ask the engine for. Every family in its output is mapped to this stack anyway. */
  fontFamily: string;
  /** Largest SVG the engine may return; pass it to the engine's own output limit when it has one. */
  maxSvgBytes: number;
  /** Whether the background is painted; an engine that draws its own canvas leaves it out when false. */
  background: boolean;
  /** Directory relative files (icons, imports) resolve against. */
  baseDir?: string;
  /** One of the definition's `layouts`, already checked. */
  layout?: string;
}

export interface SvgDrawing {
  svg: string;
  /** Values for CSS custom properties in the SVG, for example brand colors. */
  variables?: Record<string, string>;
  /** Diagram kind, for Mermaid sources. */
  mermaidType?: string;
  title?: string;
  /** Plain-text account of the picture, for the PNG and PDF metadata. */
  description?: string;
  notes?: string[];
  /** Problems the engine reported about the source, such as colors off the brand palette. */
  issues?: Issue[];
}

/**
 * An engine that turns text into SVG. `defineSvgEngine` adds everything after
 * that: the size cap, normalization (CSS, variables, markers, fonts, embedded
 * source, network references), the background, PNG, and PDF.
 */
export interface SvgEngineDefinition {
  id: string;
  name: string;
  summary: string;
  inputs: readonly Exclude<EngineInputKind, "diagram">[];
  /** Mermaid diagram kinds, when `inputs` has `mermaid`. */
  mermaidTypes?: readonly string[];
  /** Languages and file extensions, when `inputs` has `text`. */
  languages?: readonly EngineLanguage[];
  /** Layout algorithms, the default first. */
  layouts?: readonly string[];
  /**
   * `vector` (default) tries the vector PDF writer and falls back to a page
   * image when it fails. `raster` always draws the PDF page as an image, for
   * engines whose SVG is known not to convert.
   */
  pdf?: "vector" | "raster";
  status(): Promise<EngineStatus>;
  draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing>;
}

function sourceName(source: EngineSource): string {
  switch (source.kind) {
    case "diagram":
      return "diagram JSON";
    case "mermaid":
      return "Mermaid";
    case "text":
      return source.language;
    default: {
      const exhaustive: never = source;
      return String(exhaustive);
    }
  }
}

/** Paints the background under the drawing. */
function withBackground(svg: string, color: string, width: number, height: number): string {
  const root = /<svg\b[^>]*>/.exec(svg);
  if (!root) return svg;
  const box = /\sviewBox="([^"]+)"/.exec(root[0])?.[1]?.trim().split(/[\s,]+/).map(Number);
  const [x, y, w, h] =
    box && box.length === 4 && box.every((value) => Number.isFinite(value)) ? box : [0, 0, width, height];
  const rect = `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`;
  const at = root.index + root[0].length;
  return `${svg.slice(0, at)}${rect}${svg.slice(at)}`;
}

/** Vector PDF, or a page image with a note when the vector writer cannot read the SVG. */
function pdfOf(
  svg: string,
  meta: { title?: string; description?: string },
  mode: "vector" | "raster",
): { pdf: Buffer; note?: string } {
  const options = {
    ...(meta.title ? { title: meta.title } : {}),
    ...(meta.description ? { description: meta.description } : {}),
  };
  if (mode === "raster") return { pdf: svgToPdf(svg, { ...options, raster: true }) };
  try {
    return { pdf: svgToPdf(svg, options) };
  } catch (error) {
    return {
      pdf: svgToPdf(svg, { ...options, raster: true }),
      note: `the PDF is a page image because the vector writer failed: ${(error as Error).message}`,
    };
  }
}

export function defineSvgEngine(definition: SvgEngineDefinition): DiagramEngine {
  const accepts = (source: EngineSource): boolean => {
    switch (source.kind) {
      case "diagram":
        return false;
      case "mermaid":
        return definition.inputs.includes("mermaid");
      case "text":
        return (
          definition.inputs.includes("text") &&
          (definition.languages ?? []).some((language) => language.id === source.language)
        );
      default: {
        const exhaustive: never = source;
        return Boolean(exhaustive);
      }
    }
  };

  return {
    id: definition.id,
    name: definition.name,
    summary: definition.summary,
    inputs: definition.inputs,
    formats: ["png", "svg", "pdf"],
    features: [],
    mermaidTypes: definition.mermaidTypes ?? [],
    languages: definition.languages ?? [],
    layouts: definition.layouts ?? [],
    status: () => definition.status(),

    async render(source: EngineSource, options: EngineRenderOptions = {}): Promise<EngineRenderResult> {
      if (options.format === "drawio")
        throw new EngineInputError(definition.id, `the ${definition.id} engine does not write .drawio; use --engine drawio`);
      if (!accepts(source))
        throw new EngineInputError(definition.id, `the ${definition.id} engine does not draw ${sourceName(source)}`);
      const brand = options.brand && options.brand !== "none" ? loadBrand(options.brand) : undefined;
      const theme = brand?.theme ?? DEFAULT_THEME;
      const fontFamily = brand?.fonts.stack ?? DEFAULT_FONT_STACK;
      const maxSvgBytes = options.maxSvgBytes ?? MAX_SVG_BYTES;
      const drawing = await definition.draw(source, {
        ...(brand ? { brand } : {}),
        theme,
        fontFamily,
        maxSvgBytes,
        background: options.background !== false,
        ...(options.baseDir ? { baseDir: options.baseDir } : {}),
        ...(options.layout ? { layout: options.layout } : {}),
      });
      assertSvgSize(drawing.svg, maxSvgBytes);
      const normalized = normalizeSvg(drawing.svg, {
        fontFamily,
        ...(drawing.variables ? { variables: drawing.variables } : {}),
      });
      const svg =
        options.background === false
          ? normalized.svg
          : withBackground(normalized.svg, theme.background, normalized.width, normalized.height);
      assertSvgSize(svg, maxSvgBytes);
      const notes = [...(drawing.notes ?? []), ...normalized.notes];
      let png: Buffer | undefined;
      let pdf: Buffer | undefined;
      const meta = {
        ...(drawing.title ? { title: drawing.title } : {}),
        ...(drawing.description ? { description: drawing.description } : {}),
      };
      if (options.format === "png") png = svgToPng(svg, { scale: options.scale, ...meta });
      if (options.format === "pdf") {
        const written = pdfOf(svg, meta, definition.pdf ?? "vector");
        pdf = written.pdf;
        if (written.note) notes.push(written.note);
      }
      return {
        engine: definition.id,
        svg,
        ...(png ? { png } : {}),
        ...(pdf ? { pdf } : {}),
        width: normalized.width,
        height: normalized.height,
        issues: drawing.issues ?? [],
        ...(brand ? { brand } : {}),
        ...(drawing.mermaidType ? { mermaidType: drawing.mermaidType } : {}),
        notes,
      };
    },
  };
}
