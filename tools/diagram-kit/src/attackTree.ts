import { lineHeight, measureText, wrapText } from "./fonts.js";
import type { Audit, Diagram, DiagramElement, ShapeElement, TextboxElement } from "./schema.js";
import { parseDiagram } from "./schema.js";

/**
 * Attack trees and attack-defense trees.
 *
 * A goal sits at the root. Each refinement is AND (every child is required) or
 * OR (any child is enough). Leaves are attack steps and can carry skill, cost,
 * and likelihood. A mitigation sits under the step it counters, and each of
 * its control IDs is a tag on that step (`controlIds` on the step, `hostId` on
 * the tag and on the mitigation).
 *
 * The layout is a tidy tree that wraps a wide level onto extra rows, and gives
 * every connector its own lane, so a few dozen nodes stay inside the page
 * without sharing a line or crossing a box. Top-down is the default. A tree
 * that would scale its type under the checker's floor is drawn left to right.
 */

export class AttackTreeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AttackTreeError";
  }
}

export type AttackLevel = "low" | "med" | "high";
export type AttackCost = AttackLevel | "$" | "$$" | "$$$";
export type AttackDirection = "auto" | "down" | "right";

export interface AttackMitigation {
  label: string;
  controlIds?: string[];
}

export interface AttackNode {
  label: string;
  /** How this node's children combine. A leaf has no gate. */
  gate?: "and" | "or";
  skill?: AttackLevel;
  cost?: AttackCost;
  likelihood?: AttackLevel;
  mitigations?: AttackMitigation[];
  children?: AttackNode[];
}

export interface AttackTreeDocument {
  /** Root goal. Use this or `label`, not both. */
  goal?: string;
  label?: string;
  gate?: "and" | "or";
  skill?: AttackLevel;
  cost?: AttackCost;
  likelihood?: AttackLevel;
  mitigations?: AttackMitigation[];
  children?: AttackNode[];
  title?: string;
  description?: string;
  direction?: AttackDirection;
  audit?: Audit;
  /** Importer notes. Not part of the JSON document. */
  notes?: string[];
}

export interface AttackTreeOptions {
  title?: string;
  /** `auto` uses top-down, and switches to left-to-right when that would not fit. */
  direction?: AttackDirection;
}

const CONTROL_ID = /^[A-Z]{2,4}-\d{3}$/;

const FONT = 12;
const WEIGHT = 500;
const GOAL_WEIGHT = 600;
const MIN_WIDTH = 156;
const WRAP = MIN_WIDTH - 20;
const MIT_MIN_WIDTH = 148;
const MIT_WRAP = MIT_MIN_WIDTH - 20;
const MAX_LINES = 4;
const SIBLING_GAP = 18;
const LANE = 8;
const EXIT_INSET = 14;
const PAGE_WIDTH = 1560;
const PAGE_HEIGHT = 860;
/** Checker floors for 12 px type: wider or taller than this and the type scales under the minimum. */
const READABLE_WIDTH = 2341;
const READABLE_HEIGHT = 1350;
const DOWN_BREADTH = 1500;
const RIGHT_BREADTH = 800;

const INK = "#1a1a1a";
const EDGE = "#333333";

interface ModelMitigation {
  id: string;
  label: string;
  controlIds: string[];
}

interface ModelNode {
  id: string;
  label: string;
  kind: "goal" | "and" | "or" | "leaf";
  skill?: AttackLevel;
  cost?: AttackCost;
  likelihood?: AttackLevel;
  mitigations: ModelMitigation[];
  controlIds: string[];
  children: ModelNode[];
}

interface Box {
  u: number;
  v: number;
  w: number;
  h: number;
}

interface Placed {
  id: string;
  role: "node" | "mitigation" | "tag";
  box: Box;
  element: ShapeElement;
}

interface Route {
  from: string;
  to: string;
  points: { u: number; v: number }[];
}

interface Block {
  breadth: number;
  depth: number;
  node: Box;
  placed: Placed[];
  routes: Route[];
}

function fail(message: string): never {
  throw new AttackTreeError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function plain(value: unknown): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&amp;", "&")
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&#39;", "'")
    .replaceAll("&#x27;", "'")
    .replace(/\s+/g, " ")
    .trim();
}

const LEVEL_WORDS: Record<string, AttackLevel> = {
  low: "low",
  med: "med",
  medium: "med",
  moderate: "med",
  high: "high",
  "very high": "high",
  critical: "high",
  "very low": "low",
};

function mapLevel(value: string): AttackLevel | undefined {
  return LEVEL_WORDS[value.trim().toLowerCase()];
}

function levelOf(value: unknown, path: string): AttackLevel | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") fail(`${path} must be low, med, or high`);
  const mapped = mapLevel(value);
  if (!mapped) fail(`${path} must be low, med, or high`);
  return mapped;
}

/** Importers drop a level they do not recognize instead of failing the file. */
function softLevel(value: unknown): AttackLevel | undefined {
  return typeof value === "string" ? mapLevel(value) : undefined;
}

function costOf(value: unknown, path: string): AttackCost | undefined {
  if (value === undefined || value === "") return undefined;
  if (typeof value !== "string") fail(`${path} must be low, med, high, $, $$, or $$$`);
  const raw = value.trim();
  if (raw === "$" || raw === "$$" || raw === "$$$") return raw;
  return levelOf(raw, path);
}

function controlOf(value: unknown, path: string): string {
  if (typeof value !== "string" || !CONTROL_ID.test(value))
    fail(`${path} must be a control ID such as AM-002`);
  return value;
}

function rejectUnknown(record: Record<string, unknown>, allowed: Set<string>, path: string): void {
  for (const key of Object.keys(record)) {
    if (!allowed.has(key)) fail(`${path} has unknown field "${key}"`);
  }
}

function mitigationOf(value: unknown, path: string): AttackMitigation {
  if (!isRecord(value)) fail(`${path} must be an object with a label`);
  rejectUnknown(value, new Set(["label", "controlIds"]), path);
  const label = plain(value.label);
  if (!label) fail(`${path}.label is required`);
  const controlIds = value.controlIds === undefined ? undefined : controlList(value.controlIds, `${path}.controlIds`);
  return { label, ...(controlIds ? { controlIds } : {}) };
}

function controlList(value: unknown, path: string): string[] {
  if (!Array.isArray(value)) fail(`${path} must be a list of control IDs`);
  return value.map((item, index) => controlOf(item, `${path}[${index}]`));
}

function nodeOf(value: unknown, path: string): AttackNode {
  if (!isRecord(value)) fail(`${path} must be an object`);
  rejectUnknown(
    value,
    new Set(["label", "gate", "skill", "cost", "likelihood", "mitigations", "children"]),
    path,
  );
  const label = plain(value.label);
  if (!label) fail(`${path}.label is required`);
  const gate = gateOf(value.gate, path);
  return {
    label,
    ...(gate ? { gate } : {}),
    ...(value.skill === undefined ? {} : { skill: levelOf(value.skill, `${path}.skill`) }),
    ...(value.cost === undefined ? {} : { cost: costOf(value.cost, `${path}.cost`) }),
    ...(value.likelihood === undefined
      ? {}
      : { likelihood: levelOf(value.likelihood, `${path}.likelihood`) }),
    ...(value.mitigations === undefined
      ? {}
      : { mitigations: mitigationList(value.mitigations, `${path}.mitigations`) }),
    ...(value.children === undefined ? {} : { children: nodeList(value.children, `${path}.children`) }),
  };
}

function gateOf(value: unknown, path: string): "and" | "or" | undefined {
  if (value === undefined) return undefined;
  if (value !== "and" && value !== "or") fail(`${path}.gate must be "and" or "or"`);
  return value;
}

function nodeList(value: unknown, path: string): AttackNode[] {
  if (!Array.isArray(value)) fail(`${path} must be a list`);
  return value.map((item, index) => nodeOf(item, `${path}[${index}]`));
}

function mitigationList(value: unknown, path: string): AttackMitigation[] {
  if (!Array.isArray(value)) fail(`${path} must be a list`);
  return value.map((item, index) => mitigationOf(item, `${path}[${index}]`));
}

const ROOT_FIELDS = new Set([
  "goal",
  "label",
  "gate",
  "skill",
  "cost",
  "likelihood",
  "mitigations",
  "children",
  "title",
  "description",
  "direction",
  "audit",
]);

/** Parses an attack-tree JSON document. pytm and Threat Dragon files are not documents. */
export function parseAttackTreeDocument(value: unknown): AttackTreeDocument {
  if (!isRecord(value)) fail("an attack tree document must be a JSON object");
  rejectUnknown(value, ROOT_FIELDS, "attack tree");
  const goal = value.goal === undefined ? undefined : plain(value.goal);
  const label = value.label === undefined ? undefined : plain(value.label);
  if (goal && label) fail("set goal or label, not both");
  if (!goal && !label) fail("an attack tree needs a goal");
  const direction = value.direction;
  if (direction !== undefined && direction !== "auto" && direction !== "down" && direction !== "right")
    fail('direction must be "auto", "down", or "right"');
  return {
    ...(goal ? { goal } : { label }),
    ...(value.gate === undefined ? {} : { gate: gateOf(value.gate, "attack tree") }),
    ...(value.skill === undefined ? {} : { skill: levelOf(value.skill, "skill") }),
    ...(value.cost === undefined ? {} : { cost: costOf(value.cost, "cost") }),
    ...(value.likelihood === undefined ? {} : { likelihood: levelOf(value.likelihood, "likelihood") }),
    ...(value.mitigations === undefined
      ? {}
      : { mitigations: mitigationList(value.mitigations, "mitigations") }),
    ...(value.children === undefined ? {} : { children: nodeList(value.children, "children") }),
    ...(typeof value.title === "string" ? { title: plain(value.title) } : {}),
    ...(typeof value.description === "string" ? { description: plain(value.description) } : {}),
    ...(direction ? { direction } : {}),
    ...(value.audit !== undefined ? { audit: value.audit as Audit } : {}),
  };
}

function slug(label: string, used: Set<string>): string {
  const base =
    label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 36) || "node";
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = `${base}-${n}`;
    n += 1;
  }
  used.add(id);
  return id;
}

function compile(root: AttackNode, goal: boolean, used: Set<string>): ModelNode {
  const children = (root.children ?? []).map((child) => compile(child, false, used));
  const kind: ModelNode["kind"] = goal ? "goal" : children.length === 0 ? "leaf" : root.gate === "and" ? "and" : "or";
  const id = slug(goal ? `goal-${root.label}` : root.label, used);
  const mitigations = (root.mitigations ?? []).map((mitigation, index) => ({
    id: slug(index === 0 ? `${id}-counter` : `${id}-counter-${index + 1}`, used),
    label: mitigation.label,
    controlIds: [...new Set(mitigation.controlIds ?? [])],
  }));
  const controlIds = [...new Set(mitigations.flatMap((mitigation) => mitigation.controlIds))];
  return {
    id,
    label: root.label,
    kind,
    ...(root.skill ? { skill: root.skill } : {}),
    ...(root.cost ? { cost: root.cost } : {}),
    ...(root.likelihood ? { likelihood: root.likelihood } : {}),
    mitigations,
    controlIds,
    children,
  };
}

function attributes(node: ModelNode): string {
  const parts: string[] = [];
  if (node.skill) parts.push(`skill ${node.skill}`);
  if (node.cost) parts.push(`cost ${node.cost}`);
  if (node.likelihood) parts.push(`likely ${node.likelihood}`);
  return parts.join(" · ");
}

function nodeText(node: ModelNode, gate: "and" | "or" | undefined): string {
  const head =
    node.kind === "goal"
      ? `Goal${gate === "and" ? " (AND)" : node.children.length > 0 ? " (OR)" : ""}`
      : node.kind === "and"
        ? "AND"
        : node.kind === "or"
          ? "OR"
          : "";
  const name = clamp(node.label, WRAP, node.kind === "goal" ? GOAL_WEIGHT : WEIGHT);
  const attrs = attributes(node);
  return [head, name, attrs].filter(Boolean).join("\n");
}

function clamp(text: string, wrapAt: number, weight: number): string {
  const lines = wrapText(text, FONT, weight, wrapAt);
  if (lines.length <= MAX_LINES) return lines.join("\n");
  const kept = lines.slice(0, MAX_LINES);
  const last = kept[MAX_LINES - 1] ?? "";
  kept[MAX_LINES - 1] = `${last.replace(/…$/, "").trimEnd()}…`;
  return kept.join("\n");
}

interface Painted {
  width: number;
  height: number;
  texts: { text: string; color: string; fontSize: number; fontWeight: number }[];
}

function paint(text: string, weight: number, minWidth: number, wrapAt: number, color: string): Painted {
  const lines = text.split("\n").flatMap((line) => wrapText(line, FONT, weight, wrapAt));
  const widest = Math.max(0, ...lines.map((line) => measureText(line, FONT, weight)));
  const width = Math.max(minWidth, Math.ceil(widest + 20));
  const height = Math.max(40, Math.ceil(lines.length * lineHeight(FONT) + 18));
  return {
    width,
    height,
    texts: [{ text: lines.join("\n"), color, fontSize: FONT, fontWeight: weight }],
  };
}

function colors(kind: ModelNode["kind"]): { fill: string; border: string; text: string } {
  switch (kind) {
    case "goal":
      return { fill: "#1a365d", border: "#1a365d", text: "#ffffff" };
    case "and":
      return { fill: "#fff2cc", border: "#8a6d1b", text: INK };
    case "or":
      return { fill: "#dae8fc", border: "#2f5597", text: INK };
    case "leaf":
      return { fill: "#ffffff", border: "#4a4a4a", text: INK };
    default: {
      const exhaustive: never = kind;
      return exhaustive;
    }
  }
}

function tagShape(hostId: string, control: string, box: Box): Placed {
  return {
    id: `${hostId}-tag-${control}`,
    role: "tag",
    box,
    element: {
      tag: "Shape",
      id: `${hostId}-tag-${control}`,
      shape: "pill",
      text: control,
      texts: [{ text: control, color: "#3d2352", fontSize: FONT, fontWeight: 600 }],
      bgColor: "#e1d5e7",
      color: "#6b4c7a",
      hostId,
      width: box.w,
      height: box.h,
    },
  };
}

function shape(id: string, painted: Painted, fill: string, border: string, box: Box): ShapeElement {
  return {
    tag: "Shape",
    id,
    shape: "rounded",
    texts: painted.texts,
    bgColor: fill,
    color: border,
    x: 0,
    y: 0,
    width: painted.width,
    height: painted.height,
  };
}

function layoutBlock(
  node: ModelNode,
  gate: "and" | "or" | undefined,
  budget: number,
  direction: "down" | "right",
): Block {
  const tone = colors(node.kind);
  const weight = node.kind === "goal" ? GOAL_WEIGHT : WEIGHT;
  const painted = paint(nodeText(node, gate), weight, MIN_WIDTH, WRAP, tone.text);
  const n = node.children.length;
  const gutter = n > 0 ? 16 + n * LANE : 0;
  const minHeight = n > 0 ? EXIT_INSET * 2 + (n - 1) * LANE : 40;
  const tags = node.controlIds.map((control) => {
    const tag = paint(control, 600, 0, 80, "#3d2352");
    return { control, width: Math.max(tag.width + 16, 72), height: tag.height };
  });
  const tagGap = 8;
  const tagColumn = tags.reduce((max, tag) => Math.max(max, tag.width), 0);
  const tagExtra = tags.length > 0 ? tagGap + tagColumn : 0;
  const tagStack = tags.reduce((sum, tag, index) => sum + tag.height + (index > 0 ? 4 : 0), 0);
  const pageWidth = direction === "right" ? Math.max(painted.width, minHeight) : painted.width;
  const pageHeight =
    direction === "down" ? Math.max(painted.height, minHeight, tagStack) : Math.max(painted.height, 40);
  const padTop = 0;
  const mitigations = node.mitigations.map((mitigation) => ({
    ...mitigation,
    painted: paint(`Counter: ${clamp(mitigation.label, MIT_WRAP, WEIGHT)}`, WEIGHT, MIT_MIN_WIDTH, MIT_WRAP, INK),
  }));
  const mitSpan =
    direction === "right" ? Math.max(pageHeight, 0, ...mitigations.map((item) => item.painted.height)) : pageHeight;

  const childBudget = Math.max(MIN_WIDTH, budget - gutter);
  const children = node.children.map((child) => layoutBlock(child, undefined, childBudget, direction));
  const shelves: Block[][] = [];
  let shelf: Block[] = [];
  let shelfBreadth = 0;
  for (const child of children) {
    const gap = shelf.length > 0 ? SIBLING_GAP : 0;
    if (shelf.length > 0 && shelfBreadth + gap + child.breadth > childBudget) {
      shelves.push(shelf);
      shelf = [child];
      shelfBreadth = child.breadth;
    } else {
      shelf.push(child);
      shelfBreadth += gap + child.breadth;
    }
  }
  if (shelf.length > 0) shelves.push(shelf);

  const tagBreadth =
    direction === "down"
      ? pageWidth + tagExtra
      : mitSpan + (tags.length > 0 ? tagGap + tagStack : 0);
  const clusterBreadth = Math.max(
    tagBreadth,
    ...mitigations.map((item) => (direction === "down" ? item.painted.width : item.painted.height)),
    0,
  );
  const shelvesBreadth = Math.max(0, ...shelves.map((row) => rowBreadth(row)));
  const breadth = Math.max(gutter + clusterBreadth, gutter + shelvesBreadth);

  const placed: Placed[] = [];
  const nodeBox: Box =
    direction === "down"
      ? { u: gutter, v: padTop, w: pageWidth, h: pageHeight }
      : { u: gutter, v: padTop, w: pageHeight, h: pageWidth };
  placed.push({
    id: node.id,
    role: "node",
    box: nodeBox,
    element: {
      ...shape(node.id, painted, tone.fill, tone.border, nodeBox),
      width: pageWidth,
      height: pageHeight,
      ...(node.controlIds.length > 0 ? { controlIds: node.controlIds } : {}),
    },
  });
  if (direction === "down") {
    let tagV = padTop + Math.max(0, (pageHeight - tagStack) / 2);
    tags.forEach((tag) => {
      const box: Box = { u: gutter + pageWidth + tagGap, v: tagV, w: tag.width, h: tag.height };
      tagV += tag.height + 4;
      placed.push(tagShape(node.id, tag.control, box));
    });
  } else {
    let tagU = gutter + mitSpan + tagGap;
    tags.forEach((tag) => {
      const box: Box = { u: tagU, v: padTop, w: tag.height, h: tag.width };
      tagU += tag.height + 4;
      placed.push(tagShape(node.id, tag.control, box));
    });
  }

  let clusterDepth = padTop + (direction === "down" ? pageHeight : pageWidth);
  if (mitigations.length > 0) {
    let cursor = clusterDepth + 8;
    for (const mitigation of mitigations) {
      const box: Box =
        direction === "down"
          ? { u: gutter, v: cursor, w: mitigation.painted.width, h: mitigation.painted.height }
          : { u: gutter, v: cursor, w: mitigation.painted.height, h: mitigation.painted.width };
      placed.push({
        id: mitigation.id,
        role: "mitigation",
        box,
        element: {
          ...shape(mitigation.id, mitigation.painted, "#d5e8d4", "#2d6a2d", box),
          hostId: node.id,
        },
      });
      cursor += (direction === "down" ? mitigation.painted.height : mitigation.painted.width) + 6;
    }
    clusterDepth = cursor - 6;
  }

  const routes: Route[] = [];
  let cursor = clusterDepth;
  shelves.forEach((row, rowIndex) => {
    const gap = 20 + (row.length - 1) * LANE;
    const shelfV = cursor + gap;
    let u = gutter;
    row.forEach((child, index) => {
      const globalIndex = shelves.slice(0, rowIndex).reduce((sum, earlier) => sum + earlier.length, 0) + index;
      shift(child, u, shelfV);
      placed.push(...child.placed);
      routes.push(...child.routes);
      const childNode = child.placed.find((item) => item.id === childNodeId(child)) ?? child.placed[0]!;
      routes.push({
        from: node.id,
        to: childNode.id,
        points: routePoints(nodeBox, childNode.box, globalIndex, shelfV, row.length, index),
      });
      u += child.breadth + SIBLING_GAP;
    });
    cursor = shelfV + rowDepth(row);
  });

  return { breadth, depth: shelves.length > 0 ? cursor : clusterDepth, node: nodeBox, placed, routes };
}

function childNodeId(block: Block): string {
  return block.placed[0]?.id ?? "";
}

function rowBreadth(row: Block[]): number {
  return row.reduce((sum, child, index) => sum + child.breadth + (index > 0 ? SIBLING_GAP : 0), 0);
}

function rowDepth(row: Block[]): number {
  return Math.max(0, ...row.map((child) => child.depth));
}

function shift(block: Block, du: number, dv: number): void {
  // block.node is the same box as the node's placed item, so it moves with the loop.
  for (const item of block.placed) {
    item.box.u += du;
    item.box.v += dv;
  }
  for (const route of block.routes) {
    for (const point of route.points) {
      point.u += du;
      point.v += dv;
    }
  }
}

function routePoints(
  parent: Box,
  child: Box,
  lane: number,
  shelfV: number,
  shelfCount: number,
  shelfIndex: number,
): { u: number; v: number }[] {
  const laneU = 4 + lane * LANE;
  const exitV = parent.v + EXIT_INSET + lane * LANE;
  const busV = shelfV - 12 - (shelfCount - 1 - shelfIndex) * LANE;
  const arriveU = child.u + child.w / 2;
  return [
    { u: parent.u, v: exitV },
    { u: laneU, v: exitV },
    { u: laneU, v: busV },
    { u: arriveU, v: busV },
    { u: arriveU, v: child.v },
  ];
}

interface Banner {
  text: string;
  color: string;
  bgColor: string;
}

function bannerFor(audit: Audit | undefined): Banner | null {
  if (!audit?.classification) return null;
  const names = {
    public: "PUBLIC",
    "customer-shareable": "CUSTOMER-SHAREABLE",
    internal: "INTERNAL",
    confidential: "CONFIDENTIAL",
  } as const;
  const name = names[audit.classification];
  const text = audit.status === "approved" ? name : `${name} · DRAFT`;
  switch (audit.classification) {
    case "public":
      return { text, color: "#1e4620", bgColor: "#d5e8d4" };
    case "customer-shareable":
      return { text, color: "#1f3a5f", bgColor: "#dae8fc" };
    case "internal":
      return { text, color: "#5c4400", bgColor: "#fff2cc" };
    case "confidential":
      return { text, color: "#6b1010", bgColor: "#f8cecc" };
    default: {
      const exhaustive: never = audit.classification;
      return exhaustive;
    }
  }
}

function toPage(u: number, v: number, direction: "down" | "right", drop: number): { x: number; y: number } {
  return direction === "down" ? { x: u, y: v + drop } : { x: v, y: u + drop };
}

function assemble(
  root: ModelNode,
  document: AttackTreeDocument,
  direction: "down" | "right",
  notes: string[],
): Diagram {
  const budget = direction === "down" ? DOWN_BREADTH : RIGHT_BREADTH;
  const block = layoutBlock(root, document.gate, budget, direction);
  const banner = bannerFor(document.audit);
  const drop = banner ? 48 : 0;
  const elements: DiagramElement[] = [];
  if (banner) {
    const bannerBox: TextboxElement = {
      tag: "Textbox",
      id: "classification",
      text: banner.text,
      color: banner.color,
      bgColor: banner.bgColor,
      fontSize: 13,
      fontWeight: 700,
      hAlign: "center",
      x: 0,
      y: 0,
      width: Math.max(220, measureText(banner.text, 13, 700) + 28),
      height: 32,
    };
    elements.push(bannerBox);
  }
  for (const item of block.placed) {
    const origin = toPage(item.box.u, item.box.v, direction, drop);
    const swapped = direction === "right";
    elements.push({
      ...item.element,
      x: origin.x,
      y: origin.y,
      width: swapped ? item.box.h : item.box.w,
      height: swapped ? item.box.w : item.box.h,
    });
  }
  const usedIds = new Set(elements.flatMap((element) => (element.id ? [element.id] : [])));
  const edgeId = (): string => {
    let n = 1;
    while (usedIds.has(`e${n}`)) n += 1;
    const id = `e${n}`;
    usedIds.add(id);
    return id;
  };
  for (const route of block.routes) {
    elements.push({
      tag: "Relationship",
      id: edgeId(),
      from: route.from,
      to: route.to,
      fromPort: direction === "down" ? "left" : "top",
      toPort: direction === "down" ? "top" : "left",
      color: EDGE,
      lineWidth: 1.5,
      endArrowhead: "triangle",
      points: route.points.map((point) => {
        const page = toPage(point.u, point.v, direction, drop);
        return [Math.round(page.x), Math.round(page.y)] as [number, number];
      }),
    });
  }
  const goal = document.goal ?? document.label ?? root.label;
  return {
    title: document.title || goal,
    ...(document.description ? { description: document.description } : {}),
    layout: { mode: "fixed" },
    routing: { mode: "preserve" },
    ...(document.audit ? { audit: document.audit } : {}),
    source: {
      syntax: "attack-tree",
      notes: [
        ...notes,
        direction === "down"
          ? "Laid out top to bottom. AND is every child, OR is any child."
          : "Laid out left to right so the labels stay readable. AND is every child, OR is any child.",
      ],
    },
    elements,
  };
}

function bounds(diagram: Diagram): { width: number; height: number } {
  let width = 0;
  let height = 0;
  for (const element of diagram.elements) {
    if (element.tag === "Relationship" || element.tag === "Divider") continue;
    const x = element.x ?? 0;
    const y = element.y ?? 0;
    const w = "width" in element && typeof element.width === "number" ? element.width : 0;
    const h = "height" in element && typeof element.height === "number" ? element.height : 0;
    width = Math.max(width, x + w);
    height = Math.max(height, y + h);
  }
  return { width, height };
}

function fits(diagram: Diagram): boolean {
  const size = bounds(diagram);
  return size.width <= PAGE_WIDTH && size.height <= PAGE_HEIGHT;
}

function readable(diagram: Diagram): boolean {
  const size = bounds(diagram);
  return size.width <= READABLE_WIDTH && size.height <= READABLE_HEIGHT;
}

function score(diagram: Diagram): number {
  const size = bounds(diagram);
  return size.width / PAGE_WIDTH + size.height / PAGE_HEIGHT;
}

function documentRoot(document: AttackTreeDocument): AttackNode {
  const label = document.goal ?? document.label;
  if (!label) fail("an attack tree needs a goal");
  return {
    label,
    ...(document.gate ? { gate: document.gate } : {}),
    ...(document.skill ? { skill: document.skill } : {}),
    ...(document.cost ? { cost: document.cost } : {}),
    ...(document.likelihood ? { likelihood: document.likelihood } : {}),
    ...(document.mitigations ? { mitigations: document.mitigations } : {}),
    ...(document.children ? { children: document.children } : {}),
  };
}

/** Lays a parsed attack tree out as a diagram-kit diagram. */
export function layoutAttackTree(document: AttackTreeDocument, options: AttackTreeOptions = {}): Diagram {
  const root = compile(documentRoot(document), true, new Set(["classification"]));
  const requested = options.direction ?? document.direction ?? "auto";
  const titled = options.title ? { ...document, title: options.title } : document;
  const draw = (direction: "down" | "right"): Diagram =>
    parseDiagram(assemble(root, titled, direction, titled.notes ?? []));
  if (requested === "down" || requested === "right") return draw(requested);
  const down = draw("down");
  if (fits(down)) return down;
  const right = draw("right");
  if (fits(right)) return right;
  const downOk = readable(down);
  const rightOk = readable(right);
  if (downOk && !rightOk) return down;
  if (rightOk && !downOk) return right;
  return score(right) < score(down) ? right : down;
}

function keyword(line: string): { word: string; rest: string } | null {
  const match = /^(goal|and|or|leaf|mitigate)(?:\s+(.*))?$/i.exec(line);
  if (!match) return null;
  return { word: match[1]!.toLowerCase(), rest: (match[2] ?? "").trim() };
}

function bracket(rest: string, where: string): { label: string; attrs: Record<string, string>; controls: string[] } {
  const match = /^(.*?)(?:\s*\[(.*)\])\s*$/.exec(rest);
  const label = plain(match ? match[1] : rest);
  const attrs: Record<string, string> = {};
  const controls: string[] = [];
  if (!match || match[2] === undefined) return { label, attrs, controls };
  for (const item of match[2].split(",")) {
    const trimmed = item.trim();
    if (!trimmed) continue;
    const pair = /^([A-Za-z]+)\s*:\s*(.+)$/.exec(trimmed);
    if (pair) attrs[pair[1]!.toLowerCase()] = pair[2]!.trim();
    else if (CONTROL_ID.test(trimmed)) controls.push(trimmed);
    else fail(`${where}: "${trimmed}" is not a skill, cost, likelihood, or control ID`);
  }
  return { label, attrs, controls };
}

interface Draft {
  indent: number;
  declared: "goal" | "and" | "or" | "leaf";
  node: AttackNode;
  where: string;
}

/** Parses the indented attack-tree syntax. */
export function parseAttackTreeText(text: string): AttackTreeDocument {
  const root: AttackNode[] = [];
  const stack: Draft[] = [];
  const drafts: Draft[] = [];
  const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const where = `line ${index + 1}`;
    if (raw.includes("\t")) fail(`${where}: use spaces, not tabs`);
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith("#")) return;
    const indent = raw.match(/^ */)?.[0].length ?? 0;
    if (raw[indent] === undefined) return;
    const parsed = keyword(trimmed);
    if (!parsed) fail(`${where}: expected goal, and, or, leaf, or mitigate`);
    const { label, attrs, controls } = bracket(parsed.rest, where);
    if (parsed.word === "mitigate") {
      if (!label) fail(`${where}: a mitigation needs a label`);
      const parent = [...stack].reverse().find((entry) => entry.indent < indent);
      if (!parent) fail(`${where}: indent a mitigation under the step it counters`);
      for (const key of Object.keys(attrs)) {
        if (key !== "control") fail(`${where}: a mitigation only takes control IDs`);
      }
      const fromAttr = attrs.control ? [controlOf(attrs.control, `${where} control`)] : [];
      const ids = [...new Set([...controls, ...fromAttr])];
      const mitigation: AttackMitigation = {
        label,
        ...(ids.length > 0 ? { controlIds: ids } : {}),
      };
      parent.node.mitigations = [...(parent.node.mitigations ?? []), mitigation];
      return;
    }
    if (!label) fail(`${where}: ${parsed.word} needs a label`);
    if (parsed.word === "goal" && (indent !== 0 || root.length > 0 || stack.length > 0))
      fail(`${where}: goal is the root, once, at the first column`);
    if (controls.length > 0 || attrs.control !== undefined)
      fail(`${where}: put control IDs on a mitigate line`);
    const node: AttackNode = { label };
    if (parsed.word === "and" || parsed.word === "or") node.gate = parsed.word;
    if (attrs.gate !== undefined) {
      if (attrs.gate !== "and" && attrs.gate !== "or") fail(`${where}: gate must be and or or`);
      if (node.gate && node.gate !== attrs.gate)
        fail(`${where}: gate ${attrs.gate} conflicts with ${parsed.word}`);
      node.gate = attrs.gate;
    }
    if (attrs.skill !== undefined) node.skill = levelOf(attrs.skill, `${where} skill`);
    if (attrs.cost !== undefined) node.cost = costOf(attrs.cost, `${where} cost`);
    if (attrs.likelihood !== undefined) node.likelihood = levelOf(attrs.likelihood, `${where} likelihood`);
    for (const key of Object.keys(attrs)) {
      if (key !== "skill" && key !== "cost" && key !== "likelihood" && key !== "gate")
        fail(`${where}: unknown attribute "${key}"`);
    }
    while (stack.length > 0 && stack[stack.length - 1]!.indent >= indent) stack.pop();
    if (stack.length === 0) {
      if (root.length > 0) fail(`${where}: only one root`);
      root.push(node);
    } else {
      const parent = stack[stack.length - 1]!;
      parent.node.children = [...(parent.node.children ?? []), node];
    }
    const draft: Draft = { indent, declared: parsed.word as Draft["declared"], node, where };
    drafts.push(draft);
    stack.push(draft);
  });
  if (root.length === 0) fail("the attack tree is empty");
  if (drafts[0]?.declared !== "goal") fail("the attack tree starts with goal at the first column");
  for (const entry of drafts) {
    if ((entry.declared === "and" || entry.declared === "or") && (entry.node.children ?? []).length === 0)
      fail(`${entry.where}: ${entry.declared} needs at least one child`);
    if (entry.declared === "leaf" && (entry.node.children ?? []).length > 0)
      fail(`${entry.where}: a leaf has no children; use and or or`);
  }
  const goal = root[0]!;
  return {
    goal: goal.label,
    ...(goal.gate ? { gate: goal.gate } : {}),
    ...(goal.skill ? { skill: goal.skill } : {}),
    ...(goal.cost ? { cost: goal.cost } : {}),
    ...(goal.likelihood ? { likelihood: goal.likelihood } : {}),
    ...(goal.mitigations ? { mitigations: goal.mitigations } : {}),
    ...(goal.children ? { children: goal.children } : {}),
  };
}

/**
 * Reads an attack tree. JSON is an attack-tree document, a pytm `--json` dump,
 * or an OWASP Threat Dragon model. Anything else is the indented syntax.
 */
export function importAttackTree(text: string, options: AttackTreeOptions = {}): Diagram {
  const body = text.replace(/^\uFEFF/, "").trim();
  if (!body) fail("the attack tree file is empty");
  if (body.startsWith("{") || body.startsWith("[")) {
    let value: unknown;
    try {
      value = JSON.parse(body) as unknown;
    } catch (error) {
      fail(`not valid JSON: ${(error as Error).message}`);
    }
    return importAttackTreeValue(value, options);
  }
  return layoutAttackTree(parseAttackTreeText(body), options);
}

/** Imports whatever attack-tree value this is: the kit's document, pytm, or Threat Dragon. */
export function importAttackTreeValue(value: unknown, options: AttackTreeOptions = {}): Diagram {
  if (isThreatDragon(value)) return layoutAttackTree(threatDragonDocument(value), options);
  if (isPytm(value)) return layoutAttackTree(pytmDocument(value), options);
  if (isAttackDocument(value)) return layoutAttackTree(parseAttackTreeDocument(value), options);
  fail(
    "expected an attack tree (a goal and children), a pytm JSON dump (findings), or an OWASP Threat Dragon model (detail.diagrams)",
  );
}

function isAttackDocument(value: unknown): boolean {
  return isRecord(value) && (typeof value.goal === "string" || typeof value.label === "string");
}

function isThreatDragon(value: unknown): boolean {
  if (!isRecord(value)) return false;
  if (isRecord(value.detail) && Array.isArray(value.detail.diagrams)) return true;
  if (Array.isArray(value.diagrams) && value.diagrams.some((diagram) => isRecord(diagram) && Array.isArray(diagram.cells)))
    return true;
  return false;
}

function isPytm(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(isFinding);
  if (!isRecord(value)) return false;
  if (Array.isArray(value.findings) || Array.isArray(value.threats)) return true;
  return false;
}

function isFinding(value: unknown): boolean {
  if (!isRecord(value)) return false;
  const described = plain(value.description) || plain(value.title) || plain(value.name);
  if (!described) return false;
  return (
    "severity" in value ||
    "likelihood" in value ||
    "mitigations" in value ||
    "mitigation" in value ||
    "target" in value ||
    "SID" in value ||
    "sid" in value ||
    "threat_id" in value
  );
}

function named(value: unknown): string {
  if (typeof value === "string") return plain(value);
  if (Array.isArray(value)) return value.map(named).filter(Boolean).join(" / ");
  if (isRecord(value)) return plain(value.name) || plain(value.id) || "";
  return "";
}

function findingLabel(record: Record<string, unknown>): string {
  return plain(record.description) || plain(record.title) || plain(record.name) || "Untitled threat";
}

function findingMitigations(record: Record<string, unknown>): AttackMitigation[] {
  const raw = record.mitigations ?? record.mitigation;
  const texts = Array.isArray(raw) ? raw.map(plain) : [plain(raw)];
  return texts.filter(Boolean).map((label) => {
    const controls = [...label.matchAll(/\b[A-Z]{2,4}-\d{3}\b/g)].map((match) => match[0]!);
    return { label, ...(controls.length > 0 ? { controlIds: [...new Set(controls)] } : {}) };
  });
}

/** pytm's `python <model>.py --json out.json` writes the model, including `findings`. */
export function pytmDocument(value: unknown): AttackTreeDocument {
  const findings = collectFindings(value);
  if (findings.length === 0) fail("the pytm file has no findings to draw");
  const groups = new Map<string, AttackNode[]>();
  for (const finding of findings) {
    const target = named(finding.target) || "Unassigned";
    const likelihood = softLevel(finding.likelihood) ?? softLevel(finding.severity);
    const node: AttackNode = {
      label: findingLabel(finding),
      ...(likelihood ? { likelihood } : {}),
    };
    const mitigations = findingMitigations(finding);
    if (mitigations.length > 0) node.mitigations = mitigations;
    const list = groups.get(target) ?? [];
    list.push(node);
    groups.set(target, list);
  }
  const modelName = isRecord(value) ? plain(value.name) : "";
  return {
    goal: modelName || "Compromise the modeled system",
    gate: "or",
    description: isRecord(value) ? plain(value.description) : "",
    children: [...groups].map(([target, children]) => ({ label: target, gate: "or" as const, children })),
    notes: [
      "Imported from an OWASP pytm JSON dump. Findings are grouped by target under an OR goal.",
      "Likelihood is the finding's likelihood, or its severity when likelihood is absent. pytm has no skill or cost.",
      "Finding details stay in the source file.",
      "Fetch the file with: python <model>.py --json out.json. Read that file. Do not pass credentials.",
    ],
  };
}

function collectFindings(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter(isFinding) as Record<string, unknown>[];
  if (!isRecord(value)) return [];
  if (Array.isArray(value.findings)) return value.findings.filter(isFinding) as Record<string, unknown>[];
  if (Array.isArray(value.threats) && value.threats.some(isFinding))
    return value.threats.filter(isFinding) as Record<string, unknown>[];
  const found: Record<string, unknown>[] = [];
  const visit = (current: unknown, target: string): void => {
    if (Array.isArray(current)) {
      for (const item of current) visit(item, target);
      return;
    }
    if (!isRecord(current)) return;
    if (isFinding(current)) {
      found.push(current.target ? current : { ...current, target });
      return;
    }
    const name = plain(current.name) || target;
    for (const key of ["threats", "dataflows", "elements", "processes", "actors", "datastores", "assets"]) {
      if (key in current) visit(current[key], name);
    }
  };
  visit(value, "");
  return found;
}

function dragonDiagrams(value: Record<string, unknown>): Record<string, unknown>[] {
  if (isRecord(value.detail) && Array.isArray(value.detail.diagrams))
    return value.detail.diagrams.filter(isRecord);
  if (Array.isArray(value.diagrams)) return value.diagrams.filter(isRecord);
  return [];
}

/** v2 keeps cells on the diagram. A saved v1 model keeps them on diagramJson. */
function dragonCells(diagram: Record<string, unknown>): Record<string, unknown>[] {
  if (Array.isArray(diagram.cells)) return diagram.cells.filter(isRecord);
  const saved = isRecord(diagram.diagramJson) ? diagram.diagramJson : undefined;
  if (saved && Array.isArray(saved.cells)) return saved.cells.filter(isRecord);
  return [];
}

function dragonName(cell: Record<string, unknown>, data: Record<string, unknown>): string {
  const attrs = isRecord(cell.attrs) ? cell.attrs : undefined;
  const text = attrs && isRecord(attrs.text) ? plain(attrs.text.text) : "";
  return plain(data.name) || plain(data.title) || text || plain(cell.name) || "Element";
}

/** OWASP Threat Dragon saves a JSON model. v2 keeps threats on `cells[].data`. v1 keeps them on the cell. */
export function threatDragonDocument(value: unknown): AttackTreeDocument {
  if (!isRecord(value)) fail("a Threat Dragon model is a JSON object");
  const diagrams = dragonDiagrams(value);
  if (diagrams.length === 0) fail("the Threat Dragon model has no diagrams");
  const branches: AttackNode[] = [];
  for (const diagram of diagrams) {
    const elements: AttackNode[] = [];
    for (const cell of dragonCells(diagram)) {
      const data = isRecord(cell.data) ? cell.data : {};
      const nested = Array.isArray(data.threats) ? data.threats.filter(isRecord) : [];
      const direct = Array.isArray(cell.threats) ? cell.threats.filter(isRecord) : [];
      const threats = nested.length > 0 ? nested : direct;
      if (threats.length === 0) continue;
      const leaves = threats.map(dragonLeaf);
      elements.push({
        label: dragonName(cell, data),
        gate: "or",
        children: leaves,
      });
    }
    if (elements.length === 0) continue;
    const title = plain(diagram.title) || plain(diagram.name);
    branches.push(title && diagrams.length > 1 ? { label: title, gate: "or", children: elements } : elements.length === 1 ? elements[0]! : { label: title || "Diagram", gate: "or", children: elements });
  }
  if (branches.length === 0) fail("the Threat Dragon model has no threats");
  const summary = isRecord(value.summary) ? plain(value.summary.title) : "";
  const notes = [
    "Imported from an OWASP Threat Dragon JSON model (v1 or v2). Each element with threats is an OR node.",
    "Severity is drawn as likelihood. A STRIDE type is prefixed onto the title when the title does not already contain it.",
    "Save or download the model (File > Save, or Download). There is no API and no credential.",
  ];
  const single = branches.length === 1 ? branches[0] : undefined;
  if (single && single.children && !summary)
    return { goal: single.label, gate: "or", children: single.children, notes };
  return { goal: summary || "Compromise the modeled system", gate: "or", children: branches, notes };
}

function dragonLeaf(threat: Record<string, unknown>): AttackNode {
  const type = plain(threat.type);
  const title = plain(threat.title) || plain(threat.description) || "Untitled threat";
  const label = type && !title.toLowerCase().includes(type.toLowerCase()) ? `${type}: ${title}` : title;
  const severity = softLevel(threat.severity);
  const mitigation = plain(threat.mitigation);
  const node: AttackNode = { label, ...(severity ? { likelihood: severity } : {}) };
  if (mitigation) {
    const controls = [...mitigation.matchAll(/\b[A-Z]{2,4}-\d{3}\b/g)].map((match) => match[0]!);
    node.mitigations = [{ label: mitigation, ...(controls.length > 0 ? { controlIds: [...new Set(controls)] } : {}) }];
  }
  return node;
}
