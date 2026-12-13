/**
 * Importers turn another tool's file into diagram-kit's JSON model, which every
 * model feature (audit check, diff, .drawio export) works on. Some also write
 * text for an engine that reads another diagram language.
 */
export interface DiagramImporter {
  /** Name passed to `diagram-kit importers <id>`. */
  readonly id: string;
  readonly name: string;
  /** One line for `diagram-kit importers`. */
  readonly summary: string;
  /** Lower-case extensions with the dot. Empty when the input is chosen by flag rather than extension. */
  readonly extensions: readonly string[];
  /** The CLI command that runs it. */
  readonly command: string;
  /** Whether `render`, `check`, `diff`, and `export-drawio` read the file directly, without an import step. */
  readonly direct: boolean;
  /** Engine languages the importer can also write, by `EngineLanguage.id`. */
  readonly emits: readonly string[];
}

export const IMPORTERS: readonly DiagramImporter[] = [
  {
    id: "structurizr",
    name: "Structurizr DSL (C4)",
    summary:
      "C4 workspaces: people, software systems, containers, components, groups, tags, properties, and the landscape, context, container, and component views. No Java.",
    extensions: [".dsl"],
    command: "import-structurizr",
    direct: true,
    emits: ["dot", "d2", "plantuml"],
  },
  {
    id: "mermaid",
    name: "Mermaid",
    summary: "Flowcharts and sequence diagrams into the model; other Mermaid kinds draw with --engine pele.",
    extensions: [".mmd", ".mermaid"],
    command: "import-mermaid",
    direct: false,
    emits: [],
  },
  {
    id: "drawio",
    name: "draw.io / diagrams.net",
    summary: "Shapes, containers, connectors, and pages from a .drawio file.",
    extensions: [".drawio", ".dio"],
    command: "import-drawio",
    direct: false,
    emits: [],
  },
  {
    id: "eraser",
    name: "Eraser",
    summary: "Eraser JSON exports, and Eraser diagram-as-code with --syntax.",
    extensions: [],
    command: "import-eraser",
    direct: false,
    emits: [],
  },
  {
    id: "infra",
    name: "Infrastructure inventory",
    summary: "Terraform state, AWS Config, or Cartography exports into a boundary or network diagram.",
    extensions: [],
    command: "import-infra",
    direct: false,
    emits: [],
  },
  {
    id: "incident",
    name: "Incident timeline",
    summary: "A timeline YAML/JSON, a Slack channel export, or a PagerDuty log into a timeline diagram.",
    extensions: [],
    command: "import-incident",
    direct: false,
    emits: [],
  },
  {
    id: "privacy-map",
    name: "Data inventory",
    summary: "A Vanta-shaped data inventory into a privacy map or subprocessor view.",
    extensions: [],
    command: "import-privacy-map",
    direct: false,
    emits: [],
  },
  {
    id: "attack-tree",
    name: "Attack tree",
    summary: "An attack tree as text or JSON into a tree diagram.",
    extensions: [],
    command: "import-attack-tree",
    direct: false,
    emits: [],
  },
];

export function getImporter(id: string): DiagramImporter {
  const importer = IMPORTERS.find((candidate) => candidate.id === id);
  if (!importer)
    throw new Error(`unknown importer "${id}"; available: ${IMPORTERS.map((candidate) => candidate.id).join(", ")}`);
  return importer;
}
