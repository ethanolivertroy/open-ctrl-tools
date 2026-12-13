import { applyBrand, loadBrand } from "../brand.js";
import { DRAWIO_EXTENSIONS, importDrawio } from "../drawio.js";
import { exportDrawio, placeForDrawio } from "../drawioExport.js";
import { renderDiagram } from "../renderDiagram.js";
import { type Diagram, parseDiagram } from "../schema.js";
import { NATIVE_MERMAID_TYPES, importModelMermaid } from "./native.js";
import {
  type DiagramEngine,
  type EngineLanguage,
  type EngineRenderOptions,
  type EngineRenderResult,
  type EngineSource,
  EngineInputError,
} from "./types.js";

export const DRAWIO_LANGUAGE: EngineLanguage = { id: "drawio", name: "draw.io", extensions: [...DRAWIO_EXTENSIONS] };

function rootSize(svg: string): { width: number; height: number } {
  const root = /<svg\b[^>]*>/.exec(svg)?.[0] ?? "";
  const read = (name: string): number => Number(new RegExp(`\\s${name}="([\\d.]+)`).exec(root)?.[1] ?? 0);
  return { width: read("width"), height: read("height") };
}

/**
 * draw.io files in and out, through diagram-kit's model: `.drawio` output is
 * the `export-drawio` writer, and a `.drawio` input is read with
 * `import-drawio`. Pictures (SVG, PNG, PDF) are drawn by diagram-kit's own
 * renderer, since draw.io itself does not run here.
 */
export const drawioEngine: DiagramEngine = {
  id: "drawio",
  name: "draw.io",
  summary:
    "Writes an editable .drawio file from diagram JSON or a Mermaid flowchart or sequence, laid out by diagram-kit, and reads .drawio files. Use it when someone will edit the diagram by hand in draw.io.",
  inputs: ["diagram", "mermaid", "text"],
  formats: ["drawio", "svg", "png", "pdf"],
  features: ["layout-check", "brand-check", "reroute", "drawio-export"],
  mermaidTypes: NATIVE_MERMAID_TYPES,
  languages: [DRAWIO_LANGUAGE],

  async status() {
    return { available: true };
  },

  async render(source: EngineSource, options: EngineRenderOptions = {}): Promise<EngineRenderResult> {
    const format = options.format ?? "drawio";
    let diagram: Diagram;
    let notes: string[] = [];
    let mermaidType: string | undefined;
    switch (source.kind) {
      case "diagram":
        diagram = parseDiagram(source.value);
        break;
      case "mermaid": {
        const imported = importModelMermaid(source, "drawio");
        ({ diagram, mermaidType, notes } = imported);
        break;
      }
      case "text": {
        if (source.language !== DRAWIO_LANGUAGE.id)
          throw new EngineInputError("drawio", `the drawio engine does not read ${source.language}`);
        diagram = importDrawio(source.text);
        const importNotes = diagram.source?.notes;
        notes = Array.isArray(importNotes) ? importNotes.map(String) : [];
        if (format === "drawio")
          notes.push("the .drawio was rewritten from diagram-kit's import of it; draw.io styling the importer does not read is dropped");
        break;
      }
      default: {
        const exhaustive: never = source;
        throw new Error(`unknown source ${JSON.stringify(exhaustive)}`);
      }
    }
    const model = await renderDiagram(diagram, { ...options, format: format === "drawio" ? "svg" : format });
    const brandId = options.brand ?? diagram.brand;
    const drawio =
      format === "drawio"
        ? exportDrawio(
            placeForDrawio(brandId && brandId !== "none" ? applyBrand(diagram, loadBrand(brandId)) : diagram, model.layout),
            { title: diagram.title },
          )
        : undefined;
    return {
      engine: "drawio",
      svg: model.svg,
      ...(model.png ? { png: model.png } : {}),
      ...(model.pdf ? { pdf: model.pdf } : {}),
      ...(drawio !== undefined ? { drawio } : {}),
      ...rootSize(model.svg),
      issues: model.issues,
      ...(model.brand ? { brand: model.brand } : {}),
      ...(mermaidType ? { mermaidType } : {}),
      notes,
      model,
    };
  },
};
