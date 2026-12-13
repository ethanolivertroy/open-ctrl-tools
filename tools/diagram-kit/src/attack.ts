import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { z } from "zod";

import { DISPLAY_HEIGHT, DISPLAY_WIDTH, MIN_SHOWN_TEXT, MIN_SHOWN_WIDE } from "./check.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import type { Audit, Diagram, DiagramElement, ShapeElement, TextboxElement } from "./schema.js";

/**
 * Copyright designation and license sentence from MITRE's ATT&CK terms.
 * Every copy of the matrix, including a rendered heatmap, has to carry both.
 */
export const ATTACK_COPYRIGHT =
  "© 2026 The MITRE Corporation. This work is reproduced and distributed with the permission of The MITRE Corporation.";

export const ATTACK_LICENSE =
  "The MITRE Corporation (MITRE) hereby grants you a non-exclusive, royalty-free license to use ATT&CK for research, development, and commercial purposes. Any copy you make for such purposes is authorized provided that you reproduce MITRE's copyright designation and this license in any such copy.";

/** Layer JSON this exporter writes. Navigator 5 reads layer format 4.5. */
export const ATTACK_LAYER_FORMAT = "4.5";

const TECHNIQUE_ID = /^T\d{4}(?:\.\d{3})?$/;
const TACTIC_ID = /^TA\d{4}$/;

const FONT = 12;
const TITLE_FONT = 16;
const MARGIN = 16;
const COL_GAP = 8;
const ROW_GAP = 12;
const GROUP_PAD = 8;
const CELL_GAP = 4;
const SUB_INDENT = 12;
/** Matches the private print floor in check.ts (6 pt at 96 dpi). */
const PRINT_MIN_PX = 8;
const LETTER_SHORT = 7 * 96;
const LETTER_LONG = 9.5 * 96;

export type CoverageLevel = "none" | "partial" | "full";
export type SubtechniqueMode = "expanded" | "collapsed" | "auto";
export type HeatmapFit = "screen" | "print";

export interface AttackTactic {
  id: string;
  name: string;
  shortname: string;
}

export interface AttackTechnique {
  id: string;
  name: string;
  description?: string;
  platforms: string[];
  tactics: string[];
  url?: string;
}

export interface AttackMatrix {
  domain: "enterprise-attack";
  attackVersion: string;
  copyright: string;
  license: string;
  tactics: AttackTactic[];
  techniques: AttackTechnique[];
}

export interface DetectionRule {
  id: string;
  name: string;
  techniques: string[];
  /** `none`, `partial`, `full`, or a score from 0 to 100. */
  coverage: CoverageLevel | number;
}

export interface DetectionSet {
  name?: string;
  rules: DetectionRule[];
}

export interface TechniqueScore {
  level: CoverageLevel;
  score: number;
  ruleIds: string[];
  comment: string;
}

/**
 * Coverage for a technique, and a placement override when a Navigator layer
 * scores the same technique differently under two tactics.
 */
export interface CoverageModel {
  byTechnique: Map<string, TechniqueScore>;
  byPlacement: Map<string, TechniqueScore>;
  unmatched: string[];
}

export interface AttackLayerTechnique {
  techniqueID: string;
  tactic?: string;
  score?: number;
  color?: string;
  comment?: string;
  enabled?: boolean;
  metadata?: { name: string; value: string }[];
  links?: { label: string; url: string }[];
  showSubtechniques?: boolean;
}

export interface AttackLayer {
  name: string;
  versions: { attack: string; navigator: string; layer: typeof ATTACK_LAYER_FORMAT };
  domain: "enterprise-attack";
  description: string;
  filters: { platforms: string[] };
  sorting: 0;
  layout: {
    layout: "side";
    aggregateFunction: "average";
    showID: boolean;
    showName: boolean;
    showAggregateScores: boolean;
    countUnscored: boolean;
    expandedSubtechniques: "annotated";
  };
  hideDisabled: boolean;
  techniques: AttackLayerTechnique[];
  gradient: { colors: string[]; minValue: number; maxValue: number };
  legendItems: { label: string; color: string }[];
  metadata: { name: string; value: string }[];
  showTacticRowBackground: boolean;
  tacticRowBackground: string;
  selectTechniquesAcrossTactics: boolean;
  selectSubtechniquesWithParent: boolean;
  selectVisibleTechniques: boolean;
}

export interface AttackHeatmapOptions {
  matrix?: AttackMatrix;
  detections?: DetectionSet;
  /** A Navigator layer object. Its scores color the cells. Not combined with `detections`. */
  layer?: unknown;
  /** Keep a technique when it lists any of these platforms. AWS, GCP, and Azure also match IaaS. */
  platforms?: string[];
  /** `auto` expands sub-techniques when that still fits the page, and collapses them when it does not. */
  subtechniques?: SubtechniqueMode;
  /** `screen` stays readable in a doc column. `print` stays readable on US Letter. */
  fit?: HeatmapFit;
  title?: string;
  classification?: NonNullable<Audit["classification"]>;
}

export interface AttackHeatmapResult {
  diagram: Diagram;
  fit: HeatmapFit;
  subtechniques: "expanded" | "collapsed";
  notes: string[];
  unmatched: string[];
  /** Technique ids drawn in each tactic column, parents before their sub-techniques. */
  placed: Record<string, string[]>;
}

interface CoverageStyle {
  bg: string;
  border: string;
  text: string;
  label: string;
}

const COVERAGE_STYLE: Record<CoverageLevel, CoverageStyle> = {
  none: { bg: "#F3F4F6", border: "#4B5563", text: "#111827", label: "no detection" },
  partial: { bg: "#FEF3C7", border: "#92400E", text: "#78350F", label: "partial" },
  full: { bg: "#DCFCE7", border: "#166534", text: "#14532D", label: "full" },
};

const LEGEND: { level: CoverageLevel; label: string }[] = [
  { level: "none", label: "No detection" },
  { level: "partial", label: "Partial" },
  { level: "full", label: "Full" },
];

/**
 * Legacy cloud names from older Enterprise releases. Current ATT&CK uses IaaS
 * for AWS, Google Cloud, and Azure, so a filter for any of those names keeps
 * IaaS techniques. Google Cloud and Google Cloud Platform are the same legacy
 * platform. Azure AD stays separate from Azure.
 */
const PLATFORM_ALIASES: Record<string, readonly string[]> = {
  aws: ["aws", "amazon web services", "iaas"],
  "amazon web services": ["aws", "amazon web services", "iaas"],
  gcp: ["gcp", "google cloud", "google cloud platform", "iaas"],
  "google cloud": ["gcp", "google cloud", "google cloud platform", "iaas"],
  "google cloud platform": ["gcp", "google cloud", "google cloud platform", "iaas"],
  azure: ["azure", "microsoft azure", "iaas"],
  "microsoft azure": ["azure", "microsoft azure", "iaas"],
  "azure ad": ["azure ad"],
  macos: ["macos"],
  mac: ["macos"],
  "mac os": ["macos"],
  "office 365": ["office 365", "office suite"],
  office365: ["office 365", "office suite"],
  o365: ["office 365", "office suite"],
  "network devices": ["network devices", "network"],
  network: ["network devices", "network"],
};

const TacticSchema = z.object({
  id: z.string().regex(TACTIC_ID),
  name: z.string().min(1),
  shortname: z.string().min(1),
});

const TechniqueSchema = z.object({
  id: z.string().regex(TECHNIQUE_ID),
  name: z.string().min(1),
  description: z.string().optional(),
  platforms: z.array(z.string().min(1)).min(1),
  tactics: z.array(z.string().regex(TACTIC_ID)).min(1),
  url: z.string().optional(),
});

const MatrixSchema = z.object({
  domain: z.literal("enterprise-attack"),
  attackVersion: z.string().min(1).default("subset"),
  copyright: z.string().min(1),
  license: z.string().min(1),
  tactics: z.array(TacticSchema).min(1),
  techniques: z.array(TechniqueSchema).min(1),
});

const RuleSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  techniques: z.array(z.string().min(1)).min(1),
  coverage: z.union([
    z.enum(["none", "partial", "full"]),
    z.number().finite().min(0).max(100),
  ]),
});

const DetectionSchema = z.object({
  name: z.string().optional(),
  rules: z.array(RuleSchema),
});

const nullable = <T extends z.ZodType>(schema: T) => schema.nullable().optional();

/** Navigator metadata rows are name/value pairs, or dividers with no name. */
const LayerMetadataSchema = z
  .object({
    name: z.string().optional(),
    value: z.string().optional(),
    divider: z.boolean().optional(),
  })
  .passthrough();

const LayerTechniqueSchema = z.object({
  techniqueID: z.string().min(1),
  tactic: nullable(z.string()),
  score: nullable(z.union([z.number(), z.string()])),
  color: nullable(z.string()),
  comment: nullable(z.string()),
  enabled: nullable(z.boolean()),
  metadata: nullable(z.array(LayerMetadataSchema)),
  links: nullable(z.array(z.object({ label: z.string(), url: z.string() }).passthrough())),
  showSubtechniques: nullable(z.boolean()),
});

const LayerSchema = z
  .object({
    name: z.string().optional(),
    versions: z
      .object({
        attack: z.string().optional(),
        navigator: z.string().optional(),
        layer: z.string().optional(),
      })
      .optional(),
    domain: z.string().optional(),
    description: z.string().optional(),
    filters: z.object({ platforms: z.array(z.string()).optional() }).optional(),
    techniques: z.array(LayerTechniqueSchema),
  })
  .passthrough();

export class AttackDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttackDataError";
  }
}

function fail(message: string): never {
  throw new AttackDataError(message);
}

function zodMessage(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
    .join("; ");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function attackUrl(id: string): string {
  const [parent, sub] = id.split(".");
  return sub
    ? `https://attack.mitre.org/techniques/${parent}/${sub}/`
    : `https://attack.mitre.org/techniques/${parent}/`;
}

export function parentTechniqueId(id: string): string | undefined {
  const dot = id.indexOf(".");
  return dot === -1 ? undefined : id.slice(0, dot);
}

export function coverageLevel(score: number): CoverageLevel {
  if (score >= 100) return "full";
  if (score > 0) return "partial";
  return "none";
}

export function coverageStyle(level: CoverageLevel): CoverageStyle {
  switch (level) {
    case "none":
    case "partial":
    case "full":
      return COVERAGE_STYLE[level];
    default: {
      const exhaustive: never = level;
      return exhaustive;
    }
  }
}

function ruleScore(coverage: DetectionRule["coverage"]): number {
  if (typeof coverage === "number") return coverage;
  switch (coverage) {
    case "full":
      return 100;
    case "partial":
      return 50;
    case "none":
      return 0;
    default: {
      const exhaustive: never = coverage;
      return exhaustive;
    }
  }
}

function placementKey(tacticId: string, techniqueId: string): string {
  return `${tacticId}:${techniqueId}`;
}

export function scoreFor(
  model: CoverageModel,
  tacticId: string,
  techniqueId: string,
): TechniqueScore | undefined {
  return model.byPlacement.get(placementKey(tacticId, techniqueId)) ?? model.byTechnique.get(techniqueId);
}

/** Lower-case platform token, so `macOS` and `macos` are the same filter. */
export function normalizePlatform(name: string): string {
  return name.trim().toLowerCase().replaceAll("_", " ").replace(/\s+/g, " ");
}

function platformTokens(name: string): string[] {
  const key = normalizePlatform(name);
  return [...(PLATFORM_ALIASES[key] ?? [key])];
}

export function techniqueMatchesPlatform(
  technique: AttackTechnique,
  platforms: readonly string[],
): boolean {
  if (platforms.length === 0) return true;
  const have = new Set(technique.platforms.map(normalizePlatform));
  return platforms.some((wanted) => platformTokens(wanted).some((token) => have.has(token)));
}

function assertMatrix(matrix: AttackMatrix): AttackMatrix {
  const tactics = new Set<string>();
  for (const tactic of matrix.tactics) {
    if (tactics.has(tactic.id)) fail(`tactic ${tactic.id} is listed twice`);
    tactics.add(tactic.id);
  }
  const techniques = new Set<string>();
  for (const technique of matrix.techniques) {
    if (techniques.has(technique.id)) fail(`technique ${technique.id} is listed twice`);
    techniques.add(technique.id);
    for (const tactic of technique.tactics) {
      if (!tactics.has(tactic)) fail(`${technique.id} lists ${tactic}, which is not a tactic in this matrix`);
    }
  }
  if (!matrix.copyright.includes("The MITRE Corporation"))
    fail("the matrix copyright notice has to name The MITRE Corporation");
  if (!matrix.license.toLowerCase().includes("mitre"))
    fail("the matrix has to include MITRE's ATT&CK license sentence");
  return matrix;
}

export function parseAttackMatrix(input: unknown): AttackMatrix {
  if (isStixBundle(input)) return assertMatrix(matrixFromStix(input));
  const parsed = MatrixSchema.safeParse(input);
  if (!parsed.success) fail(`not an ATT&CK matrix or a STIX bundle: ${zodMessage(parsed.error)}`);
  return assertMatrix(parsed.data);
}

export function bundledAttackMatrix(): AttackMatrix {
  const path = fileURLToPath(new URL("../fixtures/attack-enterprise-subset.json", import.meta.url));
  return loadAttackMatrix(path);
}

export function loadAttackMatrix(path: string): AttackMatrix {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    fail(`${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return parseAttackMatrix(parsed);
  } catch (error) {
    if (error instanceof AttackDataError) fail(`${path}: ${error.message}`);
    throw error;
  }
}

export function parseDetections(input: unknown): DetectionSet {
  const body = Array.isArray(input) ? { rules: input } : input;
  const parsed = DetectionSchema.safeParse(body);
  if (!parsed.success) fail(`not a detections file: ${zodMessage(parsed.error)}`);
  return parsed.data;
}

export function loadDetections(path: string): DetectionSet {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
  } catch (error) {
    fail(`${path} is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    return parseDetections(parsed);
  } catch (error) {
    if (error instanceof AttackDataError) fail(`${path}: ${error.message}`);
    throw error;
  }
}

function knownTechnique(matrix: AttackMatrix, id: string): boolean {
  return matrix.techniques.some((technique) => technique.id === id);
}

export function coverageFromDetections(matrix: AttackMatrix, detections: DetectionSet): CoverageModel {
  const rules = new Map<string, DetectionRule[]>();
  const unmatched: string[] = [];
  for (const rule of detections.rules) {
    for (const raw of rule.techniques) {
      const id = raw.trim().toUpperCase();
      if (!TECHNIQUE_ID.test(id) || !knownTechnique(matrix, id)) {
        unmatched.push(`${rule.id} → ${raw}`);
        continue;
      }
      const list = rules.get(id) ?? [];
      list.push(rule);
      rules.set(id, list);
    }
  }
  const byTechnique = new Map<string, TechniqueScore>();
  for (const [id, group] of rules) {
    let score = 0;
    for (const rule of group) score = Math.max(score, ruleScore(rule.coverage));
    byTechnique.set(id, {
      level: coverageLevel(score),
      score,
      ruleIds: group.map((rule) => rule.id),
      comment: group.map((rule) => `${rule.id} ${rule.name} (${rule.coverage})`).join("; "),
    });
  }
  return { byTechnique, byPlacement: new Map(), unmatched };
}

function colorLevel(color: string | null | undefined): CoverageLevel | undefined {
  if (!color) return undefined;
  const hex = color.trim().toUpperCase();
  for (const level of ["none", "partial", "full"] as const) {
    if (COVERAGE_STYLE[level].bg.toUpperCase() === hex) return level;
  }
  return undefined;
}

function scoreFromLayerTechnique(entry: z.infer<typeof LayerTechniqueSchema>): TechniqueScore | undefined {
  if (entry.enabled === false) return undefined;
  let score: number | undefined;
  if (typeof entry.score === "number" && Number.isFinite(entry.score)) score = entry.score;
  else if (typeof entry.score === "string" && entry.score.trim() !== "" && Number.isFinite(Number(entry.score)))
    score = Number(entry.score);
  const fromColor = colorLevel(entry.color);
  if (score === undefined && fromColor) {
    score = fromColor === "full" ? 100 : fromColor === "partial" ? 50 : 0;
  } else if (score === undefined) {
    // No score, and the color is not one of the three coverage fills.
    // A custom Navigator color is an annotation, not a partial score, so a
    // parent can still roll up. An explicit 0 still blocks that rollup.
    return undefined;
  }
  const level = coverageLevel(score);
  const comment = [entry.comment?.trim(), entry.color && !fromColor ? `color ${entry.color}` : ""]
    .filter(Boolean)
    .join("; ");
  return { level, score, ruleIds: [], comment };
}

export function parseAttackLayer(input: unknown): z.infer<typeof LayerSchema> {
  const parsed = LayerSchema.safeParse(input);
  if (!parsed.success) fail(`not a Navigator layer: ${zodMessage(parsed.error)}`);
  const domain = parsed.data.domain;
  if (domain && domain !== "enterprise-attack")
    fail(`only enterprise-attack layers are supported (this one is ${domain})`);
  const format = parsed.data.versions?.layer;
  if (format && !format.startsWith("4."))
    fail(`expected a Navigator layer format 4.x file (this one says ${format})`);
  return parsed.data;
}

export function coverageFromLayer(matrix: AttackMatrix, input: unknown): CoverageModel {
  const layer = parseAttackLayer(input);
  const byShortname = new Map(matrix.tactics.map((tactic) => [tactic.shortname, tactic.id]));
  const byTechnique = new Map<string, TechniqueScore>();
  const byPlacement = new Map<string, TechniqueScore>();
  const unmatched: string[] = [];
  for (const entry of layer.techniques) {
    const id = entry.techniqueID.trim().toUpperCase();
    if (!TECHNIQUE_ID.test(id) || !knownTechnique(matrix, id)) {
      unmatched.push(entry.techniqueID);
      continue;
    }
    if (entry.enabled === false) continue;
    const score = scoreFromLayerTechnique(entry);
    if (!score) continue;
    const tacticId = entry.tactic ? byShortname.get(entry.tactic) : undefined;
    if (entry.tactic && !tacticId) {
      unmatched.push(`${entry.techniqueID} tactic ${entry.tactic}`);
      byTechnique.set(id, score);
      continue;
    }
    if (tacticId) byPlacement.set(placementKey(tacticId, id), score);
    else byTechnique.set(id, score);
  }
  return { byTechnique, byPlacement, unmatched };
}

function visibleSubs(matrix: AttackMatrix, parentId: string, tacticId: string, platforms: readonly string[]): AttackTechnique[] {
  return matrix.techniques.filter(
    (technique) =>
      parentTechniqueId(technique.id) === parentId &&
      technique.tactics.includes(tacticId) &&
      techniqueMatchesPlatform(technique, platforms),
  );
}

function rolledUp(children: TechniqueScore[]): TechniqueScore | undefined {
  if (children.length === 0) return undefined;
  const scores = children.map((child) => child.score);
  const max = Math.max(...scores);
  const min = Math.min(...scores);
  if (max <= 0)
    return {
      level: "none",
      score: 0,
      ruleIds: [],
      comment: "No detection on the sub-techniques in this view.",
    };
  if (min >= 100)
    return {
      level: "full",
      score: 100,
      ruleIds: [],
      comment: "Every sub-technique in this view is fully covered.",
    };
  const average = Math.round(scores.reduce((sum, score) => sum + score, 0) / scores.length);
  return {
    level: "partial",
    score: Math.min(99, Math.max(1, average)),
    ruleIds: [],
    comment: "Rolled up from sub-techniques in this view.",
  };
}

function displayedScore(
  matrix: AttackMatrix,
  model: CoverageModel,
  tacticId: string,
  technique: AttackTechnique,
  platforms: readonly string[],
): TechniqueScore {
  const direct = scoreFor(model, tacticId, technique.id);
  if (direct) return direct;
  if (parentTechniqueId(technique.id))
    return { level: "none", score: 0, ruleIds: [], comment: "" };
  const subs = visibleSubs(matrix, technique.id, tacticId, platforms);
  if (subs.length === 0) return { level: "none", score: 0, ruleIds: [], comment: "" };
  // A sub-technique with no rule is uncovered. Leaving it out would mark the parent full.
  const children = subs.map(
    (child) =>
      scoreFor(model, tacticId, child.id) ?? {
        level: "none" as const,
        score: 0,
        ruleIds: [],
        comment: "",
      },
  );
  return rolledUp(children) ?? { level: "none", score: 0, ruleIds: [], comment: "" };
}

interface CellRow {
  technique: AttackTechnique;
  depth: 0 | 1;
  hiddenSubs: number;
  score: TechniqueScore;
}

function rowsForTactic(
  matrix: AttackMatrix,
  model: CoverageModel,
  tacticId: string,
  platforms: readonly string[],
  mode: "expanded" | "collapsed",
): CellRow[] {
  const order = new Map(matrix.techniques.map((technique, index) => [technique.id, index]));
  const inTactic = matrix.techniques.filter((technique) => technique.tactics.includes(tacticId));
  const visible = new Set(
    inTactic.filter((technique) => techniqueMatchesPlatform(technique, platforms)).map((technique) => technique.id),
  );
  for (const technique of inTactic) {
    if (!parentTechniqueId(technique.id)) continue;
    if (!visible.has(technique.id)) continue;
    const parent = parentTechniqueId(technique.id);
    if (parent) visible.add(parent);
  }
  const parents = inTactic
    .filter((technique) => !parentTechniqueId(technique.id) && visible.has(technique.id))
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  const rows: CellRow[] = [];
  for (const parent of parents) {
    const subs = visibleSubs(matrix, parent.id, tacticId, platforms).sort(
      (a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0),
    );
    rows.push({
      technique: parent,
      depth: 0,
      hiddenSubs: mode === "collapsed" ? subs.length : 0,
      score: displayedScore(matrix, model, tacticId, parent, platforms),
    });
    if (mode === "expanded") {
      for (const sub of subs) {
        rows.push({
          technique: sub,
          depth: 1,
          hiddenSubs: 0,
          score: displayedScore(matrix, model, tacticId, sub, platforms),
        });
      }
    }
  }
  const parentIds = new Set(parents.map((technique) => technique.id));
  const orphans = inTactic
    .filter((technique) => {
      const parent = parentTechniqueId(technique.id);
      return parent !== undefined && !parentIds.has(parent) && visible.has(technique.id);
    })
    .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  for (const orphan of orphans) {
    rows.push({
      technique: orphan,
      depth: 0,
      hiddenSubs: 0,
      score: displayedScore(matrix, model, tacticId, orphan, platforms),
    });
  }
  return rows;
}

function cellText(row: CellRow): string {
  const extra = row.hiddenSubs > 0 ? ` +${row.hiddenSubs}` : "";
  const style = coverageStyle(row.score.level);
  return `${row.technique.id} · ${style.label}${extra}\n${row.technique.name}`;
}

function shapeHeight(text: string, width: number, fontSize = FONT, fontWeight = 500): number {
  const lines = wrapText(text, fontSize, fontWeight, Math.max(40, width - 20));
  return Math.max(40, Math.ceil(lines.length * lineHeight(fontSize) + 18));
}

function textboxHeight(text: string, width: number, fontSize: number, fontWeight: number): number {
  return wrapText(text, fontSize, fontWeight, width).length * lineHeight(fontSize);
}

interface Limits {
  maxWidth: number;
  maxHeight: number;
}

function limitsFor(fit: HeatmapFit): Limits {
  switch (fit) {
    case "screen":
      return {
        maxWidth: Math.floor((FONT * DISPLAY_WIDTH) / MIN_SHOWN_WIDE) - 24,
        maxHeight: Math.floor((FONT * DISPLAY_HEIGHT) / MIN_SHOWN_TEXT) - 24,
      };
    case "print":
      return {
        maxWidth: Math.floor((FONT * LETTER_LONG) / PRINT_MIN_PX) - 32,
        maxHeight: Math.floor((FONT * LETTER_SHORT) / PRINT_MIN_PX) - 32,
      };
    default: {
      const exhaustive: never = fit;
      return exhaustive;
    }
  }
}

interface BuiltHeatmap {
  diagram: Diagram;
  placed: Record<string, string[]>;
  subtechniques: "expanded" | "collapsed";
  width: number;
  height: number;
}

function buildHeatmap(
  matrix: AttackMatrix,
  model: CoverageModel,
  options: AttackHeatmapOptions,
  mode: "expanded" | "collapsed",
  groupWidth: number,
  columnsPerRow: number,
): BuiltHeatmap {
  const platforms = options.platforms ?? [];
  const columns = matrix.tactics
    .map((tactic) => ({
      tactic,
      rows: rowsForTactic(matrix, model, tactic.id, platforms, mode),
    }))
    .filter((column) => column.rows.length > 0);
  if (columns.length === 0) fail("no techniques match that platform filter");
  const cellWidth = groupWidth - GROUP_PAD * 2;
  const gridColumns = Math.min(columnsPerRow, columns.length);
  const gridWidth = gridColumns * groupWidth + (gridColumns - 1) * COL_GAP;
  const title = options.title?.trim() || "ATT&CK detection coverage";
  const platformNote =
    platforms.length > 0 ? `Platforms: ${platforms.join(", ")}.` : "All platforms in the matrix.";
  const subNote =
    mode === "expanded"
      ? "Sub-techniques are indented under their parent."
      : "Sub-techniques are collapsed. A +N on the parent counts the ones in this view.";
  const subtitle = `${platformNote} ${subNote}`;
  const showSubtitle = measureText(subtitle, FONT, 400) <= gridWidth;
  const footer = `${matrix.copyright} ${matrix.license}`;
  const classification = options.classification;

  let y = MARGIN;
  const elements: DiagramElement[] = [];
  if (classification) {
    const banner = ` ${classification.toUpperCase()} · DRAFT `;
    elements.push(textbox("classification", banner, MARGIN, y, Math.min(gridWidth, 360), 12, 700, "#5c4400", "#fff2cc"));
    y += textboxHeight(banner, 360, 12, 700) + 8;
  }
  elements.push(textbox("title", title, MARGIN, y, gridWidth, TITLE_FONT, 700, "#111827"));
  y += textboxHeight(title, gridWidth, TITLE_FONT, 700) + 6;
  if (showSubtitle) {
    elements.push(textbox("subtitle", subtitle, MARGIN, y, gridWidth, FONT, 400, "#374151"));
    y += textboxHeight(subtitle, gridWidth, FONT, 400) + 8;
  } else {
    y += 4;
  }

  const placed: Record<string, string[]> = {};
  let rowTop = y;
  let rowHeight = 0;
  let cursorX = MARGIN;
  let columnIndex = 0;
  for (const column of columns) {
    if (columnIndex > 0 && columnIndex % gridColumns === 0) {
      rowTop += rowHeight + ROW_GAP;
      rowHeight = 0;
      cursorX = MARGIN;
    }
    const headerText = column.tactic.name;
    const headerHeight = Math.max(36, shapeHeight(headerText, cellWidth, FONT, 700));
    let cellY = rowTop + GROUP_PAD + headerHeight + CELL_GAP;
    const cells: ShapeElement[] = [];
    placed[column.tactic.id] = [];
    for (const row of column.rows) {
      const width = cellWidth - row.depth * SUB_INDENT;
      const height = shapeHeight(cellText(row), width);
      const style = coverageStyle(row.score.level);
      const id = `cell-${column.tactic.id}-${row.technique.id.replaceAll(".", "-")}`;
      cells.push({
        tag: "Shape",
        id,
        containerId: `tactic-${column.tactic.id}`,
        shape: "rounded",
        x: cursorX + GROUP_PAD + row.depth * SUB_INDENT,
        y: cellY,
        width,
        height,
        bgColor: style.bg,
        color: style.border,
        borderWidth: 1.5,
        link: row.technique.url ?? attackUrl(row.technique.id),
        texts: [{ text: cellText(row), fontSize: FONT, fontWeight: 500, color: style.text }],
        techniqueId: row.technique.id,
        tacticId: column.tactic.id,
        coverage: row.score.level,
        score: row.score.score,
        rules: row.score.ruleIds,
      } as ShapeElement);
      placed[column.tactic.id]!.push(row.technique.id);
      cellY += height + CELL_GAP;
    }
    const groupHeight = cellY - CELL_GAP + GROUP_PAD - rowTop;
    elements.push({
      tag: "Group",
      id: `tactic-${column.tactic.id}`,
      x: cursorX,
      y: rowTop,
      width: groupWidth,
      height: groupHeight,
      bgColor: "#F8FAFC",
      color: "#334155",
      borderWidth: 1.5,
    });
    elements.push({
      tag: "Shape",
      id: `header-${column.tactic.id}`,
      containerId: `tactic-${column.tactic.id}`,
      shape: "rounded",
      x: cursorX + GROUP_PAD,
      y: rowTop + GROUP_PAD,
      width: cellWidth,
      height: headerHeight,
      bgColor: "#1F2937",
      color: "#111827",
      borderWidth: 1.5,
      texts: [{ text: headerText, fontSize: FONT, fontWeight: 700, color: "#FFFFFF" }],
    });
    elements.push(...cells);
    rowHeight = Math.max(rowHeight, groupHeight);
    cursorX += groupWidth + COL_GAP;
    columnIndex += 1;
  }

  y = rowTop + rowHeight + 12;
  const legendWidth = 156;
  const legendGap = 8;
  let legendX = MARGIN;
  let legendHeight = 0;
  for (const item of LEGEND) {
    const style = coverageStyle(item.level);
    const height = shapeHeight(item.label, legendWidth, FONT, 600);
    elements.push({
      tag: "Shape",
      id: `legend-${item.level}`,
      shape: "rounded",
      x: legendX,
      y,
      width: legendWidth,
      height,
      bgColor: style.bg,
      color: style.border,
      borderWidth: 1.5,
      texts: [{ text: item.label, fontSize: FONT, fontWeight: 600, color: style.text }],
    });
    legendHeight = Math.max(legendHeight, height);
    legendX += legendWidth + legendGap;
  }
  y += legendHeight + 8;
  elements.push(textbox("copyright", footer, MARGIN, y, gridWidth, FONT, 400, "#111827"));
  y += textboxHeight(footer, gridWidth, FONT, 400);

  const width = MARGIN + Math.max(gridWidth, legendX - MARGIN - legendGap) + MARGIN;
  const height = y + MARGIN;
  const unmatched = model.unmatched;
  const description = [
    title,
    subtitle,
    platforms.length === 0 ? "No platform filter." : `Filtered to ${platforms.join(", ")}.`,
    mode === "collapsed" ? "Sub-techniques are collapsed." : "Sub-techniques are expanded.",
    detectionsNote(options),
    unmatched.length > 0 ? `Not in this matrix: ${unmatched.join(", ")}.` : "",
    matrix.copyright,
    matrix.license,
  ]
    .filter(Boolean)
    .join(" ");

  const diagram: Diagram = {
    title,
    description,
    layout: { mode: "fixed" },
    theme: { background: "#ffffff", textColor: "#111827", mutedTextColor: "#374151" },
    ...(classification
      ? {
          audit: {
            type: "threat-model" as const,
            classification,
            status: "draft" as const,
            sources: [matrix.domain, coverageInputSource(options)],
          },
        }
      : {}),
    source: {
      format: "mitre-attack-heatmap",
      domain: matrix.domain,
      attackVersion: matrix.attackVersion,
      copyright: matrix.copyright,
      license: matrix.license,
    },
    elements,
  };
  return { diagram, placed, subtechniques: mode, width, height };
}

function coverageInputSource(options: AttackHeatmapOptions): string {
  if (options.detections) return options.detections.name || "detections";
  if (options.layer) return "navigator layer";
  return "no detections file";
}

function detectionsNote(options: AttackHeatmapOptions): string {
  if (options.detections?.name) return `Detections: ${options.detections.name}.`;
  if (options.layer) return "Colored from a Navigator layer.";
  if (options.detections) return "Colored from a detections file.";
  return "No detections file, so every technique is unscored.";
}

function textbox(
  id: string,
  text: string,
  x: number,
  y: number,
  width: number,
  fontSize: number,
  fontWeight: number,
  color: string,
  bgColor?: string,
): TextboxElement {
  return {
    tag: "Textbox",
    id,
    text,
    x,
    y,
    width,
    wrap: true,
    fontSize,
    fontWeight,
    color,
    ...(bgColor ? { bgColor } : {}),
  };
}

function columnsThatFit(tacticCount: number, groupWidth: number, maxWidth: number): number {
  const room = maxWidth - MARGIN * 2;
  const fit = Math.floor((room + COL_GAP) / (groupWidth + COL_GAP));
  return Math.max(1, Math.min(tacticCount, fit));
}

function heatmapPlatforms(options: AttackHeatmapOptions): string[] | undefined {
  if (options.platforms && options.platforms.length > 0) return [...options.platforms];
  if (!options.layer) return options.platforms;
  const fromLayer = parseAttackLayer(options.layer).filters?.platforms ?? [];
  return fromLayer.length > 0 ? fromLayer : options.platforms;
}

export function attackHeatmap(options: AttackHeatmapOptions = {}): AttackHeatmapResult {
  if (options.detections && options.layer)
    fail("pass a detections file or a Navigator layer, not both");
  options = { ...options, platforms: heatmapPlatforms(options) };
  const matrix = options.matrix ?? bundledAttackMatrix();
  const model = options.layer
    ? coverageFromLayer(matrix, options.layer)
    : options.detections
      ? coverageFromDetections(matrix, options.detections)
      : { byTechnique: new Map(), byPlacement: new Map(), unmatched: [] };
  const fit = options.fit ?? "screen";
  const limits = limitsFor(fit);
  const requested = options.subtechniques ?? "auto";
  const modes: ("expanded" | "collapsed")[] =
    requested === "auto" ? ["expanded", "collapsed"] : [requested];
  const notes: string[] = [];
  let chosen: BuiltHeatmap | undefined;
  let chosenMode: "expanded" | "collapsed" | undefined;
  for (const mode of modes) {
    let best: BuiltHeatmap | undefined;
    for (let groupWidth = 300; groupWidth >= 176; groupWidth -= 4) {
      const visibleTactics = matrix.tactics.filter(
        (tactic) => rowsForTactic(matrix, model, tactic.id, options.platforms ?? [], mode).length > 0,
      ).length;
      const columnsPerRow = columnsThatFit(visibleTactics, groupWidth, limits.maxWidth);
      const built = buildHeatmap(matrix, model, options, mode, groupWidth, columnsPerRow);
      if (built.width <= limits.maxWidth && built.height <= limits.maxHeight) {
        best = built;
        break;
      }
    }
    if (best) {
      chosen = best;
      chosenMode = mode;
      break;
    }
  }
  if (!chosen || !chosenMode) {
    const where = fit === "print" ? "US Letter" : "a doc page";
    fail(
      `this matrix does not fit on ${where} at a readable size. Filter with --platform, or pass a smaller matrix.`,
    );
  }
  if (requested === "auto" && chosenMode === "collapsed")
    notes.push("Sub-techniques are collapsed so the heatmap stays readable. Pass --subtechniques expanded to force them open.");
  if (model.unmatched.length > 0)
    notes.push(`Ignored technique ids that are not in this matrix: ${model.unmatched.join(", ")}.`);
  return {
    diagram: chosen.diagram,
    fit,
    subtechniques: chosenMode,
    notes,
    unmatched: model.unmatched,
    placed: chosen.placed,
  };
}

export interface AttackLayerOptions {
  matrix?: AttackMatrix;
  detections?: DetectionSet;
  layer?: unknown;
  platforms?: string[];
  name?: string;
  description?: string;
}

export function exportAttackLayer(options: AttackLayerOptions = {}): AttackLayer {
  if (options.detections && options.layer)
    fail("pass a detections file or a Navigator layer, not both");
  const matrix = options.matrix ?? bundledAttackMatrix();
  const model = options.layer
    ? coverageFromLayer(matrix, options.layer)
    : options.detections
      ? coverageFromDetections(matrix, options.detections)
      : { byTechnique: new Map(), byPlacement: new Map(), unmatched: [] };
  const platforms = options.platforms ?? [];
  const techniques: AttackLayerTechnique[] = [];
  const seenPlatforms = new Set<string>();
  for (const tactic of matrix.tactics) {
    for (const technique of matrix.techniques) {
      if (!technique.tactics.includes(tactic.id)) continue;
      if (!techniqueMatchesPlatform(technique, platforms)) continue;
      for (const platform of technique.platforms) seenPlatforms.add(platform);
      const score = displayedScore(matrix, model, tactic.id, technique, platforms);
      const hasDirect = scoreFor(model, tactic.id, technique.id) !== undefined;
      const subs = visibleSubs(matrix, technique.id, tactic.id, platforms);
      if (!hasDirect && score.level === "none" && subs.every((sub) => !scoreFor(model, tactic.id, sub.id)))
        continue;
      if (score.level === "none" && !hasDirect) continue;
      const style = coverageStyle(score.level);
      techniques.push({
        techniqueID: technique.id,
        tactic: tactic.shortname,
        score: score.score,
        color: style.bg,
        comment: score.comment,
        enabled: true,
        metadata: [
          { name: "coverage", value: score.level },
          ...(score.ruleIds.length > 0 ? [{ name: "rules", value: score.ruleIds.join(", ") }] : []),
        ],
        links: [{ label: "ATT&CK", url: technique.url ?? attackUrl(technique.id) }],
        showSubtechniques: subs.length > 0,
      });
    }
  }
  const filterPlatforms =
    platforms.length > 0 ? [...platforms] : [...seenPlatforms].sort((a, b) => a.localeCompare(b));
  return {
    name: options.name?.trim() || options.detections?.name || "ATT&CK detection coverage",
    versions: {
      attack: matrix.attackVersion,
      navigator: "5.0.0",
      layer: ATTACK_LAYER_FORMAT,
    },
    domain: "enterprise-attack",
    description: [
      options.description?.trim() || "Detection coverage exported from diagram-kit.",
      matrix.copyright,
      matrix.license,
    ]
      .filter(Boolean)
      .join(" "),
    filters: { platforms: filterPlatforms },
    sorting: 0,
    layout: {
      layout: "side",
      aggregateFunction: "average",
      showID: true,
      showName: true,
      showAggregateScores: false,
      countUnscored: false,
      expandedSubtechniques: "annotated",
    },
    hideDisabled: false,
    techniques,
    gradient: {
      colors: [COVERAGE_STYLE.none.bg, COVERAGE_STYLE.partial.bg, COVERAGE_STYLE.full.bg],
      minValue: 0,
      maxValue: 100,
    },
    legendItems: LEGEND.map((item) => ({ label: item.label, color: coverageStyle(item.level).bg })),
    metadata: [],
    showTacticRowBackground: false,
    tacticRowBackground: "#dddddd",
    selectTechniquesAcrossTactics: true,
    selectSubtechniquesWithParent: false,
    selectVisibleTechniques: false,
  };
}

function isStixBundle(input: unknown): input is { type: "bundle"; objects: unknown[] } {
  return isRecord(input) && input.type === "bundle" && Array.isArray(input.objects);
}

function externalId(record: Record<string, unknown>, prefix: "T" | "TA"): string | undefined {
  const refs = record.external_references;
  if (!Array.isArray(refs)) return undefined;
  for (const ref of refs) {
    if (!isRecord(ref)) continue;
    if (ref.source_name !== "mitre-attack") continue;
    if (typeof ref.external_id !== "string") continue;
    const id = ref.external_id.trim().toUpperCase();
    if (prefix === "T" && TECHNIQUE_ID.test(id)) return id;
    if (prefix === "TA" && TACTIC_ID.test(id)) return id;
  }
  return undefined;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim() !== "");
}

const STIX_TACTIC_ORDER: AttackTactic[] = [
  { id: "TA0043", name: "Reconnaissance", shortname: "reconnaissance" },
  { id: "TA0042", name: "Resource Development", shortname: "resource-development" },
  { id: "TA0001", name: "Initial Access", shortname: "initial-access" },
  { id: "TA0002", name: "Execution", shortname: "execution" },
  { id: "TA0003", name: "Persistence", shortname: "persistence" },
  { id: "TA0004", name: "Privilege Escalation", shortname: "privilege-escalation" },
  { id: "TA0005", name: "Defense Evasion", shortname: "defense-evasion" },
  { id: "TA0006", name: "Credential Access", shortname: "credential-access" },
  { id: "TA0007", name: "Discovery", shortname: "discovery" },
  { id: "TA0008", name: "Lateral Movement", shortname: "lateral-movement" },
  { id: "TA0009", name: "Collection", shortname: "collection" },
  { id: "TA0011", name: "Command and Control", shortname: "command-and-control" },
  { id: "TA0010", name: "Exfiltration", shortname: "exfiltration" },
  { id: "TA0040", name: "Impact", shortname: "impact" },
];

function matrixFromStix(bundle: { objects: unknown[] }): AttackMatrix {
  const tactics = new Map<string, AttackTactic>();
  const techniques: AttackTechnique[] = [];
  let attackVersion = "stix";
  for (const object of bundle.objects) {
    if (!isRecord(object)) continue;
    if (
      object.type === "x-mitre-collection" &&
      typeof object.x_mitre_version === "string" &&
      object.x_mitre_version.trim()
    ) {
      // x_mitre_version on the collection is the ATT&CK release. The spec field is not.
      attackVersion = object.x_mitre_version.trim();
    }
    if (object.type === "x-mitre-tactic" && object.revoked !== true && object.x_mitre_deprecated !== true) {
      const id = externalId(object, "TA");
      const shortname = typeof object.x_mitre_shortname === "string" ? object.x_mitre_shortname : "";
      const name = typeof object.name === "string" ? object.name : shortname;
      if (id && shortname) tactics.set(shortname, { id, name, shortname });
    }
  }
  for (const known of STIX_TACTIC_ORDER) {
    if (![...tactics.values()].some((tactic) => tactic.id === known.id)) {
      // A bundle that only ships attack-pattern objects still lines up with Enterprise order.
      if (![...tactics.values()].some((tactic) => tactic.shortname === known.shortname))
        tactics.set(known.shortname, known);
    }
  }
  for (const object of bundle.objects) {
    if (!isRecord(object) || object.type !== "attack-pattern") continue;
    if (object.revoked === true || object.x_mitre_deprecated === true) continue;
    const id = externalId(object, "T");
    if (!id || typeof object.name !== "string") continue;
    const phases = Array.isArray(object.kill_chain_phases) ? object.kill_chain_phases : [];
    const tacticIds: string[] = [];
    for (const phase of phases) {
      if (!isRecord(phase) || phase.kill_chain_name !== "mitre-attack") continue;
      if (typeof phase.phase_name !== "string") continue;
      const tactic = tactics.get(phase.phase_name);
      if (tactic && !tacticIds.includes(tactic.id)) tacticIds.push(tactic.id);
    }
    if (tacticIds.length === 0) continue;
    const platforms = stringList(object.x_mitre_platforms);
    techniques.push({
      id,
      name: object.name,
      platforms: platforms.length > 0 ? platforms : ["PRE"],
      tactics: tacticIds,
      url: attackUrl(id),
    });
  }
  const used = new Set(techniques.flatMap((technique) => technique.tactics));
  const ordered = STIX_TACTIC_ORDER.filter((tactic) => used.has(tactic.id));
  const extras = [...tactics.values()].filter((tactic) => used.has(tactic.id) && !ordered.some((item) => item.id === tactic.id));
  if (techniques.length === 0) fail("the STIX bundle has no Enterprise techniques");
  return {
    domain: "enterprise-attack",
    attackVersion,
    copyright: ATTACK_COPYRIGHT,
    license: ATTACK_LICENSE,
    tactics: [...ordered, ...extras],
    techniques,
  };
}
