import { z } from "zod";

import { MAX_REVIEW_DAYS, evidenceFreshness } from "./audit.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import type { Diagram, DiagramElement, ShapeElement, TextboxElement } from "./schema.js";
import { parseDiagram } from "./schema.js";

/**
 * Control coverage heatmap and framework crosswalk.
 *
 * The heatmap reads a file shaped like a Vanta controls export joined to each
 * control's tests and evidence documents. Fetch that with the Vanta MCP tools,
 * write it to a file, and pass the file in. Do not point the kit at live
 * credentials. `listControls` and `getControlDetailsAndStatus` supply the
 * controls, `listTests` and `getAutomatedTestDetails` the tests, and
 * `listEvidenceRequests` plus `getEvidenceRequestDetailsTool` the documents
 * and their verified dates. `listFrameworks` and `getFrameworkRequirements`
 * supply the crosswalk. A program that keeps its own register can build the
 * same files from `common-controls.csv` instead.
 *
 * Status uses `evidenceFreshness` and `MAX_REVIEW_DAYS` (366). A control is
 * not applicable when it is deactivated. Otherwise a failed test, or no
 * document with a verified date, is missing. The newest verified date inside
 * the window is evidenced. An older one is stale. A verified date after `asOf`
 * is refused.
 *
 * Color repeats the classification-chip outline (solid, dashed 8 3.5, dotted
 * 1.2 2.2, double rule). Every cell also prints the status word.
 */

const IsoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

const DocumentSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  title: z.string().min(1).optional(),
  verified: IsoDate.optional(),
  verifiedAt: IsoDate.optional(),
  deactivated: z.boolean().optional(),
  uploadStatus: z.string().optional(),
});

const TestSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1).optional(),
  status: z.string().min(1),
  deactivated: z.boolean().optional(),
});

const CoverageControlSchema = z.looseObject({
  id: z.string().min(1),
  externalId: z.string().min(1).optional(),
  name: z.string().min(1),
  section: z.string().min(1),
  status: z.string().min(1).optional(),
  deactivated: z.boolean().optional(),
  tests: z.array(TestSchema).optional(),
  documents: z.array(DocumentSchema).optional(),
  mappings: z.array(z.unknown()).optional(),
});

const CoverageFileSchema = z.looseObject({
  asOf: IsoDate.optional(),
  framework: z.string().min(1).optional(),
  /** Person or team accountable for the program. Written to `audit.owner` when set. */
  owner: z.string().min(1).optional(),
  fictional: z.boolean().optional(),
  note: z.string().optional(),
  controls: z.array(CoverageControlSchema).min(1),
});

const MappingSchema = z.looseObject({
  framework: z.string().min(1),
  requirement: z.string().min(1),
  name: z.string().min(1).optional(),
});

const CrosswalkControlSchema = z.looseObject({
  id: z.string().min(1),
  name: z.string().min(1),
  section: z.string().min(1),
  mappings: z.array(MappingSchema),
});

const CrosswalkFileSchema = z.looseObject({
  asOf: IsoDate.optional(),
  /** Person or team accountable for the program. Written to `audit.owner` when set. */
  owner: z.string().min(1).optional(),
  fictional: z.boolean().optional(),
  note: z.string().optional(),
  frameworks: z
    .array(z.looseObject({ id: z.string().min(1), name: z.string().min(1).optional() }))
    .optional(),
  controls: z.array(CrosswalkControlSchema).min(1),
});

export const COVERAGE_STATUSES = ["evidenced", "stale", "missing", "not-applicable"] as const;
export type CoverageStatus = (typeof COVERAGE_STATUSES)[number];

export interface CoverageDocument {
  id: string;
  name: string;
  verified?: string;
  deactivated?: boolean;
}

export interface CoverageTest {
  id: string;
  name: string;
  status: string;
  deactivated?: boolean;
}

export interface CoverageControl {
  id: string;
  externalId?: string;
  name: string;
  section: string;
  status?: string;
  deactivated?: boolean;
  tests: CoverageTest[];
  documents: CoverageDocument[];
}

export interface StatusStyle {
  outlinePattern: NonNullable<ShapeElement["outlinePattern"]>;
  label: string;
  patternLabel: string;
  fill: string;
  ink: string;
}

/** Fill, ink, and chip outline for each status. Ink is the text and the stroke. */
export const STATUS_STYLE: Record<CoverageStatus, StatusStyle> = {
  evidenced: {
    outlinePattern: "solid",
    label: "Evidenced",
    patternLabel: "Solid outline",
    fill: "#dcfce7",
    ink: "#14532d",
  },
  stale: {
    outlinePattern: "dashed",
    label: "Stale",
    patternLabel: "Dashed outline",
    fill: "#fef3c7",
    ink: "#713f12",
  },
  missing: {
    outlinePattern: "dotted",
    label: "Missing",
    patternLabel: "Dotted outline",
    fill: "#fee2e2",
    ink: "#7f1d1d",
  },
  "not-applicable": {
    outlinePattern: "double",
    label: "Not applicable",
    patternLabel: "Double rule",
    fill: "#f3f4f6",
    ink: "#1f2937",
  },
};

const FRAMEWORKS = [
  { id: "soc2", name: "SOC 2 TSC", fill: "#dbeafe", ink: "#1e3a8a" },
  { id: "iso27001", name: "ISO 27001", fill: "#dcfce7", ink: "#14532d" },
  { id: "nist80053", name: "NIST 800-53", fill: "#ede9fe", ink: "#4c1d95" },
] as const;

type FrameworkId = (typeof FRAMEWORKS)[number]["id"];

const PASSING = new Set(["PASS", "PASSED", "OK", "COMPLETE", "COMPLETED"]);
const FAILING = new Set(["FAIL", "FAILED", "NEEDS_WORK", "NEEDS_ATTENTION"]);
const OPEN = new Set(["IN_PROGRESS", "PENDING", "DUE_SOON"]);

const GAP = 12;
const PAD = 16;
const HEADER = 44;
const MAX_ROW = 640;
const COLUMN_GAP = 20;
const MAX_WIDTH = 1560;
const MAX_HEIGHT = 1100;
const PAGE = 20;
const WRAP = 160;
const GROUP_INK = "#1e293b";
const GROUP_FILL = "#f8fafc";
const GROUP_STROKE = "#334155";
const NOTE_INK = "#1e293b";

interface LineSpec {
  text: string;
  fontSize: number;
  fontWeight: number;
  color: string;
}

interface Cell {
  id: string;
  width: number;
  height: number;
  place: (x: number, y: number, width: number, height: number, containerId: string) => ShapeElement;
}

interface Frame {
  id: string;
  title: string;
  width: number;
  height: number;
  place: (x: number, y: number) => DiagramElement[];
}

export interface CoverageBuildOptions {
  /** File name recorded on the diagram. The kit does not read it again. */
  sourceName?: string;
  /** Day the evidence window is judged against. Defaults to the file's `asOf`, then today (UTC). */
  asOf?: string;
}

/** Classifies one control. `asOf` is YYYY-MM-DD. */
export function coverageStatus(control: CoverageControl, asOf: string): CoverageStatus {
  const day = realDay(asOf, "asOf");
  if (isNotApplicable(control)) return "not-applicable";
  const tests = control.tests.map((test) => testKind(test, control.id));
  if (tests.some((kind) => kind === "fail")) return "missing";
  const verified = control.documents
    .filter((document) => !document.deactivated && document.verified)
    .map((document) => realDay(document.verified!, `document ${document.id} on control ${control.id}`));
  if (verified.length === 0) return "missing";
  const newest = verified.sort().at(-1)!;
  const freshness = evidenceFreshness(newest, day);
  if (freshness.fresh === true) return "evidenced";
  if (freshness.problem?.includes("in the future"))
    throw new Error(`control ${control.id} ${freshness.problem} (asOf ${day})`);
  return "stale";
}

export function buildControlCoverage(input: unknown, options: CoverageBuildOptions = {}): Diagram {
  const file = parseFile(CoverageFileSchema, input, "controls export");
  if (file.controls.some((control) => control.mappings !== undefined))
    throw new Error("this file is a framework crosswalk; use framework-crosswalk");
  const asOf = realDay(options.asOf ?? file.asOf ?? utcToday(), "asOf");
  const controls = file.controls.map(normalizeControl);
  assertUnique(controls.map((control) => control.id), "control id");
  assertUnique(controls.map((control) => slug(control.id)), "control id");
  const judged = controls.map((control) => ({ control, status: coverageStatus(control, asOf) }));
  const counts = Object.fromEntries(COVERAGE_STATUSES.map((status) => [status, 0])) as Record<
    CoverageStatus,
    number
  >;
  for (const item of judged) counts[item.status] += 1;
  const sections = groupBy(judged, (item) => item.control.section);
  const sectionId = uniqueIds(sections.map(([title]) => `section-${slug(title)}`));
  const frames = sections.map(([title, items], index) => coverageFrame(title, items, sectionId[index]!));
  const body = arrange(frames);
  const framework = file.framework ?? "Control";
  const title = `${framework} control coverage`;
  const summary =
    `${file.fictional ? "Fictional example. " : ""}` +
    `As of ${asOf}. ${counts.evidenced} evidenced, ${counts.stale} stale, ${counts.missing} missing, ` +
    `${counts["not-applicable"]} not applicable. A cell's outline matches its status word: solid evidenced ` +
    `(verified within ${MAX_REVIEW_DAYS} days), dashed stale, dotted missing, double rule not applicable. ` +
    `The banner is the classification, not a status.`;
  const legend = COVERAGE_STATUSES.map((status) => {
    const style = STATUS_STYLE[status];
    return chip(`${status}-legend`, [style.label, style.patternLabel], style);
  });
  const head = preamble(title, summary, legend, Math.max(body.width, 720));
  const elements = [
    ...head.elements,
    ...shift(body.elements, PAGE, head.bottom),
  ];
  return parseDiagram({
    title,
    description: summary,
    layout: { mode: "fixed" },
    source: { tool: "diagram-kit", kind: "control-coverage", input: options.sourceName ?? "controls export" },
    audit: audit(asOf, options.sourceName, diagramOwner(file)),
    elements,
  });
}

export function buildFrameworkCrosswalk(input: unknown, options: CoverageBuildOptions = {}): Diagram {
  const file = parseFile(CrosswalkFileSchema, input, "crosswalk");
  const names = new Map<FrameworkId, string>(FRAMEWORKS.map((framework) => [framework.id, framework.name]));
  for (const framework of file.frameworks ?? []) {
    const known = frameworkById(framework.id);
    if (framework.name) names.set(known.id, framework.name);
  }
  const controls = file.controls;
  assertUnique(controls.map((control) => control.id), "control id");
  assertUnique(controls.map((control) => slug(control.id)), "control id");
  for (const control of controls) {
    for (const mapping of control.mappings) frameworkById(mapping.framework);
  }
  const sections = groupBy(controls, (control) => control.section);
  const sectionId = uniqueIds(sections.map(([title]) => `section-${slug(title)}`));
  const frames = sections.map(([title, items], index) => crosswalkFrame(title, items, names, sectionId[index]!));
  const body = arrange(frames);
  const title = "Framework crosswalk";
  const summary =
    `${file.fictional ? "Fictional example. " : ""}` +
    `Each control against SOC 2 TSC, ISO 27001, and NIST 800-53 (the FedRAMP baseline catalog). ` +
    `A cell names the requirement and the framework. Not mapped means that framework has no requirement for the control. ` +
    `Fill color repeats the framework name.`;
  const legend = FRAMEWORKS.map((framework) =>
    chip(`framework-${framework.id}`, [names.get(framework.id) ?? framework.name], {
      outlinePattern: "solid",
      fill: framework.fill,
      ink: framework.ink,
    }),
  );
  legend.push(
    chip("framework-unmapped", ["Not mapped"], {
      outlinePattern: "solid",
      fill: "#f8fafc",
      ink: GROUP_STROKE,
    }),
  );
  const head = preamble(title, summary, legend, Math.max(body.width, 760));
  return parseDiagram({
    title,
    description: summary,
    layout: { mode: "fixed" },
    source: {
      tool: "diagram-kit",
      kind: "framework-crosswalk",
      input: options.sourceName ?? "crosswalk",
    },
    audit: audit(realDay(options.asOf ?? file.asOf ?? utcToday(), "asOf"), options.sourceName, diagramOwner(file)),
    elements: [...head.elements, ...shift(body.elements, PAGE, head.bottom)],
  });
}

function coverageFrame(
  title: string,
  items: { control: CoverageControl; status: CoverageStatus }[],
  sectionId: string,
): Frame {
  const cells = items.map(({ control, status }) => {
    const style = STATUS_STYLE[status];
    const label = control.externalId ?? control.id;
    const laid = laidOut(
      [
        { text: label, fontSize: 12, fontWeight: 700, color: style.ink },
        { text: control.name, fontSize: 12, fontWeight: 400, color: style.ink },
        { text: style.label, fontSize: 12, fontWeight: 700, color: style.ink },
      ],
      WRAP,
    );
    return statusCell(`control-${slug(control.id)}`, laid, style);
  });
  return sectionFrame(sectionId, title, flowCells(cells, MAX_ROW));
}

function crosswalkFrame(
  title: string,
  controls: z.infer<typeof CrosswalkControlSchema>[],
  names: Map<FrameworkId, string>,
  sectionId: string,
): Frame {
  const labelWidth = controls.reduce((max, control) => {
    const laid = laidOut(
      [
        { text: control.id, fontSize: 12, fontWeight: 700, color: GROUP_INK },
        { text: control.name, fontSize: 12, fontWeight: 400, color: GROUP_INK },
      ],
      200,
    );
    return Math.max(max, laid.width);
  }, 140);
  let columnWidth = 176;
  for (const framework of FRAMEWORKS) {
    const heading = names.get(framework.id) ?? framework.name;
    columnWidth = Math.max(columnWidth, Math.ceil(measureText(heading, 12, 700) + 8));
  }
  for (const control of controls) {
    for (const framework of FRAMEWORKS) {
      columnWidth = Math.max(columnWidth, crosswalkCell(control, framework, names, 176).width);
    }
  }
  const header = FRAMEWORKS.map((framework) => names.get(framework.id) ?? framework.name);
  const headerHeight = 22;
  const rows = controls.map((control) => {
    const label = laidOut(
      [
        { text: control.id, fontSize: 12, fontWeight: 700, color: GROUP_INK },
        { text: control.name, fontSize: 12, fontWeight: 400, color: GROUP_INK },
      ],
      Math.max(40, labelWidth - 20),
    );
    const cells = FRAMEWORKS.map((framework) => {
      const mapped = control.mappings.filter((mapping) => mapping.framework === framework.id);
      const fitted = crosswalkCell(control, framework, names, columnWidth);
      return {
        width: columnWidth,
        height: fitted.height,
        place: (x: number, y: number, height: number, containerId: string): ShapeElement =>
          shape({
            id: `map-${slug(control.id)}-${framework.id}`,
            containerId,
            x,
            y,
            width: columnWidth,
            height,
            fill: mapped.length ? framework.fill : "#f8fafc",
            ink: mapped.length ? framework.ink : GROUP_STROKE,
            outlinePattern: "solid",
            texts: fitted.texts,
          }),
      };
    });
    const height = Math.max(label.height, ...cells.map((cell) => cell.height));
    return { control, label, cells, height };
  });
  const innerWidth = labelWidth + FRAMEWORKS.length * (GAP + columnWidth);
  const innerHeight = headerHeight + GAP + rows.reduce((sum, row, index) => sum + row.height + (index > 0 ? GAP : 0), 0);
  const id = sectionId;
  const width = Math.max(innerWidth + PAD * 2, Math.ceil(measureText(title, 14, 600) + 36));
  const height = HEADER + innerHeight + PAD;
  return {
    id,
    title,
    width,
    height,
    place: (originX, originY) => {
      const elements: DiagramElement[] = [group(id, title, originX, originY, width, height)];
      let x = originX + PAD + labelWidth + GAP;
      for (const heading of header) {
        elements.push(
          textbox({
            id: `${id}-head-${slug(heading)}`,
            containerId: id,
            text: heading,
            x,
            y: originY + HEADER,
            width: columnWidth,
            fontSize: 12,
            fontWeight: 700,
            color: GROUP_INK,
            hAlign: "center",
          }),
        );
        x += columnWidth + GAP;
      }
      let y = originY + HEADER + headerHeight + GAP;
      for (const row of rows) {
        elements.push(
          shape({
            id: `control-${slug(row.control.id)}`,
            containerId: id,
            x: originX + PAD,
            y,
            width: labelWidth,
            height: row.height,
            fill: "#ffffff",
            ink: GROUP_INK,
            outlinePattern: "solid",
            texts: row.label.texts,
          }),
        );
        let cellX = originX + PAD + labelWidth + GAP;
        for (const cell of row.cells) {
          elements.push(cell.place(cellX, y, row.height, id));
          cellX += columnWidth + GAP;
        }
        y += row.height + GAP;
      }
      return elements;
    },
  };
}

function statusCell(
  id: string,
  laid: { width: number; height: number; texts: ShapeElement["texts"] },
  style: { outlinePattern: NonNullable<ShapeElement["outlinePattern"]>; fill: string; ink: string },
): Cell {
  return {
    id,
    width: laid.width,
    height: laid.height,
    place: (x, y, width, height, containerId) =>
      shape({
        id,
        containerId,
        x,
        y,
        width,
        height,
        fill: style.fill,
        ink: style.ink,
        outlinePattern: style.outlinePattern,
        texts: laid.texts,
      }),
  };
}

function chip(
  id: string,
  lines: string[],
  style: { outlinePattern: NonNullable<ShapeElement["outlinePattern"]>; fill: string; ink: string },
): Cell {
  const laid = laidOut(
    lines.map((text, index) => ({
      text,
      fontSize: 12,
      fontWeight: index === 0 ? 700 : 400,
      color: style.ink,
    })),
    220,
  );
  return statusCell(id, laid, style);
}

function sectionFrame(id: string, title: string, flowed: ReturnType<typeof flowCells>): Frame {
  const innerWidth = flowed.width;
  const innerHeight = flowed.height;
  const width = Math.max(innerWidth + PAD * 2, Math.ceil(measureText(title, 14, 600) + 36));
  const height = HEADER + innerHeight + PAD;
  return {
    id,
    title,
    width,
    height,
    place: (originX, originY) => {
      const elements: DiagramElement[] = [group(id, title, originX, originY, width, height)];
      let y = originY + HEADER;
      for (const row of flowed.rows) {
        let x = originX + PAD;
        for (const cell of row.cells) {
          elements.push(cell.place(x, y, cell.width, row.height, id));
          x += cell.width + GAP;
        }
        y += row.height + GAP;
      }
      return elements;
    },
  };
}

function flowCells(cells: Cell[], maxRow: number): { width: number; height: number; rows: { cells: Cell[]; height: number }[] } {
  const rows: { cells: Cell[]; height: number; width: number }[] = [];
  let row: Cell[] = [];
  let rowWidth = 0;
  let rowHeight = 0;
  const push = (): void => {
    if (row.length === 0) return;
    rows.push({ cells: row, height: rowHeight, width: rowWidth });
    row = [];
    rowWidth = 0;
    rowHeight = 0;
  };
  for (const cell of cells) {
    const next = row.length === 0 ? cell.width : rowWidth + GAP + cell.width;
    if (row.length > 0 && next > maxRow) push();
    rowWidth = row.length === 0 ? cell.width : rowWidth + GAP + cell.width;
    rowHeight = Math.max(rowHeight, cell.height);
    row.push(cell);
  }
  push();
  const width = rows.reduce((max, item) => Math.max(max, item.width), 0);
  const height = rows.reduce((sum, item, index) => sum + item.height + (index > 0 ? GAP : 0), 0);
  return { width, height, rows };
}

function arrange(frames: Frame[]): { width: number; height: number; elements: DiagramElement[] } {
  const pack = (columns: number): { width: number; height: number; assigned: number[]; widths: number[] } => {
    const heights = Array.from({ length: columns }, () => 0);
    const widths = Array.from({ length: columns }, () => 0);
    const assigned: number[] = [];
    for (const frame of frames) {
      let column = 0;
      for (let index = 1; index < columns; index++) if (heights[index]! < heights[column]!) column = index;
      assigned.push(column);
      if (heights[column]! > 0) heights[column]! += COLUMN_GAP;
      heights[column]! += frame.height;
      widths[column] = Math.max(widths[column]!, frame.width);
    }
    const width = widths.reduce((sum, value) => sum + value, 0) + COLUMN_GAP * Math.max(0, columns - 1);
    const height = Math.max(...heights, 0);
    return { width, height, assigned, widths };
  };
  let chosen = pack(1);
  for (const columns of [2, 3]) {
    const fits = chosen.width <= MAX_WIDTH && chosen.height <= MAX_HEIGHT;
    if (fits) break;
    const next = pack(columns);
    const nextFits = next.width <= MAX_WIDTH && next.height <= MAX_HEIGHT;
    const chosenFits = chosen.width <= MAX_WIDTH && chosen.height <= MAX_HEIGHT;
    if (nextFits || !chosenFits) chosen = next;
  }
  const columnX: number[] = [];
  let cursor = 0;
  for (const width of chosen.widths) {
    columnX.push(cursor);
    cursor += width + COLUMN_GAP;
  }
  const columnY = Array.from({ length: chosen.widths.length }, () => 0);
  const elements: DiagramElement[] = [];
  frames.forEach((frame, index) => {
    const column = chosen.assigned[index]!;
    const y = columnY[column]!;
    elements.push(...frame.place(columnX[column]!, y));
    columnY[column] = y + frame.height + COLUMN_GAP;
  });
  const height = Math.max(...columnY.map((value) => value - COLUMN_GAP), 0);
  return { width: chosen.width, height, elements };
}

function preamble(
  title: string,
  summary: string,
  legend: Cell[],
  width: number,
): { elements: DiagramElement[]; bottom: number } {
  const bannerText = "INTERNAL · DRAFT";
  const bannerWidth = Math.ceil(measureText(bannerText, 12, 700));
  const titleWidth = Math.ceil(measureText(title, 18, 700));
  const noteWidth = Math.max(320, Math.min(width, 820));
  const noteLines = wrapText(summary, 12, 400, noteWidth);
  const noteHeight = noteLines.length * lineHeight(12);
  const banner: TextboxElement = textbox({
    id: "classification",
    text: bannerText,
    x: PAGE,
    y: PAGE,
    width: bannerWidth,
    fontSize: 12,
    fontWeight: 700,
    color: "#5c4400",
    bgColor: "#fff2cc",
  });
  const heading: TextboxElement = textbox({
    id: "title",
    text: title,
    x: PAGE + bannerWidth + 28,
    y: PAGE,
    width: titleWidth,
    fontSize: 18,
    fontWeight: 700,
    color: GROUP_INK,
  });
  const noteY = PAGE + lineHeight(18) + 12;
  const note: TextboxElement = textbox({
    id: "summary",
    text: summary,
    x: PAGE,
    y: noteY,
    width: noteWidth,
    fontSize: 12,
    fontWeight: 400,
    color: NOTE_INK,
    wrap: true,
  });
  const legendY = noteY + noteHeight + 14;
  let x = PAGE;
  let rowY = legendY;
  let rowHeight = 0;
  const legendShapes: ShapeElement[] = [];
  for (const cell of legend) {
    if (x > PAGE && x + cell.width > PAGE + Math.max(width, noteWidth)) {
      rowY += rowHeight + GAP;
      x = PAGE;
      rowHeight = 0;
    }
    legendShapes.push(cell.place(x, rowY, cell.width, cell.height, ""));
    x += cell.width + GAP;
    rowHeight = Math.max(rowHeight, cell.height);
  }
  const placed = legendShapes.map((item) => {
    const { containerId: _container, ...rest } = item;
    return rest;
  });
  return {
    elements: [banner, heading, note, ...placed],
    bottom: rowY + rowHeight + 18,
  };
}

function shape(options: {
  id: string;
  containerId?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  ink: string;
  outlinePattern: NonNullable<ShapeElement["outlinePattern"]>;
  texts: ShapeElement["texts"];
}): ShapeElement {
  return {
    tag: "Shape",
    id: options.id,
    ...(options.containerId ? { containerId: options.containerId } : {}),
    shape: "rounded",
    x: options.x,
    y: options.y,
    width: options.width,
    height: options.height,
    color: options.ink,
    bgColor: options.fill,
    borderWidth: 1.5,
    outlinePattern: options.outlinePattern,
    texts: options.texts,
  };
}

function group(id: string, title: string, x: number, y: number, width: number, height: number): DiagramElement {
  return {
    tag: "Group",
    id,
    title: { text: title, fontSize: 14, fontWeight: 600, color: GROUP_INK },
    x,
    y,
    width,
    height,
    color: GROUP_STROKE,
    bgColor: GROUP_FILL,
    borderWidth: 1.5,
  };
}

function textbox(options: {
  id: string;
  containerId?: string;
  text: string;
  x: number;
  y: number;
  width: number;
  fontSize: number;
  fontWeight: number;
  color: string;
  bgColor?: string;
  hAlign?: "left" | "center" | "right";
  wrap?: boolean;
}): TextboxElement {
  return {
    tag: "Textbox",
    id: options.id,
    ...(options.containerId ? { containerId: options.containerId } : {}),
    text: options.text,
    x: options.x,
    y: options.y,
    width: options.width,
    fontSize: options.fontSize,
    fontWeight: options.fontWeight,
    color: options.color,
    ...(options.bgColor ? { bgColor: options.bgColor } : {}),
    ...(options.hAlign ? { hAlign: options.hAlign } : {}),
    ...(options.wrap ? { wrap: true } : {}),
  };
}

function laidOut(specs: LineSpec[], wrapAt: number): { width: number; height: number; texts: ShapeElement["texts"] } {
  const blocks = specs.map((spec) => ({
    spec,
    lines: wrapText(spec.text, spec.fontSize, spec.fontWeight, wrapAt).filter((line) => line.length > 0),
  }));
  const usable = blocks.filter((block) => block.lines.length > 0);
  let textWidth = 1;
  for (const block of usable)
    for (const line of block.lines)
      textWidth = Math.max(textWidth, measureText(line, block.spec.fontSize, block.spec.fontWeight));
  const textHeight = usable.reduce(
    (sum, block, index) => sum + block.lines.length * lineHeight(block.spec.fontSize) + (index > 0 ? 2 : 0),
    0,
  );
  return {
    width: Math.ceil(textWidth + 28),
    height: Math.ceil(Math.max(40, textHeight + 20)),
    texts: usable.map((block) => ({
      text: block.spec.text,
      fontSize: block.spec.fontSize,
      fontWeight: block.spec.fontWeight,
      color: block.spec.color,
      hAlign: "center" as const,
    })),
  };
}

function crosswalkCell(
  control: { id: string; mappings: { framework: string; requirement: string; name?: string }[] },
  framework: (typeof FRAMEWORKS)[number],
  names: Map<FrameworkId, string>,
  width: number,
): { width: number; height: number; texts: ShapeElement["texts"] } {
  const mapped = control.mappings.filter((mapping) => mapping.framework === framework.id);
  const ink = mapped.length ? framework.ink : GROUP_STROKE;
  const frameworkName = names.get(framework.id) ?? framework.name;
  const specs: LineSpec[] = mapped.length
    ? [
        {
          text: mapped.map((mapping) => mapping.requirement).join(", "),
          fontSize: 12,
          fontWeight: 700,
          color: ink,
        },
        ...mapped
          .map((mapping) => mapping.name)
          .filter((name): name is string => Boolean(name))
          .map((name) => ({ text: name, fontSize: 12, fontWeight: 400, color: ink })),
        { text: frameworkName, fontSize: 12, fontWeight: 400, color: ink },
      ]
    : [
        { text: "Not mapped", fontSize: 12, fontWeight: 700, color: ink },
        { text: frameworkName, fontSize: 12, fontWeight: 400, color: ink },
      ];
  return laidOut(specs, Math.max(40, width - 20));
}

function shift(elements: DiagramElement[], dx: number, dy: number): DiagramElement[] {
  return elements.map((element) => {
    if (element.tag === "Relationship" || element.tag === "Divider") return element;
    return { ...element, x: (element.x ?? 0) + dx, y: (element.y ?? 0) + dy };
  });
}

/**
 * The fixture name belongs only on a fictional file. A real export sets `owner`
 * itself. With neither, the diagram leaves `audit.owner` unset rather than
 * inventing an accountable party.
 */
function diagramOwner(file: { owner?: string; fictional?: boolean }): string | undefined {
  if (file.owner) return file.owner;
  if (file.fictional) return "Northwind Analytics GRC";
  return undefined;
}

function audit(asOf: string, sourceName: string | undefined, owner: string | undefined): Diagram["audit"] {
  return {
    classification: "internal",
    status: "draft",
    ...(owner ? { owner } : {}),
    lastVerified: asOf,
    ...(sourceName ? { sources: [sourceName] } : {}),
  };
}

function normalizeControl(control: z.infer<typeof CoverageControlSchema>): CoverageControl {
  const status = control.status === undefined ? undefined : normalizeToken(control.status);
  if (status !== undefined && !["OK", "NEEDS_WORK", "DEACTIVATED", "NOT_APPLICABLE", "N_A", "NA"].includes(status))
    throw new Error(
      `control ${control.id} has status ${JSON.stringify(control.status)}; expected OK, NEEDS_WORK, DEACTIVATED, or NOT_APPLICABLE`,
    );
  return {
    id: control.id,
    ...(control.externalId ? { externalId: control.externalId } : {}),
    name: control.name,
    section: control.section,
    ...(status ? { status } : {}),
    ...(control.deactivated ? { deactivated: true } : {}),
    tests: (control.tests ?? []).map((test) => ({
      id: test.id,
      name: test.name ?? test.id,
      status: test.status,
      ...(test.deactivated ? { deactivated: true } : {}),
    })),
    documents: (control.documents ?? []).map((document) => {
      const name = document.name ?? document.title;
      if (!name) throw new Error(`document ${document.id} on control ${control.id} needs a name or title`);
      const verified = document.verified ?? document.verifiedAt;
      return {
        id: document.id,
        name,
        ...(verified ? { verified } : {}),
        ...(document.deactivated ? { deactivated: true } : {}),
      };
    }),
  };
}

function isNotApplicable(control: CoverageControl): boolean {
  if (control.deactivated) return true;
  return control.status === "DEACTIVATED" || control.status === "NOT_APPLICABLE" || control.status === "N_A" || control.status === "NA";
}

function testKind(test: CoverageTest, controlId: string): "pass" | "fail" | "open" | "off" {
  if (test.deactivated) return "off";
  const status = normalizeToken(test.status);
  if (status === "DEACTIVATED") return "off";
  if (PASSING.has(status)) return "pass";
  if (FAILING.has(status)) return "fail";
  if (OPEN.has(status)) return "open";
  throw new Error(
    `control ${controlId} test ${test.id} has status ${JSON.stringify(test.status)}; expected OK, NEEDS_ATTENTION, FAIL, IN_PROGRESS, or DEACTIVATED`,
  );
}

function frameworkById(id: string): (typeof FRAMEWORKS)[number] {
  const found = FRAMEWORKS.find((framework) => framework.id === id);
  if (!found)
    throw new Error(
      `unknown framework ${JSON.stringify(id)}; expected soc2, iso27001, or nist80053 (SOC 2, ISO 27001, NIST 800-53)`,
    );
  return found;
}

function normalizeToken(value: string): string {
  return value.trim().toUpperCase().replace(/[\s/-]+/g, "_");
}

function realDay(value: string, what: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${what} must be YYYY-MM-DD, got ${JSON.stringify(value)}`);
  const [year, month, day] = value.split("-").map(Number);
  const date = new Date(Date.UTC(year!, (month ?? 1) - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== (month ?? 1) - 1 || date.getUTCDate() !== day)
    throw new Error(`${what} is not a real date: ${value}`);
  return value;
}

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
}

/** First id keeps the base. A later twin gets `-2`, then `-3`, so two section titles that slug the same way still check clean. */
function uniqueIds(bases: string[]): string[] {
  const used = new Set<string>();
  return bases.map((base) => {
    let id = base;
    let n = 2;
    while (used.has(id)) {
      id = `${base}-${n}`;
      n += 1;
    }
    used.add(id);
    return id;
  });
}

function slug(value: string): string {
  const cleaned = value.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  if (!cleaned) throw new Error(`cannot make an id from ${JSON.stringify(value)}`);
  return cleaned;
}

function assertUnique(ids: string[], what: string): void {
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) throw new Error(`duplicate ${what} ${JSON.stringify(id)}`);
    seen.add(id);
  }
}

function groupBy<T>(items: T[], key: (item: T) => string): [string, T[]][] {
  const order: string[] = [];
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const name = key(item);
    const existing = groups.get(name);
    if (existing) existing.push(item);
    else {
      order.push(name);
      groups.set(name, [item]);
    }
  }
  return order.map((name) => [name, groups.get(name)!]);
}

function parseFile<T>(schema: z.ZodType<T>, input: unknown, what: string): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    const details = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new Error(`${what} is not usable: ${details}`);
  }
  return result.data;
}
