import { describe, expect, it } from "vitest";

import { PELE_MERMAID_TYPES, type PeleModule } from "./engines/pele.js";
import { detectMermaidType } from "./mermaidTypes.js";

const HEADERS = [
  "flowchart LR",
  "flowchart-elk TD",
  "graph TD",
  "graph-elk LR",
  "sequenceDiagram",
  "classDiagram",
  "classDiagram-v2",
  "stateDiagram",
  "stateDiagram-v2",
  "erDiagram",
  "C4Context",
  "C4Container",
  "C4Component",
  "C4Dynamic",
  "C4Deployment",
  "gantt",
  "pie",
  "gitGraph",
  "mindmap",
  "timeline",
  "journey",
  "quadrantChart",
  "requirementDiagram",
  "sankey",
  "sankey-beta",
  "xychart",
  "xychart-beta",
  "block",
  "block-beta",
  "packet",
  "packet-beta",
  "kanban",
  "architecture",
  "architecture-beta",
  "radar-beta",
  "treemap",
  "treemap-beta",
  "venn-beta",
  "wardley-beta",
  "ishikawa",
  "ishikawa-beta",
  "eventmodeling",
  "eventmodeling-beta",
  "agentflow-beta",
  "usecase-beta",
  "railroad-beta",
  "railroad-abnf-beta",
  "railroad-ebnf-beta",
  "railroad-peg-beta",
  "treeView-beta",
  "cynefin-beta",
  "swimlane-beta",
  "radar",
  "venn",
  "wardley",
  "agentflow",
  "usecase",
  "railroad",
  "treeView",
  "cynefin",
  "swimlane",
  "zenuml",
  "c4Context",
];

async function loadPele(): Promise<PeleModule> {
  const specifier = "pele";
  return (await import(specifier)) as PeleModule;
}

describe("detectMermaidType", () => {
  it("names every header the way the pinned Pele does", async () => {
    const pele = await loadPele();
    for (const header of HEADERS) {
      const text = `${header}\n  x`;
      expect({ header, type: detectMermaidType(text)?.type ?? null }).toEqual({ header, type: pele.detectType(text) });
    }
  });

  it("detects every kind the Pele engine lists", () => {
    const detected = new Set(HEADERS.map((header) => detectMermaidType(header)?.type));
    expect(PELE_MERMAID_TYPES.filter((type) => !detected.has(type))).toEqual([]);
  });

  it("skips front matter, comments, and directives, and reports the header line", () => {
    const text = "---\ntitle: Flow\n---\n%% note\n%%{init: {}}%%\n\nswimlane-beta\n  x";
    expect(detectMermaidType(text)).toEqual({ type: "swimlane", line: 7 });
  });
});
