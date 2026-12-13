import { d2Engine } from "./d2.js";
import { dbmlEngine } from "./dbml.js";
import { drawioEngine } from "./drawio.js";
import { graphvizEngine } from "./graphviz.js";
import { nativeEngine } from "./native.js";
import { peleEngine } from "./pele.js";
import { plantumlEngine } from "./plantuml.js";
import { vegaEngine } from "./vega.js";
import {
  type DiagramEngine,
  type EngineFeature,
  type EngineFormat,
  type EngineInputKind,
  type EngineLanguage,
  type EngineRenderOptions,
  type EngineRenderResult,
  type EngineSource,
  EngineFeatureError,
  EngineInputError,
  UnknownEngineError,
  formatLabel,
} from "./types.js";

const engines = new Map<string, DiagramEngine>();

/** Adds an engine under its id. An id already taken is an error unless `replace` is set. */
export function registerEngine(engine: DiagramEngine, options: { replace?: boolean } = {}): void {
  if (!/^[a-z][a-z0-9-]*$/.test(engine.id))
    throw new Error(`engine id "${engine.id}" must be lower-case letters, digits, and hyphens`);
  if (engines.has(engine.id) && !options.replace) throw new Error(`an engine named "${engine.id}" is already registered`);
  engines.set(engine.id, engine);
}

/** Removes an engine, for tests that register a stand-in. */
export function unregisterEngine(id: string): boolean {
  return engines.delete(id);
}

export function listEngines(): DiagramEngine[] {
  return [...engines.values()];
}

export function getEngine(id: string): DiagramEngine {
  const engine = engines.get(id);
  if (!engine) throw new UnknownEngineError(id, [...engines.keys()]);
  return engine;
}

/**
 * Engines that take this input and, for Mermaid, this diagram kind or, for
 * `text`, this language.
 */
export function enginesFor(input: EngineInputKind, variant?: string): DiagramEngine[] {
  return listEngines().filter((engine) => {
    if (!engine.inputs.includes(input) || variant === undefined) return engine.inputs.includes(input);
    if (input === "mermaid") return engine.mermaidTypes.includes(variant);
    if (input === "text") return engine.languages.some((language) => language.id === variant);
    return true;
  });
}

/** The registered language a file's extension selects, longest extension first, so `.vl.json` beats `.json`. */
export function languageFor(path: string): EngineLanguage | undefined {
  const lower = path.toLowerCase();
  let best: EngineLanguage | undefined;
  let bestLength = 0;
  for (const engine of engines.values())
    for (const language of engine.languages)
      for (const extension of language.extensions)
        if (lower.endsWith(extension) && extension.length > bestLength) {
          best = language;
          bestLength = extension.length;
        }
  return best;
}

function describeSource(source: EngineSource): string {
  switch (source.kind) {
    case "diagram":
      return "diagram JSON";
    case "mermaid":
      return "Mermaid";
    case "text":
      return (
        listEngines()
          .flatMap((engine) => engine.languages)
          .find((language) => language.id === source.language)?.name ?? source.language
      );
    default: {
      const exhaustive: never = source;
      return String(exhaustive);
    }
  }
}

/** Engines that have a feature, for naming them in a refusal. */
export function enginesWith(feature: EngineFeature): DiagramEngine[] {
  return listEngines().filter((engine) => engine.features.includes(feature));
}

/** Engines that write a format, for naming them in a refusal. */
export function enginesWriting(format: EngineFormat): DiagramEngine[] {
  return listEngines().filter((engine) => engine.formats.includes(format));
}

/** Throws `EngineFeatureError` when the engine lacks the feature. */
export function requireFeature(engine: DiagramEngine, feature: EngineFeature): void {
  if (engine.features.includes(feature)) return;
  throw new EngineFeatureError(
    engine.id,
    feature,
    enginesWith(feature).map((other) => other.id),
  );
}

/**
 * Draws `source` with the named engine. Options that need a feature the engine
 * lacks (`forAudit`, `reroute`, `page`) are refused rather than ignored.
 */
export async function renderWithEngine(
  id: string,
  source: EngineSource,
  options: EngineRenderOptions = {},
): Promise<EngineRenderResult> {
  const engine = getEngine(id);
  const language = source.kind === "text" ? source.language : undefined;
  const accepted =
    engine.inputs.includes(source.kind) &&
    (language === undefined || engine.languages.some((known) => known.id === language));
  if (!accepted) {
    const others = enginesFor(source.kind, language).map((other) => other.id);
    throw new EngineInputError(
      engine.id,
      `the ${engine.id} engine does not draw ${describeSource(source)}${others.length ? `; use --engine ${others.join(" or ")}` : ""}`,
    );
  }
  if (options.format && !engine.formats.includes(options.format)) {
    const others = enginesWriting(options.format).map((other) => other.id);
    throw new EngineInputError(
      engine.id,
      `the ${engine.id} engine does not write ${formatLabel(options.format)}${others.length ? `; use --engine ${others.join(" or ")}` : ""}`,
    );
  }
  if (options.layout !== undefined) {
    const layouts = engine.layouts ?? [];
    if (!layouts.includes(options.layout)) {
      const others = listEngines()
        .filter((other) => other.layouts?.includes(options.layout!))
        .map((other) => other.id);
      throw new EngineInputError(
        engine.id,
        layouts.length
          ? `the ${engine.id} engine has no "${options.layout}" layout; use one of ${layouts.join(", ")}`
          : `the ${engine.id} engine takes no --layout${others.length ? `; --engine ${others.join(" or ")} has "${options.layout}"` : ""}`,
      );
    }
  }
  if (options.forAudit) requireFeature(engine, "audit");
  if (options.reroute) requireFeature(engine, "reroute");
  if (options.page) requireFeature(engine, "layout-check");
  return engine.render(source, options);
}

registerEngine(nativeEngine);
registerEngine(peleEngine);
registerEngine(drawioEngine);
registerEngine(graphvizEngine);
registerEngine(d2Engine);
registerEngine(dbmlEngine);
registerEngine(plantumlEngine);
registerEngine(vegaEngine);
