import { resolveColor } from "./colors.js";
import { importAttackTree } from "./attackTree.js";
import { type EraserDslKind, importEraserDsl } from "./eraserDsl.js";
import { importEraserBpmn } from "./eraserBpmn.js";
import { importEraserErd } from "./eraserErd.js";
import { importEraserSequence } from "./eraserSequence.js";
import type { Diagram, DiagramElement } from "./schema.js";
import { parseDiagram } from "./schema.js";

/**
 * Eraser lays text out with a narrower face than Inter, and its diagrams are
 * spaced for that. Scaling fonts by this factor keeps imported text inside the
 * boxes it was hand-placed in.
 */
export const ERASER_FONT_SCALE = 0.86;

/** Eraser draws connectors heavier than their nominal `lineWidth`. */
export const ERASER_STROKE_SCALE = 1.5;

const ERASER_TEXT_COLOR = "#232F3E";

/** Eraser diagram-as-code flavors diagram-kit can convert. */
export type EraserSyntax = EraserDslKind | "sequence" | "erd" | "bpmn" | "attack-tree";

const DSL_KINDS: Record<string, EraserSyntax> = {
  "cloud-architecture-diagram": "cloud-architecture",
  "flowchart-diagram": "flowchart",
  "sequence-diagram": "sequence",
  "entity-relationship-diagram": "erd",
  "bpmn-diagram": "bpmn",
};

/** Converts Eraser diagram-as-code text of the given flavor. */
export function importEraserCode(
  code: string,
  syntax: EraserSyntax,
  options: { title?: string } = {},
): Diagram {
  const convert = (): Diagram => {
    switch (syntax) {
      case "sequence":
        return importEraserSequence(code, options);
      case "erd":
        return importEraserErd(code, options);
      case "bpmn":
        return importEraserBpmn(code, options);
      case "attack-tree":
        return importAttackTree(code, options);
      case "cloud-architecture":
      case "flowchart":
        return importEraserDsl(code, { kind: syntax, ...options });
      default: {
        const exhaustive: never = syntax;
        throw new Error(`unknown Eraser syntax ${String(exhaustive)}`);
      }
    }
  };
  return parseDiagram(convert());
}

interface EraserLabelPlacement {
  x: number;
  y: number;
  width?: number;
  height?: number;
}

function freeformElements(record: Record<string, unknown>): unknown[] | null {
  const candidates = [
    (record.freeformDefinition as Record<string, unknown> | undefined)?.elements,
    record.elements,
    (
      (record.diagram as Record<string, unknown> | undefined)?.freeformDefinition as
        | Record<string, unknown>
        | undefined
    )?.elements,
  ];
  for (const candidate of candidates) if (Array.isArray(candidate)) return candidate;
  return null;
}

function normalizeColor(value: unknown): unknown {
  if (
    typeof value !== "string" ||
    value.startsWith("#") ||
    value === "transparent" ||
    value === "none"
  )
    return value;
  return resolveColor(value) ?? value;
}

function normalizeColors(element: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...element };
  for (const key of ["color", "bgColor", "borderColor", "iconColor"]) {
    if (key in out) out[key] = normalizeColor(out[key]);
  }
  if (out.borderColor !== undefined) {
    out.color ??= out.borderColor;
    delete out.borderColor;
  }
  if (Array.isArray(out.texts)) {
    out.texts = out.texts.map((text: Record<string, unknown>) => ({
      ...text,
      color: normalizeColor(text.color),
    }));
  }
  if (out.title && typeof out.title === "object") {
    const title = out.title as Record<string, unknown>;
    // Eraser draws untinted group titles in body text color, not the border color.
    out.title = {
      ...title,
      color: title.color !== undefined ? normalizeColor(title.color) : ERASER_TEXT_COLOR,
    };
  }
  if (out.tag === "Divider" && typeof out.lineWidth === "number") {
    out.lineWidth = Math.round(out.lineWidth * ERASER_STROKE_SCALE * 10) / 10;
  }
  return Object.fromEntries(Object.entries(out).filter(([, value]) => value !== undefined));
}

const ICON_SIZE_PRESETS: Record<string, number> = { xs: 24, sm: 32, md: 50, lg: 64, xl: 80 };

const CONNECTOR_STYLES = new Set(["elbow", "straight", "arc"]);

/**
 * Brings documented freeform values into the schema: `null` arrowheads mean
 * none, `circle` is an ellipse, other `null` values are unset, and a
 * connector style the renderer does not know is dropped.
 */
function normalizeFreeform(input: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (value === null) {
      if (key === "startArrowhead" || key === "endArrowhead") out[key] = "none";
      continue;
    }
    out[key] = value;
  }
  if (out.tag === "Shape" && out.shape === "circle") out.shape = "ellipse";
  if (out.connectorStyle !== undefined && !CONNECTOR_STYLES.has(String(out.connectorStyle)))
    delete out.connectorStyle;
  return out;
}

function convertElement(input: Record<string, unknown>): Record<string, unknown> {
  const raw = normalizeColors(normalizeFreeform(input));
  if (raw.tag === "Icon" && typeof raw.size === "string") {
    const { size, ...rest } = raw;
    const numeric = typeof rest.width === "number" ? rest.width : ICON_SIZE_PRESETS[size];
    return numeric ? { ...rest, size: numeric } : rest;
  }
  if (raw.tag !== "Relationship") return raw;
  const { labelPlacement, width: _width, height: _height, ...rest } = raw;
  const placement = labelPlacement as EraserLabelPlacement | undefined;
  const ox = typeof rest.x === "number" ? rest.x : 0;
  const oy = typeof rest.y === "number" ? rest.y : 0;
  if (
    placement &&
    typeof placement.x === "number" &&
    typeof placement.y === "number" &&
    rest.label
  ) {
    rest.labelPosition = {
      x: ox + placement.x + (placement.width ?? 0) / 2,
      y: oy + placement.y + (placement.height ?? 0) / 2,
    };
  }
  if (typeof rest.lineWidth === "number")
    rest.lineWidth = Math.round(rest.lineWidth * ERASER_STROKE_SCALE * 10) / 10;
  return rest;
}

export interface EraserImportOptions {
  title?: string;
  fileId?: string;
}

/**
 * Converts an Eraser diagram into a diagram-kit document. Accepts the
 * response of Eraser's get_diagram (freeform diagrams need
 * includeFreeformDefinition) or a bare `{ elements }` list.
 *
 * Freeform diagrams keep their element ids, positions, styling, and connector
 * routes, so the import renders the layout that was approved in Eraser.
 * Cloud architecture, flow chart, sequence, entity-relationship, and BPMN
 * diagrams are written in Eraser's diagram-as-code syntax; those are parsed
 * and laid out here.
 */
export function importEraser(raw: unknown, options: EraserImportOptions = {}): Diagram {
  if (!raw || typeof raw !== "object") throw new Error("expected an Eraser diagram object");
  const record = raw as Record<string, unknown>;
  const title = options.title ?? (typeof record.title === "string" ? record.title : undefined);
  const source = {
    tool: "eraser",
    ...(typeof record.id === "string" ? { diagramId: record.id } : {}),
    ...(options.fileId ? { fileId: options.fileId } : {}),
    ...(typeof record.updatedAt === "string" ? { updatedAt: record.updatedAt } : {}),
  };
  const elements = freeformElements(record);
  if (elements) {
    // The documented freeform format leaves connector ids out; mint ones no element uses.
    const taken = new Set(
      elements.flatMap((element) => {
        const id = (element as Record<string, unknown> | null)?.id;
        return typeof id === "string" ? [id] : [];
      }),
    );
    let minted = 0;
    const withId = (element: Record<string, unknown>): Record<string, unknown> => {
      if (element?.tag !== "Relationship" || (typeof element.id === "string" && element.id))
        return element;
      let id: string;
      do id = `e${++minted}`;
      while (taken.has(id));
      taken.add(id);
      return { ...element, id };
    };
    return parseDiagram({
      ...(title ? { title } : {}),
      layout: { mode: "fixed" },
      routing: { mode: "preserve" },
      theme: { fontScale: ERASER_FONT_SCALE },
      source,
      elements: elements.map((element) =>
        convertElement(withId(element as Record<string, unknown>)),
      ) as DiagramElement[],
    });
  }
  if (typeof record.code === "string") {
    const diagramType = typeof record.diagramType === "string" ? record.diagramType : "";
    const kind = DSL_KINDS[diagramType];
    if (!kind) {
      throw new Error(
        `Eraser ${diagramType || "diagram"} syntax is not supported; supported: freeform, ${Object.keys(DSL_KINDS).join(", ")}`,
      );
    }
    const converted = importEraserCode(record.code, kind, title ? { title } : {});
    return parseDiagram({ ...converted, source: { ...converted.source, ...source, syntax: kind } });
  }
  throw new Error(
    "no freeform elements or diagram code found; fetch the diagram with includeFreeformDefinition",
  );
}
