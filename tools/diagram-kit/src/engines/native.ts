import { renderDiagram } from "../renderDiagram.js";
import { importMermaid } from "../mermaid.js";
import type { Diagram } from "../schema.js";
import { MermaidError } from "../mermaidError.js";
import { detectMermaidType } from "../mermaidTypes.js";
import {
  type DiagramEngine,
  type EngineRenderOptions,
  type EngineRenderResult,
  type EngineSource,
  ENGINE_FEATURES,
  EngineInputError,
} from "./types.js";

/** Mermaid kinds the native importer translates into diagram-kit's model. */
export const NATIVE_MERMAID_TYPES: readonly string[] = ["flowchart", "sequence"];

/** Mermaid imported into diagram-kit's model, for the engines that draw from it. */
export interface ImportedMermaid {
  diagram: Diagram;
  mermaidType: string;
  notes: string[];
}

/** Imports a Mermaid flowchart or sequence diagram, refusing other kinds with a pointer to an engine that draws them. */
export function importModelMermaid(
  source: Extract<EngineSource, { kind: "mermaid" }>,
  engine: string,
): ImportedMermaid {
  const detected = detectMermaidType(source.text);
  if (detected && !NATIVE_MERMAID_TYPES.includes(detected.type))
    throw new MermaidError(
      "unsupported-diagram",
      `the ${engine} engine draws Mermaid flowchart and sequence diagrams, not ${detected.type}; try --engine pele`,
      { line: detected.line, sourceLine: source.text.split(/\r?\n/)[detected.line - 1] ?? "" },
    );
  const diagram = importMermaid(source.text, {
    ...(source.title !== undefined ? { title: source.title } : {}),
    ...(source.syntax ? { syntax: source.syntax } : {}),
  });
  const sourceNotes = diagram.source?.notes;
  return {
    diagram,
    mermaidType: diagram.source?.syntax === "sequence" ? "sequence" : "flowchart",
    notes: Array.isArray(sourceNotes) ? sourceNotes.map(String) : [],
  };
}

function rootSize(svg: string): { width: number; height: number } {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const read = (name: string): number => Number(new RegExp(`\\s${name}="([\\d.]+)`).exec(root)?.[1] ?? 0);
  return { width: read("width"), height: read("height") };
}

export const nativeEngine: DiagramEngine = {
  id: "native",
  name: "diagram-kit",
  summary:
    "diagram-kit's own layout and renderer. Draws diagram JSON, and Mermaid flowcharts and sequence diagrams by importing them into the JSON model.",
  inputs: ["diagram", "mermaid"],
  formats: ["png", "svg", "pdf"],
  features: ENGINE_FEATURES,
  mermaidTypes: NATIVE_MERMAID_TYPES,
  languages: [],

  async status() {
    return { available: true };
  },

  async render(source: EngineSource, options: EngineRenderOptions = {}): Promise<EngineRenderResult> {
    let input: unknown;
    let notes: string[] = [];
    let mermaidType: string | undefined;
    switch (source.kind) {
      case "diagram":
        input = source.value;
        break;
      case "mermaid": {
        const imported = importModelMermaid(source, "native");
        ({ mermaidType, notes } = imported);
        input = imported.diagram;
        break;
      }
      case "text":
        throw new EngineInputError(
          "native",
          `the native engine does not draw ${source.language}; see \`diagram-kit engines\` for one that does`,
        );
      default: {
        const exhaustive: never = source;
        throw new Error(`unknown source ${JSON.stringify(exhaustive)}`);
      }
    }
    const { format, ...rest } = options;
    if (format === "drawio")
      throw new EngineInputError("native", "the native engine does not write .drawio; use --engine drawio");
    const result = await renderDiagram(input, { ...rest, ...(format ? { format } : {}) });
    return {
      engine: "native",
      svg: result.svg,
      ...(result.png ? { png: result.png } : {}),
      ...(result.pdf ? { pdf: result.pdf } : {}),
      ...rootSize(result.svg),
      issues: result.issues,
      ...(result.brand ? { brand: result.brand } : {}),
      ...(mermaidType ? { mermaidType } : {}),
      notes,
      model: result,
    };
  },
};
