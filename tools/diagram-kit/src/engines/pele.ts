import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

import { type Brand, brandColor, loadBrand } from "../brand.js";
import { measureText } from "../fonts.js";
import { DEFAULT_THEME } from "../measure.js";
import { assertMermaidLimits } from "../mermaid.js";
import { MermaidError, type MermaidErrorCode } from "../mermaidError.js";
import { DEFAULT_FONT_STACK, type SvgDrawContext, type SvgDrawing, defineSvgEngine } from "./svgEngine.js";
import {
  type DiagramEngine,
  type EngineSource,
  type EngineStatus,
  EngineInputError,
  EngineUnavailableError,
} from "./types.js";

/** The exact Pele release this engine is written and tested against. */
export const PELE_VERSION = "1.9.0";

/** Mermaid kinds Pele 1.9.0 draws. */
export const PELE_MERMAID_TYPES: readonly string[] = [
  "flowchart",
  "sequence",
  "class",
  "state",
  "er",
  "c4",
  "gantt",
  "pie",
  "gitGraph",
  "mindmap",
  "timeline",
  "journey",
  "quadrantChart",
  "requirement",
  "sankey",
  "xychart",
  "block",
  "packet",
  "kanban",
  "architecture",
  "radar",
  "treemap",
  "venn",
  "wardley",
  "ishikawa",
  "eventmodeling",
  "agentflow",
  "usecase",
  "railroad",
  "treeView",
  "cynefin",
  "swimlane",
];

const INSTALL_HINT = `run \`npm ci\` in diagram-kit, or \`npm install --save-optional --save-exact pele@${PELE_VERSION}\``;

/** The parts of Pele's API this engine calls. Declared here so the build does not need the optional package. */
export interface PeleModule {
  render(
    source: string,
    options?: {
      measurer?: { width(text: string, size: number, style: number): number };
      fontFamily?: string;
      fontFamilyMono?: string;
      fontSize?: number;
      idPrefix?: string;
      outputLimit?: number;
      linkSchemes?: string[];
      images?: boolean;
    },
  ): { svg: string; width: number; height: number; type: string; mermaidType: string };
  detectType(text: string): string | null;
}

export interface LoadedPele {
  module: PeleModule;
  version: string;
}

interface PeleErrorLike {
  name: string;
  code?: unknown;
  line?: unknown;
  column?: unknown;
  message: string;
}

/** Pele's style bits: bold is 1. Italic and monospace text are measured as regular Inter, which is how they render. */
const BOLD = 1;

/**
 * Text widths from the bundled Inter, the face resvg and the PDF writer draw
 * with, so boxes Pele sizes fit the text in every output format.
 */
const interMeasurer = {
  width(text: string, size: number, style: number): number {
    return measureText(text, size, style & BOLD ? 700 : 400);
  },
};

async function loadInstalledPele(): Promise<LoadedPele> {
  const require = createRequire(import.meta.url);
  let packageJson: string;
  try {
    packageJson = require.resolve("pele/package.json");
  } catch {
    throw new EngineUnavailableError("pele", `the optional "pele" package is not installed; ${INSTALL_HINT}`);
  }
  const { version } = JSON.parse(readFileSync(packageJson, "utf8")) as { version?: string };
  // The specifier is a variable so the build type-checks when the optional package is absent.
  const specifier = "pele";
  const module = (await import(specifier)) as PeleModule;
  return { module, version: version ?? "unknown" };
}

/** CSS custom properties Pele reads, set from the brand profile or the house theme. */
export function peleVariables(brand: Brand | undefined): Record<string, string> {
  const theme = brand?.theme ?? DEFAULT_THEME;
  const color = (house: string): string => (brand ? brandColor(house, brand) : house);
  const vars: Record<string, string> = {
    "--pele-bg": theme.background,
    "--pele-fg": theme.textColor,
    "--pele-muted": theme.mutedTextColor,
    "--pele-line": theme.lineColor,
    "--pele-border": theme.lineColor,
    "--pele-surface": color("#F5F5F5"),
    "--pele-surface-alt": color("#EEEEEE"),
    "--pele-font": brand?.fonts.stack ?? DEFAULT_FONT_STACK,
    "--pele-font-mono": brand?.fonts.stack ?? DEFAULT_FONT_STACK,
  };
  if (!brand) return vars;
  const accent = brand.palette.accent?.hex;
  if (accent) vars["--pele-accent"] = accent;
  const alert = brand.palette.alert?.hex;
  if (alert) vars["--pele-critical"] = alert;
  const series = [
    ...(accent ? [accent] : []),
    ...Object.values(brand.palette)
      .map((entry) => entry.hex)
      .filter((hex) => hex !== accent && hex !== theme.background),
  ].filter((hex, index, all) => all.indexOf(hex) === index);
  for (let i = 0; i < 8 && series.length; i++) vars[`--pele-series-${i + 1}`] = series[i % series.length]!;
  return vars;
}

/** Pele's message repeats the position and the snippet; keep only what went wrong. */
function peleDetail(message: string): string {
  const lines = message.split("\n");
  if (/\bon line \d+/i.test(lines[0] ?? "") && lines.length >= 3) {
    const rest = lines.slice(3).join(" ").trim();
    const head = lines[0]!.replace(/\s*on line \d+[.:]?\s*/i, "").replace(/[.:]\s*$/, "").trim();
    return rest ? `${head.toLowerCase()}: ${rest}` : head.toLowerCase() || message;
  }
  return message.trim();
}

function asMermaidCode(value: unknown): MermaidErrorCode {
  switch (value) {
    case "syntax":
    case "semantic":
    case "limit":
    case "unsupported-diagram":
      return value;
    default:
      return "syntax";
  }
}

/** Converts a `PeleError` into a `MermaidError` with diagram-kit's snippet; other errors pass through. */
export function fromPeleError(error: unknown, text: string): unknown {
  if (!(error instanceof Error) || (error as PeleErrorLike).name !== "PeleError") return error;
  const pele = error as PeleErrorLike;
  const line = typeof pele.line === "number" && pele.line > 0 ? pele.line : 0;
  const column = typeof pele.column === "number" && pele.column > 0 ? pele.column : 0;
  const sourceLine = line ? text.split(/\r?\n/)[line - 1] : undefined;
  return new MermaidError(asMermaidCode(pele.code), peleDetail(pele.message), {
    line,
    column,
    ...(sourceLine !== undefined ? { sourceLine } : {}),
  });
}

function titleOf(svg: string): string | undefined {
  const title = /<title>([^<]*)<\/title>/.exec(svg)?.[1]?.trim();
  return title || undefined;
}

export interface PeleEngineOptions {
  /** Loads Pele. Tests pass a stand-in; the default imports the installed package. */
  load?: () => Promise<LoadedPele>;
}

export function createPeleEngine(engineOptions: PeleEngineOptions = {}): DiagramEngine {
  const load = engineOptions.load ?? loadInstalledPele;
  let loaded: Promise<LoadedPele> | undefined;
  const pele = async (): Promise<PeleModule> => {
    loaded ??= load();
    let result: LoadedPele;
    try {
      result = await loaded;
    } catch (error) {
      loaded = undefined;
      throw error;
    }
    if (result.version !== PELE_VERSION)
      throw new EngineUnavailableError(
        "pele",
        `diagram-kit is pinned to pele ${PELE_VERSION} but ${result.version} is installed; ${INSTALL_HINT}`,
      );
    return result.module;
  };

  return defineSvgEngine({
    id: "pele",
    name: "Pele",
    summary: `Pele ${PELE_VERSION}, an MIT-licensed Mermaid renderer that runs locally. Draws ${PELE_MERMAID_TYPES.length} Mermaid diagram kinds, including flowchart, sequence, C4, state, class, and ER.`,
    inputs: ["mermaid"],
    mermaidTypes: PELE_MERMAID_TYPES,

    async status(): Promise<EngineStatus> {
      try {
        await pele();
        return { available: true, version: PELE_VERSION };
      } catch (error) {
        return {
          available: false,
          reason:
            error instanceof EngineUnavailableError
              ? error.message.replace(/^the pele engine is not available: /, "")
              : String(error),
        };
      }
    },

    async draw(source: EngineSource, context: SvgDrawContext): Promise<SvgDrawing> {
      if (source.kind !== "mermaid")
        throw new EngineInputError("pele", "the pele engine draws Mermaid text only");
      assertMermaidLimits(source.text);
      const module = await pele();
      let rendered: ReturnType<PeleModule["render"]>;
      try {
        rendered = module.render(source.text, {
          measurer: interMeasurer,
          fontFamily: context.fontFamily,
          fontFamilyMono: context.fontFamily,
          idPrefix: "pele-",
          outputLimit: context.maxSvgBytes,
          linkSchemes: ["https", "http", "mailto"],
          images: false,
        });
      } catch (error) {
        throw fromPeleError(error, source.text);
      }
      const title = source.title ?? titleOf(rendered.svg);
      return {
        svg: rendered.svg,
        variables: peleVariables(context.brand),
        mermaidType: rendered.type,
        ...(title ? { title } : {}),
        notes: source.syntax
          ? ["--syntax only applies to the native engine; pele reads the diagram kind from the header"]
          : [],
      };
    },
  });
}

export const peleEngine = createPeleEngine();
