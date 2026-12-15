import { lineHeight, measureText, wrapText } from "./fonts.js";
import type { Diagram, DiagramElement, ShapeElement, TextboxElement } from "./schema.js";

/**
 * A likelihood-by-impact heatmap from a risk register export shaped like
 * Vanta's risk scenarios.
 *
 * Fetch the file before rendering. Do not pass a token.
 * - Vanta MCP `listRiskScenarios` (leave archived out unless they were asked
 *   for). The result's scenarios already carry owner, treatment, and linked
 *   controls. Save that JSON.
 * - Or the public REST list `GET /v1/risk-scenarios` (follow `pageInfo`) and,
 *   for each scenario, `GET /v1/risk-scenarios/{riskId}/controls`. Merge each
 *   control list onto its scenario as `controls` (`controlId`, `controlType`).
 *   `controlType` `TREATMENT_PLAN` is the treatment plan. `EXISTING` is a
 *   control already in place.
 *
 * Inherent scores are `likelihood` and `impact` (1-5, or 1-3). Residual scores
 * are `residualLikelihood` and `residualImpact`. A null pair is not scored.
 */

export class RiskHeatmapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RiskHeatmapError";
  }
}

export type HeatmapScale = 3 | 5;

export interface RiskHeatmapOptions {
  /** Overrides the title. Default: the file's title, else "Risk heatmap". */
  title?: string;
  /** 3 draws a 3x3 grid, 5 a 5x5. Default: 3 when every score is 1-3, else 5. */
  scale?: HeatmapScale;
  /** Draw scenarios with `isArchived` or `archivedAt` set. Default: leave them off. */
  includeArchived?: boolean;
}

export interface ScorePair {
  likelihood: number;
  impact: number;
}

export interface HeatmapRisk {
  /** Stable id from `riskId`, else `id`, else `customId`. */
  id: string;
  /** Readable id. `customId` when the export has one, else `id`. */
  displayId: string;
  /** Vanta's `description`, which the product shows as the title. */
  title: string;
  owner: string;
  treatment: string;
  /** Linked controls, treatment-plan controls first. */
  controls: string[];
  inherent: ScorePair | null;
  residual: ScorePair | null;
  archived: boolean;
  /** Legend number. Unscored and omitted archived scenarios have none. */
  number: number | null;
}

export interface RiskRegister {
  risks: HeatmapRisk[];
  /** Scenarios left off because they are archived. */
  omittedArchived: number;
  scale: HeatmapScale;
  /**
   * True when a 5-point register was drawn on a 3x3: 1-2 become 1, 3 becomes 2,
   * and 4-5 become 3. The legend still shows the original scores.
   */
  folded: boolean;
  title?: string;
}

type SeverityId = "low" | "medium" | "high" | "critical";

interface SeverityStyle {
  id: SeverityId;
  label: string;
  /** Inclusive product range this band covers, for the key. */
  range: string;
  fill: string;
  text: string;
  line: string;
  borderWidth: number;
}

/** Words, score ranges, and border weights carry the severity. Color repeats it. */
const SEVERITY: Record<SeverityId, SeverityStyle> = {
  low: {
    id: "low",
    label: "Low",
    range: "",
    fill: "#E5F6EB",
    text: "#0E5C32",
    line: "#0E5C32",
    borderWidth: 1.5,
  },
  medium: {
    id: "medium",
    label: "Medium",
    range: "",
    fill: "#FFF3C4",
    text: "#6A4B00",
    line: "#6A4B00",
    borderWidth: 1.75,
  },
  high: {
    id: "high",
    label: "High",
    range: "",
    fill: "#FDE3CC",
    text: "#8A3400",
    line: "#8A3400",
    borderWidth: 2.5,
  },
  critical: {
    id: "critical",
    label: "Critical",
    range: "",
    fill: "#F8D0D0",
    text: "#7A1515",
    line: "#7A1515",
    borderWidth: 3.5,
  },
};

const INK = "#1A2332";
const PAPER = "#FFFFFF";
const MUTED = "#3D4A5C";
const PAD = 28;
const BLOCK_GAP = 14;
const CELL_PAD = 8;
const HEADER = 22;
const MARKER_GAP = 8;
/** Gap between heatmap columns. Movement runs in the row channels, not these. */
const COL_GUTTER = 12;
/** Parallel movement lines stay this far apart, clear of the 10px overlap allowance. */
const LANE = 8;
const CHANNEL_PAD = 6;
const FONT = 12;
const FONT_BOLD = 700;

const TREATMENTS: Record<string, string> = {
  mitigate: "Mitigate",
  transfer: "Transfer",
  avoid: "Avoid",
  accept: "Accept",
  "no treatment type": "None",
};

interface Marker {
  id: string;
  /** Slug of the risk, shared by its inherent and residual markers. */
  riskSlug: string;
  number: number;
  kind: "inherent" | "residual" | "both";
  /** Displayed axis values, after a 5-to-3 fold. */
  likelihood: number;
  impact: number;
}

interface LaidMarker extends Marker {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface CellBox {
  likelihood: number;
  impact: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringField(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return undefined;
}

function parseScaleOption(value: unknown): HeatmapScale | undefined {
  if (value === undefined || value === null || value === "") return undefined;
  if (value === 3 || value === "3") return 3;
  if (value === 5 || value === "5") return 5;
  throw new RiskHeatmapError(`scale must be 3 or 5 (got ${JSON.stringify(value)})`);
}

function looksLikeScenario(record: Record<string, unknown>): boolean {
  return (
    typeof record.description === "string" ||
    "likelihood" in record ||
    "impact" in record ||
    "residualLikelihood" in record ||
    "residualImpact" in record ||
    "riskId" in record
  );
}

function scenarioItems(input: unknown): { items: unknown[]; title?: string; scale?: HeatmapScale } {
  if (Array.isArray(input)) return { items: input };
  if (!isRecord(input))
    throw new RiskHeatmapError(
      "a risk heatmap reads a JSON array of risk scenarios, or a Vanta list response with results.data",
    );
  if (Array.isArray(input.elements) && !looksLikeScenario(input))
    throw new RiskHeatmapError(
      "this looks like a diagram-kit file. risk-heatmap reads a Vanta risk scenario export, then writes a diagram",
    );
  const title = typeof input.title === "string" && input.title.trim() ? input.title.trim() : undefined;
  const scale = parseScaleOption(input.scale);
  const results = isRecord(input.results) ? input.results : undefined;
  const nested = [results?.data, input.data, input.scenarios, input.riskScenarios].find(Array.isArray);
  if (nested) return { items: nested, title, scale };
  if (looksLikeScenario(input)) return { items: [input], title, scale };
  throw new RiskHeatmapError(
    "no risk scenarios in this file. Pass a Vanta list response (results.data), an array of scenarios, or one scenario object",
  );
}

function controlMap(input: unknown): Map<string, unknown[]> {
  const map = new Map<string, unknown[]>();
  if (!isRecord(input) || !isRecord(input.controls)) return map;
  for (const [key, value] of Object.entries(input.controls)) {
    if (Array.isArray(value)) map.set(key, value);
  }
  return map;
}

function scoreValue(value: unknown, risk: string, field: string): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value) : Number.NaN;
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 5)
    throw new RiskHeatmapError(
      `${risk}: ${field} must be an integer from 1 to 5, or null when it is not scored (got ${JSON.stringify(value)})`,
    );
  return parsed;
}

function pairFrom(record: Record<string, unknown>, risk: string, likelihoodKey: string, impactKey: string): ScorePair | null {
  const likelihood = scoreValue(record[likelihoodKey], risk, likelihoodKey);
  const impact = scoreValue(record[impactKey], risk, impactKey);
  if (likelihood === null && impact === null) return null;
  if (likelihood === null || impact === null)
    throw new RiskHeatmapError(
      `${risk}: ${likelihoodKey} and ${impactKey} must both be set, or both be null`,
    );
  return { likelihood, impact };
}

function nestedPair(record: Record<string, unknown>, risk: string, key: string): ScorePair | null {
  const nested = record[key];
  if (nested === undefined || nested === null) return null;
  if (!isRecord(nested))
    throw new RiskHeatmapError(`${risk}: ${key} must be an object with likelihood and impact`);
  return pairFrom(nested, risk, "likelihood", "impact");
}

function inherentOf(record: Record<string, unknown>, risk: string): ScorePair | null {
  return pairFrom(record, risk, "likelihood", "impact") ?? nestedPair(record, risk, "inherent");
}

function residualOf(record: Record<string, unknown>, risk: string): ScorePair | null {
  return (
    pairFrom(record, risk, "residualLikelihood", "residualImpact") ??
    nestedPair(record, risk, "residual") ??
    nestedPair(record, risk, "current") ??
    pairFrom(record, risk, "currentLikelihood", "currentImpact")
  );
}

function ownerOf(value: unknown): string {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (isRecord(value)) {
    const named = stringField(value, ["displayName", "fullName", "name", "email"]);
    if (named) return named;
  }
  return "Unassigned";
}

function treatmentOf(record: Record<string, unknown>): string {
  const raw = stringField(record, ["treatment", "treatmentType"]);
  if (!raw) return "None";
  return TREATMENTS[raw.toLowerCase()] ?? raw;
}

function controlEntries(record: Record<string, unknown>, extra: unknown[] | undefined): string[] {
  const items = [
    ...(Array.isArray(record.controls) ? record.controls : []),
    ...(Array.isArray(record.linkedControls) ? record.linkedControls : []),
    ...(extra ?? []),
  ];
  const seen = new Set<string>();
  const ranked: { id: string; plan: boolean }[] = [];
  for (const item of items) {
    const parsed = controlEntry(item);
    if (!parsed || seen.has(parsed.id)) continue;
    seen.add(parsed.id);
    ranked.push(parsed);
  }
  ranked.sort((a, b) => Number(b.plan) - Number(a.plan) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return ranked.map((entry) => entry.id);
}

function controlEntry(item: unknown): { id: string; plan: boolean } | null {
  if (typeof item === "string" && item.trim()) return { id: item.trim(), plan: false };
  if (!isRecord(item)) return null;
  const id = stringField(item, ["controlId", "shorthand", "externalId", "name", "id"]);
  if (!id) return null;
  // Omitted controlType is an existing control. TREATMENT_PLAN is the treatment.
  const type = (stringField(item, ["controlType", "type"]) ?? "").toUpperCase().replaceAll("-", "_");
  return { id, plan: type === "TREATMENT_PLAN" || type === "TREATMENT" };
}

function archivedOf(record: Record<string, unknown>): boolean {
  if (record.isArchived === true) return true;
  return typeof record.archivedAt === "string" && record.archivedAt.trim() !== "";
}

function slug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return cleaned || "risk";
}

/** Reads a Vanta-shaped export into the risks the heatmap draws. */
export function parseRiskRegister(input: unknown, options: RiskHeatmapOptions = {}): RiskRegister {
  const { items, title, scale: fileScale } = scenarioItems(input);
  const controls = controlMap(input);
  const scaleOption = options.scale ?? fileScale;
  const risks: HeatmapRisk[] = [];
  const seen = new Set<string>();
  for (const item of items) {
    if (!isRecord(item)) throw new RiskHeatmapError("each risk scenario must be a JSON object");
    const id = stringField(item, ["riskId", "id", "customId"]);
    if (!id) throw new RiskHeatmapError("a risk scenario has no riskId, customId, or id");
    if (seen.has(id)) throw new RiskHeatmapError(`duplicate risk id "${id}"`);
    seen.add(id);
    const displayId = stringField(item, ["customId", "riskId", "id"]) ?? id;
    const linked = [
      ...(controls.get(id) ?? []),
      ...(displayId !== id ? (controls.get(displayId) ?? []) : []),
    ];
    risks.push({
      id,
      displayId,
      title: stringField(item, ["description"]) ?? displayId,
      owner: ownerOf(item.owner),
      treatment: treatmentOf(item),
      controls: controlEntries(item, linked),
      inherent: inherentOf(item, id),
      residual: residualOf(item, id),
      archived: archivedOf(item),
      number: null,
    });
  }
  const drawn = risks.filter((risk) => options.includeArchived || !risk.archived);
  const omittedArchived = risks.length - drawn.length;
  const present = drawn.flatMap((risk) => [risk.inherent, risk.residual]).filter((pair): pair is ScorePair => pair !== null);
  const fivePoint = present.some((pair) => pair.likelihood > 3 || pair.impact > 3);
  const scale = scaleOption ?? (fivePoint || present.length === 0 ? 5 : 3);
  if (scale === 5 && present.some((pair) => pair.likelihood > 5 || pair.impact > 5))
    throw new RiskHeatmapError("a 5x5 heatmap only places scores from 1 to 5");
  const folded = scale === 3 && fivePoint;
  let number = 1;
  for (const risk of drawn) {
    if (risk.inherent || risk.residual) risk.number = number++;
  }
  return {
    risks: options.includeArchived ? risks : drawn,
    omittedArchived,
    scale,
    folded,
    ...(options.title || title ? { title: options.title ?? title } : {}),
  };
}

function foldScore(score: number, folded: boolean): number {
  if (!folded) return score;
  if (score <= 2) return 1;
  if (score === 3) return 2;
  return 3;
}

function displayPair(pair: ScorePair | null, folded: boolean): ScorePair | null {
  if (!pair) return null;
  return { likelihood: foldScore(pair.likelihood, folded), impact: foldScore(pair.impact, folded) };
}

function samePair(a: ScorePair, b: ScorePair): boolean {
  return a.likelihood === b.likelihood && a.impact === b.impact;
}

function productBand(scale: HeatmapScale, product: number): SeverityStyle {
  if (scale === 3) {
    if (product <= 2) return { ...SEVERITY.low, range: "1-2" };
    if (product <= 4) return { ...SEVERITY.medium, range: "3-4" };
    return { ...SEVERITY.high, range: "6-9" };
  }
  if (product <= 4) return { ...SEVERITY.low, range: "1-4" };
  if (product <= 9) return { ...SEVERITY.medium, range: "5-9" };
  if (product <= 16) return { ...SEVERITY.high, range: "10-16" };
  return { ...SEVERITY.critical, range: "17-25" };
}

function cellSeverity(scale: HeatmapScale, likelihood: number, impact: number): SeverityStyle {
  return productBand(scale, likelihood * impact);
}

function bandsFor(scale: HeatmapScale): SeverityStyle[] {
  const products = scale === 3 ? [1, 3, 6] : [1, 5, 10, 17];
  return products.map((product) => productBand(scale, product));
}

function scoreText(pair: ScorePair | null): string {
  return pair ? `${pair.likelihood} x ${pair.impact}` : "not scored";
}

function movementText(risk: HeatmapRisk): string {
  if (risk.inherent && risk.residual) {
    return samePair(risk.inherent, risk.residual)
      ? "unchanged"
      : `${scoreText(risk.inherent)} to ${scoreText(risk.residual)}`;
  }
  if (risk.inherent) return "inherent only";
  if (risk.residual) return "residual only";
  return "not scored";
}

function markerSize(label: string): { width: number; height: number } {
  const textWidth = measureText(label, FONT, FONT_BOLD);
  const textHeight = lineHeight(FONT);
  // Same fit the shape measurer uses for an oval, plus a pixel so rounding cannot overflow.
  return {
    width: Math.ceil((textWidth + 28) / 0.78) + 1,
    height: Math.ceil(Math.max(40, (textHeight + 18) / 0.8)) + 1,
  };
}

function slugsFor(risks: readonly HeatmapRisk[]): Map<string, string> {
  const used = new Set<string>();
  const map = new Map<string, string>();
  for (const risk of risks) {
    const base = slug(risk.id);
    let candidate = base;
    let suffix = 2;
    while (used.has(candidate)) candidate = `${base}-${suffix++}`;
    used.add(candidate);
    map.set(risk.id, candidate);
  }
  return map;
}

function markersOf(register: RiskRegister, slugs: ReadonlyMap<string, string>): Marker[] {
  const markers: Marker[] = [];
  for (const risk of register.risks) {
    if (risk.number === null) continue;
    const inherent = displayPair(risk.inherent, register.folded);
    const residual = displayPair(risk.residual, register.folded);
    const id = slugs.get(risk.id) ?? slug(risk.id);
    if (inherent && residual && samePair(inherent, residual)) {
      markers.push({
        id: `${id}-score`,
        riskSlug: id,
        number: risk.number,
        kind: "both",
        likelihood: inherent.likelihood,
        impact: inherent.impact,
      });
      continue;
    }
    if (inherent)
      markers.push({
        id: `${id}-inherent`,
        riskSlug: id,
        number: risk.number,
        kind: "inherent",
        likelihood: inherent.likelihood,
        impact: inherent.impact,
      });
    if (residual)
      markers.push({
        id: `${id}-residual`,
        riskSlug: id,
        number: risk.number,
        kind: "residual",
        likelihood: residual.likelihood,
        impact: residual.impact,
      });
  }
  return markers;
}

interface MoveRoute {
  id: string;
  from: string;
  to: string;
  points: { x: number; y: number }[];
}

interface Grid {
  cells: CellBox[];
  markers: LaidMarker[];
  markerWidth: number;
  markerHeight: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  labelWidth: number;
  routes: MoveRoute[];
}

interface PlannedMove {
  id: string;
  from: Marker;
  to: Marker;
}

function channelHeight(lanes: number): number {
  return CHANNEL_PAD * 2 + Math.max(lanes, 1) * LANE;
}

function plannedMoves(markers: readonly Marker[]): PlannedMove[] {
  const inherent = new Map<string, Marker>();
  const residual = new Map<string, Marker>();
  for (const marker of markers) {
    if (marker.kind === "inherent") inherent.set(marker.riskSlug, marker);
    if (marker.kind === "residual") residual.set(marker.riskSlug, marker);
  }
  const moves: PlannedMove[] = [];
  for (const [riskSlug, from] of inherent) {
    const to = residual.get(riskSlug);
    if (!to) continue;
    moves.push({ id: `move-${riskSlug}`, from, to });
  }
  moves.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return moves;
}

/**
 * Markers share a cell in one row, so each can drop straight into the channel
 * under that row. The auto router cannot: the circles and the severity word
 * fill the cell, and several arrows want the same gap. Each arrow keeps its
 * own lane in those channels and, when the score changes row, a lane in the
 * bus to the right of the grid.
 */
function buildGrid(
  register: RiskRegister,
  originX: number,
  originY: number,
  slugs: ReadonlyMap<string, string>,
): Grid {
  const markers = markersOf(register, slugs);
  const widest = markers.reduce((max, marker) => Math.max(max, marker.number), 1);
  const size = markerSize(String(widest));
  const byCell = new Map<string, Marker[]>();
  for (const marker of markers) {
    const key = `${marker.likelihood}:${marker.impact}`;
    const list = byCell.get(key) ?? [];
    list.push(marker);
    byCell.set(key, list);
  }
  let maxColumns = 1;
  let widestLabel = 0;
  for (let likelihood = 1; likelihood <= register.scale; likelihood++) {
    for (let impact = 1; impact <= register.scale; impact++) {
      const count = byCell.get(`${likelihood}:${impact}`)?.length ?? 0;
      maxColumns = Math.max(maxColumns, count);
      const severity = cellSeverity(register.scale, likelihood, impact);
      widestLabel = Math.max(
        widestLabel,
        measureText(`${severity.label} ${likelihood * impact}`, FONT, FONT_BOLD),
      );
    }
  }
  const innerWidth = maxColumns * size.width + Math.max(0, maxColumns - 1) * MARKER_GAP;
  const cellWidth = Math.max(widestLabel + 16, innerWidth + CELL_PAD * 2);
  const cellHeight = HEADER + 4 + size.height + CELL_PAD;
  const labelWidth = Math.max(88, measureText("Likelihood", FONT, FONT_BOLD) + 8);
  const gridLeft = originX + labelWidth + 28;
  const gridTop = originY + lineHeight(FONT) + 8 + lineHeight(FONT) + 6;

  const moves = plannedMoves(markers);
  const channelUsers = (likelihood: number): string[] =>
    moves
      .filter((move) => move.from.likelihood === likelihood || move.to.likelihood === likelihood)
      .map((move) => move.id)
      .sort();
  const between = Math.max(
    1,
    ...Array.from({ length: Math.max(0, register.scale - 1) }, (_, index) => channelUsers(register.scale - index).length),
  );
  const betweenHeight = channelHeight(between);
  const bottomHeight = channelHeight(channelUsers(1).length);
  const rowTop = new Map<number, number>();
  const channelTop = new Map<number, number>();
  let cursor = gridTop;
  for (let likelihood = register.scale as number; likelihood >= 1; likelihood--) {
    rowTop.set(likelihood, cursor);
    cursor += cellHeight;
    channelTop.set(likelihood, cursor);
    cursor += likelihood === 1 ? bottomHeight : betweenHeight;
  }

  const cells: CellBox[] = [];
  const laid: LaidMarker[] = [];
  for (let likelihood = register.scale as number; likelihood >= 1; likelihood--) {
    for (let impact = 1; impact <= register.scale; impact++) {
      const cell: CellBox = {
        likelihood,
        impact,
        x: gridLeft + (impact - 1) * (cellWidth + COL_GUTTER),
        y: rowTop.get(likelihood)!,
        width: cellWidth,
        height: cellHeight,
      };
      cells.push(cell);
      const occupants = (byCell.get(`${likelihood}:${impact}`) ?? []).slice().sort((a, b) => a.number - b.number);
      const blockWidth = occupants.length * size.width + Math.max(0, occupants.length - 1) * MARKER_GAP;
      const left = cell.x + (cell.width - blockWidth) / 2;
      const top = cell.y + HEADER + 4;
      occupants.forEach((marker, index) => {
        laid.push({
          ...marker,
          x: left + index * (size.width + MARKER_GAP),
          y: top,
          width: size.width,
          height: size.height,
        });
      });
    }
  }

  const byId = new Map(laid.map((marker) => [marker.id, marker]));
  const crossRow = moves.filter((move) => move.from.likelihood !== move.to.likelihood).map((move) => move.id);
  const gridRight = gridLeft + register.scale * cellWidth + (register.scale - 1) * COL_GUTTER;
  const busWidth = crossRow.length === 0 ? 0 : CHANNEL_PAD * 2 + crossRow.length * LANE;
  const laneY = (likelihood: number, lane: number): number =>
    channelTop.get(likelihood)! + CHANNEL_PAD + lane * LANE + LANE / 2;
  const routes: MoveRoute[] = moves.map((move) => {
    const from = byId.get(move.from.id)!;
    const to = byId.get(move.to.id)!;
    const fromX = from.x + from.width / 2;
    const toX = to.x + to.width / 2;
    const fromY = from.y + from.height;
    const toY = to.y + to.height;
    const y1 = laneY(from.likelihood, channelUsers(from.likelihood).indexOf(move.id));
    const y2 = laneY(to.likelihood, channelUsers(to.likelihood).indexOf(move.id));
    if (from.likelihood === to.likelihood) {
      return {
        id: move.id,
        from: from.id,
        to: to.id,
        points: [
          { x: fromX, y: fromY },
          { x: fromX, y: y1 },
          { x: toX, y: y1 },
          { x: toX, y: toY },
        ],
      };
    }
    const busX = gridRight + CHANNEL_PAD + crossRow.indexOf(move.id) * LANE + LANE / 2;
    return {
      id: move.id,
      from: from.id,
      to: to.id,
      points: [
        { x: fromX, y: fromY },
        { x: fromX, y: y1 },
        { x: busX, y: y1 },
        { x: busX, y: y2 },
        { x: toX, y: y2 },
        { x: toX, y: toY },
      ],
    };
  });

  return {
    cells,
    markers: laid,
    markerWidth: size.width,
    markerHeight: size.height,
    originX,
    originY,
    width: gridRight + busWidth - originX,
    height: cursor - originY,
    labelWidth,
    routes,
  };
}

function textbox(
  id: string,
  x: number,
  y: number,
  text: string,
  extras: Partial<TextboxElement> = {},
): TextboxElement {
  return {
    tag: "Textbox",
    id,
    x,
    y,
    text,
    fontSize: FONT,
    color: INK,
    ...extras,
  };
}

function fitLine(text: string, width: number, weight = 400): string {
  if (measureText(text, FONT, weight) <= width) return text;
  let kept = text;
  while (kept.length > 1 && measureText(`${kept}...`, FONT, weight) > width) kept = kept.slice(0, -1);
  return `${kept}...`;
}

interface LegendColumn {
  key: string;
  title: string;
  width: number;
  minWidth: number;
  maxWidth: number;
  weight?: number;
}

const LEGEND_COL_GAP = 10;
const LEGEND_COL_PAD = 12;
const LEGEND_BASE_BUDGET = 1150;

const LEGEND_COLUMNS: readonly LegendColumn[] = [
  { key: "number", title: "#", width: 32, minWidth: 26, maxWidth: 44, weight: FONT_BOLD },
  { key: "id", title: "ID", width: 72, minWidth: 56, maxWidth: 180 },
  { key: "title", title: "Risk", width: 290, minWidth: 160, maxWidth: 380 },
  { key: "owner", title: "Owner", width: 168, minWidth: 96, maxWidth: 220 },
  { key: "treatment", title: "Treatment", width: 84, minWidth: 68, maxWidth: 110 },
  { key: "controls", title: "Controls", width: 150, minWidth: 64, maxWidth: 200 },
  { key: "inherent", title: "Inherent", width: 78, minWidth: 58, maxWidth: 96 },
  { key: "residual", title: "Residual", width: 78, minWidth: 58, maxWidth: 96 },
  { key: "movement", title: "Movement", width: 118, minWidth: 72, maxWidth: 140 },
];

function legendWidth(columns: readonly { width: number }[]): number {
  return columns.reduce((sum, column) => sum + column.width, 0) + (columns.length - 1) * LEGEND_COL_GAP;
}

function sizeLegendColumns(rows: readonly Record<string, string>[], gridWidth: number): LegendColumn[] {
  const budget = Math.max(gridWidth, LEGEND_BASE_BUDGET);
  const gaps = (LEGEND_COLUMNS.length - 1) * LEGEND_COL_GAP;
  const needed = LEGEND_COLUMNS.map((column) => {
    const header = measureText(column.title, FONT, FONT_BOLD);
    const weight = column.weight ?? 400;
    let widest = header;
    for (const row of rows) widest = Math.max(widest, measureText(row[column.key] ?? "", FONT, weight));
    const min = Math.max(column.minWidth, Math.ceil(header) + LEGEND_COL_PAD);
    return { column, min, want: Math.max(min, Math.ceil(widest) + LEGEND_COL_PAD) };
  });

  const sized = needed.map(({ column, min, want }) => ({
    ...column,
    minWidth: min,
    width: Math.min(column.maxWidth, want),
  }));

  // If the grid is wider than the initial capped table, let overflowing columns expand into the spare width.
  const spare = budget - legendWidth(sized);
  if (spare > 0) {
    let left = spare;
    // Give shorter identifier/metadata columns full room before prose descriptions.
    const order = ["id", "treatment", "inherent", "residual", "movement", "owner", "controls", "title", "number"];
    for (const key of order) {
      if (left <= 0) break;
      const idx = sized.findIndex((column) => column.key === key);
      if (idx < 0) continue;
      const deficit = needed[idx]!.want - sized[idx]!.width;
      if (deficit <= 0) continue;
      const grant = Math.min(deficit, left);
      sized[idx]!.width += grant;
      left -= grant;
    }
  }

  // If still wider than budget, shrink columns proportionally down toward their header-safe minimums.
  let excess = legendWidth(sized) - budget;
  if (excess > 0) {
    const reducible = sized.reduce((sum, column) => sum + Math.max(0, column.width - column.minWidth), 0);
    if (reducible > 0) {
      const targetContent = budget - gaps;
      for (const column of sized) {
        const slack = Math.max(0, column.width - column.minWidth);
        const cut = Math.min(slack, Math.ceil((slack / reducible) * excess));
        column.width -= cut;
      }
      excess = sized.reduce((sum, column) => sum + column.width, 0) - targetContent;
      for (const column of [...sized].sort((a, b) => (b.width - b.minWidth) - (a.width - a.minWidth))) {
        if (excess <= 0) break;
        const cut = Math.min(excess, Math.max(0, column.width - column.minWidth));
        column.width -= cut;
        excess -= cut;
      }
    }
  }

  return sized;
}

function legendRow(risk: HeatmapRisk): Record<string, string> {
  return {
    number: String(risk.number ?? ""),
    id: risk.displayId,
    title: risk.title,
    owner: risk.owner,
    treatment: risk.treatment,
    controls: risk.controls.length ? risk.controls.join(", ") : "none",
    inherent: scoreText(risk.inherent),
    residual: scoreText(risk.residual),
    movement: movementText(risk),
  };
}

function rowHeight(
  columns: readonly LegendColumn[],
  values: Record<string, string>,
  weightFor: (column: LegendColumn) => number,
): number {
  let lines = 1;
  for (const column of columns) {
    const weight = weightFor(column);
    const fitted = wrapText(fitLine(values[column.key] ?? "", column.width, weight), FONT, weight, column.width);
    lines = Math.max(lines, fitted.length);
  }
  return lines * lineHeight(FONT) + 6;
}

function readingNote(register: RiskRegister): string {
  const fold = register.folded
    ? " Scores of 4 and 5 are drawn in the high column and row of this 3x3. The legend keeps the original 1-5 scores."
    : "";
  const archived =
    register.omittedArchived > 0
      ? ` ${register.omittedArchived} archived scenario${register.omittedArchived === 1 ? "" : "s"} omitted.`
      : "";
  return (
    "Likelihood increases up the grid and impact increases to the right. " +
    "Each cell is named with a severity word and its score (likelihood times impact), and a heavier border marks a higher band, so the color is not the only cue. " +
    "An open circle is the inherent score, a filled circle is the residual score, and an arrow is the move from inherent to residual. " +
    "The number on a circle matches the legend." +
    fold +
    archived
  );
}

/** Builds a fixed-layout diagram for a parsed register. */
export function riskHeatmapDiagram(register: RiskRegister): Diagram {
  const numbered = register.risks.filter((risk) => risk.number !== null);
  const unscored = register.risks.filter((risk) => risk.number === null);
  const slugs = slugsFor(register.risks);
  const gridProbe = buildGrid(register, 0, 0, slugs);
  const rows = numbered.map((risk) => legendRow(risk));
  const legendColumns = sizeLegendColumns(rows, gridProbe.width);
  const tableWidth = legendWidth(legendColumns);
  const width = Math.max(gridProbe.width, tableWidth, 720) + PAD * 2;
  const note = readingNote(register);
  const noteLines = wrapText(note, FONT, 400, width - PAD * 2);

  let y = PAD;
  const elements: DiagramElement[] = [];
  elements.push(
    textbox("classification", PAD, y, "INTERNAL · DRAFT", {
      fontSize: 14,
      fontWeight: FONT_BOLD,
      color: "#5c4400",
      bgColor: "#fff2cc",
    }),
  );
  y += lineHeight(14) + BLOCK_GAP;
  const title = register.title ?? "Risk heatmap";
  elements.push(
    textbox("title", PAD, y, title, { fontSize: 20, fontWeight: FONT_BOLD, color: INK }),
  );
  y += lineHeight(20) + 8;
  elements.push(
    textbox("reading", PAD, y, note, { width: width - PAD * 2, wrap: true, color: MUTED }),
  );
  y += noteLines.length * lineHeight(FONT) + BLOCK_GAP;

  const bands = bandsFor(register.scale);
  let chipX = PAD;
  for (const band of bands) {
    const label = `${band.label} (${band.range})`;
    const chipWidth = Math.ceil(measureText(label, FONT, FONT_BOLD) + 28) + 2;
    const chip: ShapeElement = {
      tag: "Shape",
      id: `key-${band.id}`,
      shape: "rounded",
      x: chipX,
      y,
      width: chipWidth,
      height: 42,
      text: label,
      bgColor: band.fill,
      color: band.line,
      borderWidth: band.borderWidth,
      fontSize: FONT,
      fontWeight: FONT_BOLD,
    };
    elements.push({ ...chip, texts: [{ text: label, color: band.text, fontSize: FONT, fontWeight: FONT_BOLD }] });
    chipX += chipWidth + 12;
  }
  y += 42 + BLOCK_GAP;

  const grid = buildGrid(register, PAD, y, slugs);
  elements.push(
    textbox("axis-impact", grid.cells[0]!.x, y, "Impact", {
      fontWeight: FONT_BOLD,
      width: grid.cells[grid.cells.length - 1]!.x + grid.cells[0]!.width - grid.cells[0]!.x,
      hAlign: "center",
    }),
  );
  const numberY = y + lineHeight(FONT) + 4;
  for (const cell of grid.cells) {
    if (cell.likelihood !== register.scale) continue;
    elements.push(
      textbox(`col-${cell.impact}`, cell.x, numberY, String(cell.impact), {
        width: cell.width,
        hAlign: "center",
        fontWeight: FONT_BOLD,
        color: MUTED,
      }),
    );
  }
  const likelihoodLabel = "Likelihood";
  elements.push(
    textbox("axis-likelihood", PAD, grid.cells[0]!.y + grid.height / 2 - lineHeight(FONT), likelihoodLabel, {
      width: grid.labelWidth,
      fontWeight: FONT_BOLD,
      color: INK,
    }),
  );
  for (const cell of grid.cells) {
    if (cell.impact !== 1) continue;
    elements.push(
      textbox(`row-${cell.likelihood}`, PAD + grid.labelWidth, cell.y + cell.height / 2 - lineHeight(FONT) / 2, String(cell.likelihood), {
        width: 24,
        hAlign: "right",
        fontWeight: FONT_BOLD,
        color: MUTED,
      }),
    );
  }

  for (const cell of grid.cells) {
    const severity = cellSeverity(register.scale, cell.likelihood, cell.impact);
    const product = cell.likelihood * cell.impact;
    elements.push({
      tag: "Group",
      id: `cell-${cell.likelihood}-${cell.impact}`,
      x: cell.x,
      y: cell.y,
      width: cell.width,
      height: cell.height,
      bgColor: severity.fill,
      color: severity.line,
      borderWidth: severity.borderWidth,
    });
    elements.push(
      textbox(`cell-label-${cell.likelihood}-${cell.impact}`, cell.x, cell.y + 3, `${severity.label} ${product}`, {
        width: cell.width,
        hAlign: "center",
        fontWeight: FONT_BOLD,
        color: severity.text,
        containerId: `cell-${cell.likelihood}-${cell.impact}`,
      }),
    );
  }

  for (const marker of grid.markers) {
    const open = marker.kind === "inherent";
    elements.push({
      tag: "Shape",
      id: marker.id,
      shape: "oval",
      x: marker.x,
      y: marker.y,
      width: marker.width,
      height: marker.height,
      text: String(marker.number),
      bgColor: open ? PAPER : INK,
      color: INK,
      borderWidth: open ? 2 : 1.5,
      fontSize: FONT,
      fontWeight: FONT_BOLD,
      containerId: `cell-${marker.likelihood}-${marker.impact}`,
      texts: [
        {
          text: String(marker.number),
          color: open ? INK : PAPER,
          fontSize: FONT,
          fontWeight: FONT_BOLD,
        },
      ],
    });
  }

  for (const route of grid.routes) {
    elements.push({
      tag: "Relationship",
      id: route.id,
      from: route.from,
      to: route.to,
      points: route.points,
      color: INK,
      lineWidth: 1.5,
      endArrowhead: "triangle",
    });
  }

  y = grid.originY + grid.height + BLOCK_GAP;
  elements.push(textbox("legend-title", PAD, y, "Legend", { fontSize: 14, fontWeight: FONT_BOLD }));
  y += lineHeight(14) + 8;
  const headerValues = Object.fromEntries(legendColumns.map((column) => [column.key, column.title]));
  const paintRow = (id: string, values: Record<string, string>, weight: number, color: string): number => {
    const height = rowHeight(legendColumns, values, (column) => column.weight ?? weight);
    let x = PAD;
    for (const column of legendColumns) {
      const text = fitLine(values[column.key] ?? "", column.width, column.weight ?? weight);
      elements.push(
        textbox(`${id}-${column.key}`, x, y, text, {
          width: column.width,
          wrap: true,
          fontWeight: column.weight ?? weight,
          color,
        }),
      );
      x += column.width + LEGEND_COL_GAP;
    }
    return height;
  };
  y += paintRow("legend-head", headerValues, FONT_BOLD, MUTED);
  for (let i = 0; i < numbered.length; i++) {
    y += paintRow(`legend-${numbered[i]!.number}`, rows[i]!, 400, INK);
  }
  if (unscored.length > 0) {
    y += 8;
    const line = `Not scored, so not on the grid: ${unscored.map((risk) => `${risk.displayId} ${risk.title}`).join("; ")}`;
    const lines = wrapText(line, FONT, 400, width - PAD * 2);
    elements.push(textbox("unscored", PAD, y, line, { width: width - PAD * 2, wrap: true, color: MUTED }));
    y += lines.length * lineHeight(FONT);
  }
  y += PAD;

  const notes = [
    register.folded
      ? "Folded a 1-5 register onto a 3x3: 1-2 -> 1, 3 -> 2, 4-5 -> 3. Legend scores are the original ones."
      : `Drew a ${register.scale}x${register.scale} heatmap.`,
  ];
  if (register.omittedArchived > 0)
    notes.push(`Omitted ${register.omittedArchived} archived scenario${register.omittedArchived === 1 ? "" : "s"}.`);

  return {
    title,
    description: note,
    layout: { mode: "fixed" },
    routing: { mode: "preserve" },
    audit: {
      classification: "internal",
      status: "draft",
      sources: [
        "Risk scenarios from a register export shaped like Vanta. Scores, owners, treatments, and controls are the export's, not inferred.",
      ],
    },
    source: { kind: "risk-heatmap", scale: register.scale, folded: register.folded, notes },
    elements,
  };
}

/** Parses a Vanta-shaped export and returns the heatmap diagram. */
export function riskHeatmap(input: unknown, options: RiskHeatmapOptions = {}): Diagram {
  return riskHeatmapDiagram(parseRiskRegister(input, options));
}
