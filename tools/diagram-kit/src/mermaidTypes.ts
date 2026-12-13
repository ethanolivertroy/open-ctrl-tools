/**
 * Names the kind of Mermaid diagram a file holds from its header, without
 * parsing the body, so the CLI can pick or refuse an engine before drawing.
 * The headers and names match Pele's `detectType`, which the Pele engine uses
 * instead when it is installed; `mermaidTypes.test.ts` checks that they agree.
 */

const HEADERS: readonly [RegExp, string][] = [
  [/^(?:flowchart|graph)(?:-elk)?\b/, "flowchart"],
  [/^sequenceDiagram\b/, "sequence"],
  [/^classDiagram(?:-v2)?\b/, "class"],
  [/^stateDiagram(?:-v2)?\b/, "state"],
  [/^erDiagram\b/, "er"],
  [/^C4(?:Context|Container|Component|Dynamic|Deployment)\b/, "c4"],
  [/^gantt\b/, "gantt"],
  [/^pie\b/, "pie"],
  [/^gitGraph\b/, "gitGraph"],
  [/^mindmap\b/, "mindmap"],
  [/^timeline\b/, "timeline"],
  [/^journey\b/, "journey"],
  [/^quadrantChart\b/, "quadrantChart"],
  [/^requirementDiagram\b/, "requirement"],
  [/^sankey(?:-beta)?\b/, "sankey"],
  [/^xychart(?:-beta)?\b/, "xychart"],
  [/^block(?:-beta)?\b/, "block"],
  [/^packet(?:-beta)?\b/, "packet"],
  [/^kanban\b/, "kanban"],
  [/^architecture(?:-beta)?\b/, "architecture"],
  [/^radar-beta\b/, "radar"],
  [/^treemap(?:-beta)?\b/, "treemap"],
  [/^venn-beta\b/, "venn"],
  [/^wardley-beta\b/, "wardley"],
  [/^ishikawa(?:-beta)?\b/, "ishikawa"],
  [/^eventmodeling\b/, "eventmodeling"],
  [/^agentflow-beta\b/, "agentflow"],
  [/^usecase-beta\b/, "usecase"],
  [/^railroad(?:-(?:abnf|ebnf|peg))?-beta\b/, "railroad"],
  [/^treeView-beta\b/, "treeView"],
  [/^cynefin-beta\b/, "cynefin"],
  [/^swimlane-beta\b/, "swimlane"],
];

export interface MermaidTypeMatch {
  /** Diagram kind, for example `flowchart`, `sequence`, `c4`, or `state`. */
  type: string;
  /** 1-based line of the header. */
  line: number;
}

/**
 * The diagram kind from the first statement after any front matter, comments,
 * and `%%{init}%%` directives, or undefined when the header is not one of the
 * known kinds.
 */
export function detectMermaidType(text: string): MermaidTypeMatch | undefined {
  let frontmatter = false;
  const lines = text.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("%%")) continue;
    if (line === "---") {
      frontmatter = !frontmatter;
      continue;
    }
    if (frontmatter) continue;
    for (const [pattern, type] of HEADERS) if (pattern.test(line)) return { type, line: index + 1 };
    return undefined;
  }
  return undefined;
}

/** True for paths whose extension says the file is Mermaid. */
export function isMermaidPath(path: string): boolean {
  return /\.(mmd|mermaid)$/i.test(path);
}
