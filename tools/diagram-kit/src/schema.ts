import { z } from "zod";

import { stripBidiControlsDeep } from "./bidi.js";

/**
 * The source format is a superset of Eraser's freeform element list, so an
 * Eraser export loads unchanged. Positions are absolute canvas coordinates,
 * also for elements inside a group. Unknown keys are kept and ignored.
 */

export const PortSchema = z.enum(["auto", "left", "right", "top", "bottom"]);
export type Port = z.infer<typeof PortSchema>;
export type Side = Exclude<Port, "auto">;

export const LineStyleSchema = z.enum(["solid", "dashed", "dotted"]);
export const BorderStyleSchema = z.enum(["solid", "dashed", "dotted", "none"]);

/** Larger text only inflates the canvas; PNG rendering allocates every pixel of it. */
const FontSizeSchema = z.number().positive().max(512);

export const TextSpecSchema = z.looseObject({
  text: z.string(),
  color: z.string().optional(),
  fontSize: FontSizeSchema.optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  /** Horizontal alignment inside a shape. */
  hAlign: z.enum(["left", "center", "right"]).optional(),
});
export type TextSpec = z.infer<typeof TextSpecSchema>;

/**
 * What a dashed or specially styled element means, so the checker and a diff do
 * not have to guess from the stroke. `unverified` is the only role that means
 * "not confirmed by a source".
 */
export const ROLES = [
  "trust-boundary",
  "authorization-boundary",
  "inherited",
  "out-of-scope",
  "external",
  "unverified",
] as const;
export const RoleSchema = z.enum(ROLES);
export type Role = z.infer<typeof RoleSchema>;

/** The house style's flow data classes. */
export const DATA_CLASSES = [
  "customer-content",
  "personal",
  "credentials",
  "telemetry",
  "public",
] as const;
export const DataClassSchema = z.enum(DATA_CLASSES);
export type DataClass = z.infer<typeof DataClassSchema>;

/** A source quote that `check` re-reads: it fails once `quote` is no longer in `lines` of `path`. */
export const CitationSchema = z.looseObject({
  /** Repo-relative path, or relative to the diagram file outside a repo. */
  path: z.string().min(1),
  /** `N` or `N-M`, 1-based. */
  lines: z.union([z.string().regex(/^\d+(-\d+)?$/), z.number().int().positive()]),
  quote: z.string().min(1),
});
export type Citation = z.infer<typeof CitationSchema>;

function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  );
}

const IsoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD")
  .refine(isValidIsoDate, "expected a valid calendar date (YYYY-MM-DD)");

/** Review and classification metadata for audit-ready diagrams. */
export const AuditSchema = z.looseObject({
  type: z.enum(["data-flow", "threat-model", "boundary", "network", "process", "attack-tree"]).optional(),
  classification: z.enum(["public", "customer-shareable", "internal", "confidential"]).optional(),
  status: z.enum(["draft", "approved"]).optional(),
  owner: z.string().optional(),
  approver: z.array(z.string()).optional(),
  lastVerified: IsoDateSchema.optional(),
  expires: IsoDateSchema.optional(),
  sources: z.array(z.string()).optional(),
  citations: z.array(CitationSchema).optional(),
  /** Framework criteria per control ID, copied from common-controls.csv: `{ "AM-006": { "SOC 2": ["CC6.3"] } }`. */
  mappings: z.record(z.string(), z.record(z.string(), z.array(z.string()))).optional(),
});
export type Audit = z.infer<typeof AuditSchema>;

const common = {
  id: z.string().min(1),
  containerId: z.string().min(1).optional(),
  /**
   * The shape this element labels, such as a control ID tag on a task. Layout
   * keeps the tag's offset from that shape, so the tag moves with it.
   */
  hostId: z.string().min(1).optional(),
  x: z.number().optional(),
  y: z.number().optional(),
  /** Set false for background bands or activation bars that connectors may cross. */
  obstacle: z.boolean().optional(),
  role: RoleSchema.optional(),
  citations: z.array(CitationSchema).optional(),
  /** An http, https, or mailto URL the SVG links the element to. Other schemes are not linked. */
  link: z.string().optional(),
};

export const GroupTitleSchema = TextSpecSchema.extend({
  /** Icon shown before the title. Same as the group's `icon`. */
  icon: z.string().optional(),
});

export const GroupSchema = z.looseObject({
  tag: z.literal("Group"),
  ...common,
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  title: z.union([z.string(), GroupTitleSchema]).optional(),
  /**
   * `tab` draws the title on a filled tab in the top-left corner, above anything crossing it.
   * `lane` draws a square frame with the title on its side in a header strip down the left
   * edge, as on a swimlane.
   */
  titleStyle: z.enum(["plain", "tab", "lane"]).optional(),
  /** Fill of the tab or the lane's header strip. The tab defaults to the background, the strip to `bgColor`. */
  titleBgColor: z.string().optional(),
  /** Optional icon drawn in the top-left corner, for example `aws:group-region`. */
  icon: z.string().optional(),
  color: z.string().optional(),
  bgColor: z.string().optional(),
  borderStyle: BorderStyleSchema.optional(),
  borderWidth: z.number().positive().optional(),
});
export type GroupElement = z.infer<typeof GroupSchema>;

export const IconSchema = z.looseObject({
  tag: z.literal("Icon"),
  ...common,
  icon: z.string().min(1),
  size: z.number().positive().optional(),
  /** Paint for monochrome icons (lucide strokes, brand marks). AWS icons keep their own colors. */
  color: z.string().optional(),
  /** First entry is the title, the rest are subtitles. Lines wrap at `labelWidth`. */
  texts: z.array(TextSpecSchema).optional(),
  labelWidth: z.number().positive().optional(),
});
export type IconElement = z.infer<typeof IconSchema>;

export const TextboxSchema = z.looseObject({
  tag: z.literal("Textbox"),
  ...common,
  text: z.string(),
  width: z.number().positive().optional(),
  color: z.string().optional(),
  fontSize: FontSizeSchema.optional(),
  fontWeight: z.number().int().min(100).max(900).optional(),
  hAlign: z.enum(["left", "center", "right"]).optional(),
  /** Wrap at `width` instead of only breaking on explicit newlines. */
  wrap: z.boolean().optional(),
  bgColor: z.string().optional(),
});
export type TextboxElement = z.infer<typeof TextboxSchema>;

export const SHAPES = [
  "rectangle",
  "rounded",
  "pill",
  "oval",
  "ellipse",
  "diamond",
  "cylinder",
  "hexagon",
  "parallelogram",
  "document",
  "note",
  "datastore",
  "trapezoid",
  "triangle",
  "star",
] as const;

export const ShapeSchema = z.looseObject({
  tag: z.literal("Shape"),
  ...common,
  shape: z.enum(SHAPES).optional(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
  color: z.string().optional(),
  bgColor: z.string().optional(),
  borderStyle: BorderStyleSchema.optional(),
  borderWidth: z.number().positive().optional(),
  /**
   * Classification-chip outline. `dashed` is a 8 3.5 dash, `dotted` is a 1.2 2.2
   * dash, and `double` is a second rule inside the first. The label still has to
   * say what the pattern means. This is a status mark, not a GRC role dash, so it
   * does not need `role`.
   */
  outlinePattern: z.enum(["solid", "dashed", "dotted", "double"]).optional(),
  /** Icon drawn to the left of the text. */
  icon: z.string().optional(),
  iconColor: z.string().optional(),
  text: z.string().optional(),
  texts: z.array(TextSpecSchema).optional(),
  vAlign: z.enum(["top", "middle", "bottom"]).optional(),
  /**
   * `below` centers the text under the outline, wrapped at the shape's width,
   * as on a BPMN start or end event.
   */
  textPosition: z.enum(["inside", "below"]).optional(),
  /** Wrap width of text drawn `below`. Defaults to the shape's width. */
  labelWidth: z.number().positive().optional(),
  /** Controls this step or component operates. IDs must exist in common-controls.csv. */
  controlIds: z.array(z.string().regex(/^[A-Z]{2,4}-\d{3}$/)).optional(),
  /** The filed exhibit this artifact stands for, named as the control's exhibits.md (`source`) names it. */
  evidence: z
    .looseObject({
      exhibit: z.string().min(1),
      owner: z.string().optional(),
      verified: IsoDateSchema.optional(),
      source: z.string().optional(),
    })
    .optional(),
});
export type ShapeElement = z.infer<typeof ShapeSchema>;

const CoordinateSchema = z.tuple([z.number(), z.number()]);

/** A free-standing line, for example a boundary marker, with an optional centered label. */
export const DividerSchema = z.looseObject({
  tag: z.literal("Divider"),
  id: z.string().min(1),
  containerId: z.string().min(1).optional(),
  start: CoordinateSchema,
  end: CoordinateSchema,
  color: z.string().optional(),
  lineWidth: z.number().positive().optional(),
  lineStyle: LineStyleSchema.optional(),
  /** Unset draws a plain line, as for a boundary; a legend's sample flow sets one. */
  startArrowhead: z.string().optional(),
  endArrowhead: z.string().optional(),
  label: z.string().optional(),
  textSize: z.enum(["small", "medium", "large"]).optional(),
});
export type DividerElement = z.infer<typeof DividerSchema>;

const PointSchema = z.union([
  z.tuple([z.number(), z.number()]),
  z.looseObject({ x: z.number(), y: z.number() }),
]);

export const RelationshipSchema = z.looseObject({
  tag: z.literal("Relationship"),
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  fromPort: PortSchema.optional(),
  toPort: PortSchema.optional(),
  label: z.string().optional(),
  color: z.string().optional(),
  lineStyle: LineStyleSchema.optional(),
  lineWidth: z.number().positive().optional(),
  startArrowhead: z.string().optional(),
  endArrowhead: z.string().optional(),
  textSize: z.enum(["small", "medium", "large"]).optional(),
  /** `elbow` (default) routes around nodes; `straight` and `arc` draw a direct line or a curve. */
  connectorStyle: z.enum(["elbow", "straight", "arc"]).optional(),
  /** Fixed route. Points are relative to (x, y) when those are set, else absolute. */
  x: z.number().optional(),
  y: z.number().optional(),
  points: z.array(PointSchema).optional(),
  /** Absolute center of the label. When unset the label goes on the clearest segment. */
  labelPosition: z.looseObject({ x: z.number(), y: z.number() }).optional(),
  role: RoleSchema.optional(),
  dataClass: DataClassSchema.optional(),
  /** In-transit protection a source states, such as `TLS 1.2+`. */
  protection: z.string().optional(),
  /** Protocol a source states, such as `HTTPS`. Required on interconnections of a `boundary` diagram. */
  protocol: z.string().optional(),
  citations: z.array(CitationSchema).optional(),
});
export type RelationshipElement = z.infer<typeof RelationshipSchema>;

export const ElementSchema = z.discriminatedUnion("tag", [
  GroupSchema,
  IconSchema,
  TextboxSchema,
  ShapeSchema,
  DividerSchema,
  RelationshipSchema,
]);
export type DiagramElement = z.infer<typeof ElementSchema>;
export type NodeElement = Exclude<DiagramElement, RelationshipElement>;

export const ThemeSchema = z.looseObject({
  background: z.string().optional(),
  textColor: z.string().optional(),
  mutedTextColor: z.string().optional(),
  lineColor: z.string().optional(),
  groupColor: z.string().optional(),
  /** Multiplies every font size. Eraser's typeface is narrower than Inter, so imports use about 0.82. */
  fontScale: z.number().positive().optional(),
});
export type ThemeInput = z.infer<typeof ThemeSchema>;

export const DiagramSchema = z.looseObject({
  title: z.string().optional(),
  description: z.string().optional(),
  layout: z
    .looseObject({
      /** `fixed` uses element coordinates; `auto` computes them. Default: fixed when every node has x and y. */
      mode: z.enum(["fixed", "auto"]).optional(),
      direction: z.enum(["right", "down", "left", "up"]).optional(),
      nodeSpacing: z.number().positive().optional(),
      layerSpacing: z.number().positive().optional(),
    })
    .optional(),
  routing: z
    .looseObject({
      /** `auto` routes every relationship; `preserve` keeps stored points and routes the rest. */
      mode: z.enum(["auto", "preserve"]).optional(),
    })
    .optional(),
  theme: ThemeSchema.optional(),
  /** Brand profile in `brands/` to render with, such as `northwind`. Unset or `none` is the house look. */
  brand: z.string().optional(),
  source: z.looseObject({}).optional(),
  audit: AuditSchema.optional(),
  elements: z.array(ElementSchema),
});
export type Diagram = z.infer<typeof DiagramSchema>;

export class DiagramParseError extends Error {
  constructor(readonly issues: string[]) {
    super(`invalid diagram:\n${issues.map((issue) => `  - ${issue}`).join("\n")}`);
    this.name = "DiagramParseError";
  }
}

export function parseDiagram(input: unknown): Diagram {
  const result = DiagramSchema.safeParse(stripBidiControlsDeep(input));
  if (!result.success) {
    throw new DiagramParseError(
      result.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`),
    );
  }
  return result.data;
}

export function isRelationship(element: DiagramElement): element is RelationshipElement {
  return element.tag === "Relationship";
}

export function diagramJsonSchema(): unknown {
  return z.toJSONSchema(DiagramSchema, { io: "input", unrepresentable: "any" });
}
