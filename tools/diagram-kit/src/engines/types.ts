import type { Brand } from "../brand.js";
import type { Issue, PrintPage } from "../check.js";
import type { MermaidSyntax } from "../mermaid.js";
import type { RenderResult } from "../index.js";

/** `drawio` is uncompressed draw.io XML, which draw.io opens for hand editing. */
export type EngineFormat = "svg" | "png" | "pdf" | "drawio";

/** How a format is named in messages and in `diagram-kit engines`. */
export function formatLabel(format: EngineFormat): string {
  switch (format) {
    case "svg":
    case "png":
    case "pdf":
      return format.toUpperCase();
    case "drawio":
      return ".drawio";
    default: {
      const exhaustive: never = format;
      return String(exhaustive);
    }
  }
}

/**
 * `diagram` is diagram-kit's JSON model. `mermaid` is Mermaid text. `text` is
 * another diagram language (DOT, D2, PlantUML), named by the engine's `languages`.
 */
export type EngineInputKind = "diagram" | "mermaid" | "text";

/** A diagram language an engine reads, and the file extensions that select it. */
export interface EngineLanguage {
  /** Name in `EngineSource.language`, for example `dot`. */
  id: string;
  /** Name in messages, for example `Graphviz DOT`. */
  name: string;
  /** Lower-case extensions with the dot, for example `.dot` and `.gv`. */
  extensions: readonly string[];
}

/** What an engine can do beyond drawing a picture. Each needs diagram-kit's JSON model. */
export type EngineFeature =
  | "layout-check"
  | "brand-check"
  | "audit"
  | "reroute"
  | "diff"
  | "drawio-export";

export const ENGINE_FEATURES: readonly EngineFeature[] = [
  "layout-check",
  "brand-check",
  "audit",
  "reroute",
  "diff",
  "drawio-export",
];

/** How a feature is named in messages and in `diagram-kit engines`. */
export function featureLabel(feature: EngineFeature): string {
  switch (feature) {
    case "layout-check":
      return "layout checks (overlaps, contrast, text size, check --page)";
    case "brand-check":
      return "brand checks (off-palette colors, wordmark spelling)";
    case "audit":
      return "GRC metadata and audit checks (check --for-audit, --audit-sidecar)";
    case "reroute":
      return "connector rerouting (--reroute)";
    case "diff":
      return "diff";
    case "drawio-export":
      return ".drawio export";
    default: {
      const exhaustive: never = feature;
      return String(exhaustive);
    }
  }
}

export type EngineSource =
  | { kind: "diagram"; value: unknown }
  | { kind: "mermaid"; text: string; syntax?: MermaidSyntax; title?: string }
  | { kind: "text"; language: string; text: string };

export interface EngineRenderOptions {
  format?: EngineFormat;
  /** PNG pixel density. */
  scale?: number;
  /** Paint the theme background. Default true. */
  background?: boolean;
  /** Brand profile id. `none` is the house look. */
  brand?: string;
  /** Directory that relative `file:` icons resolve against. */
  baseDir?: string;
  /** Needs the `reroute` feature. */
  reroute?: boolean;
  /** Needs the `audit` feature. */
  forAudit?: boolean;
  today?: Date;
  /** Needs the `layout-check` feature. */
  page?: PrintPage;
  /** Largest SVG to return, in bytes. Default `MAX_SVG_BYTES`. */
  maxSvgBytes?: number;
  /** Layout algorithm, one of the engine's `layouts`. Default the engine's first. */
  layout?: string;
}

export interface EngineRenderResult {
  /** Id of the engine that drew it. */
  engine: string;
  svg: string;
  png?: Buffer;
  pdf?: Buffer;
  /** draw.io XML, when the format was `drawio`. */
  drawio?: string;
  width: number;
  height: number;
  /** Problems the engine's checks found. Empty for an engine without `layout-check`. */
  issues: Issue[];
  brand?: Brand;
  /** Mermaid diagram kind, when the source was Mermaid. */
  mermaidType?: string;
  /** What the engine could not carry over from the source. */
  notes: string[];
  /** The laid-out model, layout, and audit pack, from an engine that builds diagram-kit's model. */
  model?: RenderResult;
}

export type EngineStatus =
  | { available: true; version?: string }
  | { available: false; reason: string };

export interface DiagramEngine {
  /** Name passed to `--engine`. */
  readonly id: string;
  readonly name: string;
  /** One line for `diagram-kit engines`. */
  readonly summary: string;
  readonly inputs: readonly EngineInputKind[];
  /** Output formats, the default first. */
  readonly formats: readonly EngineFormat[];
  readonly features: readonly EngineFeature[];
  /** Mermaid diagram kinds the engine draws, by `detectMermaidType` name. */
  readonly mermaidTypes: readonly string[];
  /** Other diagram languages the engine reads, for the `text` input. */
  readonly languages: readonly EngineLanguage[];
  /** Layout algorithms `--layout` picks from, the default first. Empty when the engine takes no `--layout`. */
  readonly layouts?: readonly string[];
  /** Whether the engine can run here, for example whether its optional package is installed. */
  status(): Promise<EngineStatus>;
  render(source: EngineSource, options?: EngineRenderOptions): Promise<EngineRenderResult>;
}

export class UnknownEngineError extends Error {
  readonly engine: string;

  constructor(engine: string, available: readonly string[]) {
    super(`unknown engine "${engine}"; available: ${available.join(", ")} (see \`diagram-kit engines\`)`);
    this.name = "UnknownEngineError";
    this.engine = engine;
  }
}

/** The engine's package is missing or is not the pinned version. */
export class EngineUnavailableError extends Error {
  readonly engine: string;

  constructor(engine: string, reason: string) {
    super(`the ${engine} engine is not available: ${reason}`);
    this.name = "EngineUnavailableError";
    this.engine = engine;
  }
}

/** The engine does not take this input, or this kind of Mermaid diagram. */
export class EngineInputError extends Error {
  readonly engine: string;

  constructor(engine: string, message: string) {
    super(message);
    this.name = "EngineInputError";
    this.engine = engine;
  }
}

/** A requested feature needs an engine that builds diagram-kit's JSON model. */
export class EngineFeatureError extends Error {
  readonly engine: string;
  readonly feature: EngineFeature;

  constructor(engine: string, feature: EngineFeature, engines: readonly string[]) {
    const use = engines.length
      ? `use --engine ${engines.join(" or ")}, which ${engines.length === 1 ? "has" : "have"} it`
      : "no registered engine has it";
    super(`the ${engine} engine does not support ${featureLabel(feature)}; ${use}`);
    this.name = "EngineFeatureError";
    this.engine = engine;
    this.feature = feature;
  }
}
