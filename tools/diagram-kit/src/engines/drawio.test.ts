import { describe, expect, it } from "vitest";

import { exportDrawio, placeForDrawio } from "../drawioExport.js";
import { layoutDiagram } from "../layout.js";
import { MermaidError } from "../mermaidError.js";
import { autoDiagram } from "../testFixtures.js";
import { renderWithEngine } from "./registry.js";
import { EngineFeatureError, EngineInputError } from "./types.js";

const FLOW = "flowchart LR\n  A[Start] --> B{Approved}\n  B -->|yes| C[Ship]";

async function drawioFile(): Promise<string> {
  const diagram = autoDiagram();
  return exportDrawio(placeForDrawio(diagram, await layoutDiagram(diagram)), { title: diagram.title });
}

describe("the drawio engine", () => {
  it("writes an editable .drawio from diagram JSON by default, matching export-drawio", async () => {
    const result = await renderWithEngine("drawio", { kind: "diagram", value: autoDiagram() });
    expect(result).toMatchObject({ engine: "drawio", notes: [] });
    expect(result.drawio).toBe(await drawioFile());
    expect(result.svg).toContain("<svg");
    expect(result.model?.layout.nodes.length).toBeGreaterThan(0);
  });

  it("writes a Mermaid flowchart as .drawio with its labels", async () => {
    const result = await renderWithEngine("drawio", { kind: "mermaid", text: FLOW });
    expect(result.mermaidType).toBe("flowchart");
    expect(result.drawio).toContain("<mxGraphModel");
    for (const label of ["Start", "Approved", "Ship", "yes"]) expect(result.drawio).toContain(`value="${label}"`);
  });

  it("draws a .drawio file as SVG, PNG, or PDF", async () => {
    const text = await drawioFile();
    const svg = await renderWithEngine("drawio", { kind: "text", language: "drawio", text }, { format: "svg" });
    expect(svg.drawio).toBeUndefined();
    expect(svg.svg).toContain("Bucket");
    const pdf = await renderWithEngine("drawio", { kind: "text", language: "drawio", text }, { format: "pdf" });
    expect(pdf.pdf!.subarray(0, 5).toString("latin1")).toBe("%PDF-");
  });

  it("notes that rewriting a .drawio drops styling the importer does not read", async () => {
    const result = await renderWithEngine("drawio", { kind: "text", language: "drawio", text: await drawioFile() });
    expect(result.drawio).toContain("Bucket");
    expect(result.notes).toContain(
      "the .drawio was rewritten from diagram-kit's import of it; draw.io styling the importer does not read is dropped",
    );
  });

  it("applies --brand to the .drawio", async () => {
    const plain = await renderWithEngine("drawio", { kind: "diagram", value: autoDiagram() });
    const branded = await renderWithEngine("drawio", { kind: "diagram", value: autoDiagram() }, { brand: "northwind" });
    expect(branded.brand).toBeDefined();
    expect(branded.drawio).not.toBe(plain.drawio);
  });

  it("names pele for Mermaid kinds the model does not import", async () => {
    const refusal = renderWithEngine("drawio", { kind: "mermaid", text: 'pie title Spend\n  "Cloud": 3' });
    await expect(refusal).rejects.toThrow(MermaidError);
    await expect(refusal).rejects.toThrow(/the drawio engine draws Mermaid flowchart and sequence diagrams, not pie; try --engine pele/);
  });

  it("refuses GRC audit checks, which the .drawio does not carry, naming native", async () => {
    const refusal = renderWithEngine("drawio", { kind: "diagram", value: autoDiagram() }, { forAudit: true });
    await expect(refusal).rejects.toThrow(EngineFeatureError);
    await expect(refusal).rejects.toThrow(/use --engine native/);
  });

  it("is the engine other engines point to for .drawio output", async () => {
    await expect(renderWithEngine("native", { kind: "mermaid", text: FLOW }, { format: "drawio" })).rejects.toThrow(
      "the native engine does not write .drawio; use --engine drawio",
    );
    await expect(renderWithEngine("pele", { kind: "mermaid", text: FLOW }, { format: "drawio" })).rejects.toThrow(
      "the pele engine does not write .drawio; use --engine drawio",
    );
    await expect(renderWithEngine("native", { kind: "text", language: "drawio", text: "" })).rejects.toThrow(
      "the native engine does not draw draw.io; use --engine drawio",
    );
  });

  it("refuses other text languages", async () => {
    await expect(renderWithEngine("drawio", { kind: "text", language: "dot", text: "" })).rejects.toThrow(EngineInputError);
  });
});
