import { elementLabel } from "./audit.js";
import { type DrawioPage, drawioPages, importDrawio } from "./drawio.js";
import { type Diagram, type DiagramElement, parseDiagram } from "./schema.js";

/**
 * Keys that change what a diagram says. Everything else (coordinates, sizes,
 * routes, fonts) is layout and does not show up in a diff.
 */
const SEMANTIC_KEYS = [
  "tag",
  "label",
  "containerId",
  "hostId",
  "from",
  "to",
  "role",
  "dataClass",
  "protection",
  "protocol",
  "controlIds",
  "evidence",
  "citations",
  "icon",
  "shape",
  "color",
  "borderStyle",
  "lineStyle",
  "startArrowhead",
  "endArrowhead",
] as const;

/** Fields shown beside an added or removed element. */
const SUMMARY_KEYS = [
  "role",
  "dataClass",
  "protection",
  "protocol",
  "controlIds",
  "containerId",
  "hostId",
] as const;

export interface FieldChange {
  field: string;
  before?: unknown;
  after?: unknown;
}

export interface ElementSummary {
  id: string;
  tag: DiagramElement["tag"];
  label: string;
  fields: Record<string, unknown>;
}

export interface ElementChange extends ElementSummary {
  changes: FieldChange[];
}

export interface DiagramDiff {
  /** Changes to the title and the audit block. */
  diagram: FieldChange[];
  added: ElementSummary[];
  removed: ElementSummary[];
  changed: ElementChange[];
}

function semantic(element: DiagramElement): Record<string, unknown> {
  const source: Record<string, unknown> = {
    ...element,
    label: elementLabel(element),
  };
  return Object.fromEntries(
    SEMANTIC_KEYS.flatMap((key) =>
      source[key] === undefined || source[key] === "" ? [] : [[key, source[key]]],
    ),
  );
}

function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function summary(element: DiagramElement): ElementSummary {
  const fields = semantic(element);
  return {
    id: element.id,
    tag: element.tag,
    label: elementLabel(element),
    fields: Object.fromEntries(
      [
        ...(element.tag === "Relationship" ? (["from", "to"] as const) : []),
        ...SUMMARY_KEYS,
      ].flatMap((key) => (fields[key] === undefined ? [] : [[key, fields[key]]])),
    ),
  };
}

function fieldChanges(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  prefix = "",
): FieldChange[] {
  const order = SEMANTIC_KEYS as readonly string[];
  const rank = (key: string): number => (order.includes(key) ? order.indexOf(key) : order.length);
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort(
    (a, b) => rank(a) - rank(b),
  );
  return keys.flatMap((key) =>
    same(before[key], after[key])
      ? []
      : [{ field: `${prefix}${key}`, before: before[key], after: after[key] }],
  );
}

/**
 * Lists what changed between two versions of a diagram, matching elements by
 * id: added and removed elements, and for the rest, changes to labels,
 * containment, endpoints, roles, data classes, protection, protocols, control
 * IDs, evidence, citations, and styling that carries meaning. Moving or resizing
 * an element is not a change.
 */
export function diffDiagrams(before: Diagram, after: Diagram): DiagramDiff {
  const diagram = [
    ...fieldChanges({ title: before.title }, { title: after.title }),
    ...fieldChanges(
      (before.audit ?? {}) as Record<string, unknown>,
      (after.audit ?? {}) as Record<string, unknown>,
      "audit.",
    ),
  ];
  const old = new Map(before.elements.map((element) => [element.id, element]));
  const now = new Map(after.elements.map((element) => [element.id, element]));
  const added = after.elements.filter((element) => !old.has(element.id)).map(summary);
  const removed = before.elements.filter((element) => !now.has(element.id)).map(summary);
  const changed = after.elements.flatMap((element) => {
    const previous = old.get(element.id);
    if (!previous) return [];
    const changes = fieldChanges(semantic(previous), semantic(element));
    return changes.length > 0 ? [{ ...summary(element), changes }] : [];
  });
  return { diagram, added, removed, changed };
}

function show(value: unknown): string {
  return value === undefined ? "(unset)" : JSON.stringify(value);
}

function heading(element: ElementSummary): string {
  return `${element.tag} ${element.id}${element.label ? ` ${JSON.stringify(element.label)}` : ""}`;
}

function details(fields: Record<string, unknown>): string {
  const parts = Object.entries(fields).map(
    ([key, value]) => `${key}: ${Array.isArray(value) ? value.join(", ") : String(value)}`,
  );
  return parts.length > 0 ? ` (${parts.join("; ")})` : "";
}

/** Plain-text report of a diff, one line per change, for a reviewer or an audit trail. */
export function formatDiff(diff: DiagramDiff): string {
  const lines = [
    ...diff.diagram.map(
      (change) => `${change.field}: ${show(change.before)} -> ${show(change.after)}`,
    ),
    ...diff.added.map((element) => `+ ${heading(element)}${details(element.fields)}`),
    ...diff.removed.map((element) => `- ${heading(element)}${details(element.fields)}`),
    ...diff.changed.flatMap((element) => [
      `~ ${heading(element)}`,
      ...element.changes.map(
        (change) => `    ${change.field}: ${show(change.before)} -> ${show(change.after)}`,
      ),
    ]),
  ];
  return lines.length > 0 ? lines.join("\n") : "no changes";
}

function pageName(page: DrawioPage, index: number): string {
  return page.name ?? `Page-${index + 1}`;
}

function scopeDiff(diff: DiagramDiff, page: string): DiagramDiff {
  const qualify = (element: ElementSummary): ElementSummary => ({ ...element, id: `${page}/${element.id}` });
  return {
    diagram: diff.diagram.map((change) => ({ ...change, field: `${page}.${change.field}` })),
    added: diff.added.map(qualify),
    removed: diff.removed.map(qualify),
    changed: diff.changed.map((element) => ({ ...qualify(element), changes: element.changes })),
  };
}

/**
 * Diffs two draw.io files. One page is compared as a single diagram. Several
 * pages are compared in order, and each change is named with its page, so an
 * edit on a later page is not dropped and a cell id reused on another page
 * does not match the first. `page` compares that page only, by 1-based number
 * or by name.
 */
export function diffDrawioDocuments(
  beforeXml: string,
  afterXml: string,
  page?: number | string,
): DiagramDiff {
  if (page !== undefined) return diffDiagrams(importDrawio(beforeXml, { page }), importDrawio(afterXml, { page }));
  const beforePages = drawioPages(beforeXml);
  const afterPages = drawioPages(afterXml);
  if (beforePages.length <= 1 && afterPages.length <= 1)
    return diffDiagrams(importDrawio(beforeXml), importDrawio(afterXml));

  const beforeNames = beforePages.map(pageName);
  const afterNames = afterPages.map(pageName);
  const blank = parseDiagram({ elements: [] });
  // The import titles a diagram after its page, and `pages` already reports page names.
  const pageAt = (xml: string, index: number): Diagram => {
    const { title: _title, ...rest } = importDrawio(xml, { page: index + 1 });
    return rest;
  };
  const count = Math.max(beforePages.length, afterPages.length);
  const parts: DiagramDiff[] = [];
  for (let index = 0; index < count; index++) {
    const before = index < beforePages.length ? pageAt(beforeXml, index) : blank;
    const after = index < afterPages.length ? pageAt(afterXml, index) : blank;
    const name = afterPages[index]?.name ?? beforePages[index]?.name ?? `Page-${index + 1}`;
    parts.push(scopeDiff(diffDiagrams(before, after), `${index + 1} ${name}`));
  }
  return {
    diagram: [
      ...(same(beforeNames, afterNames) ? [] : [{ field: "pages", before: beforeNames, after: afterNames }]),
      ...parts.flatMap((part) => part.diagram),
    ],
    added: parts.flatMap((part) => part.added),
    removed: parts.flatMap((part) => part.removed),
    changed: parts.flatMap((part) => part.changed),
  };
}

function markdownHeading(element: ElementSummary): string {
  return `${element.tag} \`${element.id}\`${element.label ? ` ${JSON.stringify(element.label)}` : ""}`;
}

/**
 * Markdown change log of a diff: diagram fields, then added, removed, and
 * changed elements. Layout-only edits read as no changes, same as `formatDiff`.
 */
export function formatDiffMarkdown(diff: DiagramDiff): string {
  const parts = [
    diff.diagram.length > 0
      ? `${diff.diagram.length} diagram field${diff.diagram.length === 1 ? "" : "s"}`
      : "",
    diff.added.length > 0 ? `${diff.added.length} added` : "",
    diff.removed.length > 0 ? `${diff.removed.length} removed` : "",
    diff.changed.length > 0 ? `${diff.changed.length} changed` : "",
  ].filter((part) => part !== "");
  if (parts.length === 0) return "# Diagram change log\n\nNo changes.";
  const lines = ["# Diagram change log", "", `${parts.join(", ")}.`, ""];
  if (diff.diagram.length > 0) {
    lines.push("## Diagram", "");
    for (const change of diff.diagram)
      lines.push(`- **${change.field}:** ${show(change.before)} -> ${show(change.after)}`);
    lines.push("");
  }
  if (diff.added.length > 0) {
    lines.push("## Added", "");
    for (const element of diff.added)
      lines.push(`- ${markdownHeading(element)}${details(element.fields)}`);
    lines.push("");
  }
  if (diff.removed.length > 0) {
    lines.push("## Removed", "");
    for (const element of diff.removed)
      lines.push(`- ${markdownHeading(element)}${details(element.fields)}`);
    lines.push("");
  }
  if (diff.changed.length > 0) {
    lines.push("## Changed", "");
    for (const element of diff.changed) {
      lines.push(`### ${markdownHeading(element)}`, "");
      for (const change of element.changes)
        lines.push(`- **${change.field}:** ${show(change.before)} -> ${show(change.after)}`);
      lines.push("");
    }
  }
  return lines.join("\n").replace(/\n+$/, "");
}
