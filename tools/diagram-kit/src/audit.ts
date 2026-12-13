import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

import type { Issue } from "./check.js";
import type { Citation, DataClass, Diagram, DiagramElement as Element } from "./schema.js";

/** The default control register path, relative to the repository root. */
export const CONTROLS_CSV = "controls/common-controls.csv";

/** Flow color for each data class in the default house style. */
export const DATA_CLASS_COLORS: Record<DataClass, string> = {
  "customer-content": "#d79b00",
  personal: "#9673a6",
  credentials: "#b85450",
  telemetry: "#2f6fad",
  public: "#777777",
};

const FRAMEWORK_COLUMNS: Record<string, string> = {
  "SOC 2 TSC Criteria": "SOC 2",
  "ISO 27001:2022": "ISO 27001",
  "ISO 42001": "ISO 42001",
};

const BANNERS: Record<string, string> = {
  public: "PUBLIC",
  "customer-shareable": "CUSTOMER-SHAREABLE",
  internal: "INTERNAL",
  confidential: "CONFIDENTIAL",
};

/** Longest review window, matching the library's annual reverification. */
export const MAX_REVIEW_DAYS = 366;

const CONTROL_ID = /^[A-Z]{2,4}-\d{3}$/;

const BOUNDARY_ROLES = new Set(["trust-boundary", "authorization-boundary"]);

/**
 * Eraser syntax whose dashed connectors are the notation, not a GRC role:
 * sequence return messages, BPMN message flows, and optional ERD relations.
 * Lifelines are dividers, which are not checked here. A dashed group or shape
 * on the same diagram still needs a role, and a dashed connector in a cloud
 * architecture or flowchart import does too.
 */
const NOTATION_SYNTAX = new Set(["sequence", "bpmn", "erd"]);

export interface AuditOptions {
  /** Directory the diagram file is in; citation paths resolve from the repository root above it. */
  baseDir?: string;
  /** Repository root. Found by walking up from `baseDir` to the directory holding the control register. */
  repoRoot?: string;
  /** Fail drafts, missing approvers, and expired reviews, for a diagram handed to an auditor. */
  forAudit?: boolean;
  /** Overrides the current date, for tests. */
  today?: Date;
}

export type FrameworkMappings = Map<string, Map<string, Set<string>>>;

/** Walks up from `start` to the directory that holds the control register. */
export function findRepoRoot(start: string): string | undefined {
  let current = resolve(start);
  for (;;) {
    if (existsSync(join(current, CONTROLS_CSV))) return current;
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else field += char;
  }
  if (field !== "" || row.length > 0) rows.push([...row, field]);
  return rows;
}

/** Reads framework criteria per control ID from the control register. */
export function loadFrameworkMappings(csvPath: string): FrameworkMappings {
  const [header = [], ...rows] = parseCsv(readFileSync(csvPath, "utf8"));
  const idColumn = header.indexOf("Control ID");
  const mappings: FrameworkMappings = new Map();
  for (const row of rows) {
    const id = row[idColumn]?.trim() ?? "";
    if (!/^[A-Z]{2,4}-\d{3}$/.test(id)) continue;
    const frameworks = new Map<string, Set<string>>();
    header.forEach((column, index) => {
      const framework = FRAMEWORK_COLUMNS[column];
      if (!framework) return;
      const criteria = (row[index] ?? "")
        .split(",")
        .map((criterion) => criterion.trim())
        .filter(Boolean);
      frameworks.set(framework, new Set(criteria));
    });
    mappings.set(id, frameworks);
  }
  return mappings;
}

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

function describe(citation: Citation): string {
  return `${citation.path} lines ${citation.lines}`;
}

/** Re-reads a cited file and says why the citation no longer holds, or undefined when it does. */
export function staleCitation(citation: Citation, root: string): string | undefined {
  const target = resolve(root, citation.path);
  if (!existsSync(target) || !statSync(target).isFile())
    return `cites ${citation.path}, which does not exist`;
  const [start, end = start] = String(citation.lines).split("-").map(Number) as [number, number?];
  const lines = readFileSync(target, "utf8").split(/\r?\n/);
  if (lines.at(-1) === "") lines.pop();
  if (start < 1 || end < start || end > lines.length)
    return `cites ${describe(citation)}, but the file has ${lines.length} lines`;
  const quote = collapse(citation.quote);
  if (collapse(lines.slice(start - 1, end).join(" ")).includes(quote)) return undefined;
  const found = lines.flatMap((line, index) => (collapse(line).includes(quote) ? [index + 1] : []));
  const hint =
    found.length > 0
      ? `; it is now at line ${found.slice(0, 3).join(", ")}`
      : "; the quote is no longer in the file";
  return `is stale: ${describe(citation)} no longer say "${quote.slice(0, 80)}"${hint}`;
}

/** Normalizes an exhibit caption or filed file name so the two compare equal. */
export function exhibitKey(name: string): string {
  return basename(name.trim())
    .replace(/\.[A-Za-z0-9]{2,5}$/, "")
    .replace(/^\d+-[A-Z]{2,4}-\d{3}-/, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/(?: \d{1,3})+$/, "");
}

function filedFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return filedFiles(path);
    return entry.name.toLowerCase().endsWith(".md") ? [] : [entry.name];
  });
}

/** Exhibit names an exhibits.md knows: its "already filed at" captions plus every filed file beside it. */
export function exhibitNames(exhibitsPath: string): Set<string> {
  const names = new Set<string>();
  for (const match of readFileSync(exhibitsPath, "utf8").matchAll(
    /^- `([^`]+)` is already filed at `[^`]+`/gm,
  ))
    names.add(exhibitKey(match[1]!));
  for (const file of filedFiles(dirname(exhibitsPath))) names.add(exhibitKey(file));
  return names;
}

/** The text an element shows: a group title, icon or shape text, or a connector label. */
export function elementLabel(element: Element): string {
  switch (element.tag) {
    case "Group":
      return typeof element.title === "object" ? element.title.text : (element.title ?? "");
    case "Icon":
      return (element.texts ?? []).map((text) => text.text).join(" ");
    case "Shape":
      return element.text ?? (element.texts ?? []).map((text) => text.text).join(" ");
    case "Textbox":
      return element.text;
    case "Divider":
    case "Relationship":
      return element.label ?? "";
    default: {
      const exhaustive: never = element;
      throw new Error(`unknown element ${JSON.stringify(exhaustive)}`);
    }
  }
}

function isDashed(element: Element): boolean {
  if (element.tag === "Relationship")
    return element.lineStyle === "dashed" || element.lineStyle === "dotted";
  if (element.tag === "Group" || element.tag === "Shape")
    return element.borderStyle === "dashed" || element.borderStyle === "dotted";
  return false;
}

function notationDash(diagram: Diagram, element: Element): boolean {
  if (element.tag !== "Relationship") return false;
  const source = diagram.source;
  if (!source || typeof source !== "object") return false;
  const record = source as { tool?: unknown; syntax?: unknown };
  return record.tool === "eraser" && typeof record.syntax === "string" && NOTATION_SYNTAX.has(record.syntax);
}

function isValidIsoDay(value: string): boolean {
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

function daysBetween(from: string, to: string): number {
  if (!isValidIsoDay(from) || !isValidIsoDay(to)) return Number.NaN;
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export interface EvidenceFreshness {
  /** Null when the exhibit has no verified date. */
  fresh: boolean | null;
  ageDays?: number;
  /** Why it is not fresh. */
  problem?: string;
}

/** Whether an exhibit's verified date is still inside the annual review window. */
export function evidenceFreshness(
  verified: string | undefined,
  today: string,
  lastVerified?: string,
): EvidenceFreshness {
  if (!verified) return { fresh: null };
  if (!isValidIsoDay(verified))
    return { fresh: false, problem: `has invalid verified date "${verified}"; expected a valid YYYY-MM-DD calendar date` };
  if (!isValidIsoDay(today))
    return { fresh: false, problem: `could not compare verified date "${verified}" against invalid date "${today}"` };
  if (verified > today)
    return { fresh: false, problem: `was verified on ${verified}, which is in the future` };
  const ageDays = daysBetween(verified, today);
  if (!Number.isFinite(ageDays))
    return { fresh: false, problem: `has invalid verified date "${verified}"; expected a valid YYYY-MM-DD calendar date` };
  if (ageDays > MAX_REVIEW_DAYS)
    return {
      fresh: false,
      ageDays,
      problem: `was verified on ${verified}, ${ageDays} days ago; evidence older than a year needs a fresh exhibit`,
    };
  if (lastVerified && isValidIsoDay(lastVerified) && verified > lastVerified)
    return {
      fresh: false,
      ageDays,
      problem: `was verified on ${verified}, after the diagram's lastVerified ${lastVerified}; reverify the diagram`,
    };
  return { fresh: true, ageDays };
}

/**
 * A control tag is a shape or text box whose whole label is one control ID and
 * that does not carry `controlIds` of its own (those belong on the host step).
 */
export function controlTagId(element: Element): string | undefined {
  if (element.tag !== "Shape" && element.tag !== "Textbox") return undefined;
  if (element.tag === "Shape" && (element.controlIds?.length ?? 0) > 0) return undefined;
  const label = elementLabel(element).trim();
  return CONTROL_ID.test(label) ? label : undefined;
}

function checkMetadata(diagram: Diagram, options: AuditOptions, issues: Issue[]): void {
  const { audit } = diagram;
  const forAudit = Boolean(options.forAudit);
  if (!audit) {
    if (forAudit)
      issues.push({
        level: "error",
        code: "audit-metadata",
        message:
          "the diagram has no audit block; add status, owner, approver, lastVerified, and expires",
        ids: [],
      });
    return;
  }
  const error = (code: Issue["code"], message: string): void => {
    issues.push({ level: "error", code, message, ids: [] });
  };
  if (audit.status === "approved" && !audit.approver?.length)
    error("audit-metadata", "audit.status is approved but audit.approver names no one");
  if (forAudit && audit.status !== "approved")
    error(
      "audit-not-approved",
      `audit.status is ${audit.status ?? "unset"}; an auditor gets approved diagrams only. ` +
        "Leave status draft until a person approves the diagram, and do not set approved to make this check pass. " +
        "When they do, set owner, approver, lastVerified (YYYY-MM-DD), and expires (at most 12 months later)",
    );
  if (forAudit) {
    for (const field of ["owner", "lastVerified", "expires"] as const)
      if (!audit[field]) error("audit-metadata", `audit.${field} is required for --for-audit`);
    if (!audit.approver?.length)
      error("audit-metadata", "audit.approver is required for --for-audit");
  }
  const today = isoDay(options.today ?? new Date());
  const validLastVerified = audit.lastVerified ? isValidIsoDay(audit.lastVerified) : false;
  const validExpires = audit.expires ? isValidIsoDay(audit.expires) : false;
  if (audit.lastVerified && !validLastVerified)
    error("audit-metadata", `audit.lastVerified ${audit.lastVerified} is not a valid calendar date`);
  else if (audit.lastVerified && audit.lastVerified > today)
    error("audit-metadata", `audit.lastVerified ${audit.lastVerified} is in the future`);
  if (audit.expires && !validExpires)
    error("audit-metadata", `audit.expires ${audit.expires} is not a valid calendar date`);
  if (validLastVerified && validExpires) {
    const days = daysBetween(audit.lastVerified!, audit.expires!);
    if (days <= 0) error("audit-metadata", "audit.expires must be after audit.lastVerified");
    else if (days > MAX_REVIEW_DAYS)
      error(
        "audit-metadata",
        `audit.expires is ${days} days after audit.lastVerified; reverify at least yearly`,
      );
  }
  if (validExpires && audit.expires! < today)
    issues.push({
      level: forAudit ? "error" : "warning",
      code: "audit-metadata",
      message: `the review expired on ${audit.expires}; reverify the diagram against its sources`,
      ids: [],
    });

  if (audit.classification) {
    const banner = BANNERS[audit.classification]!;
    const bannerBox = diagram.elements.find(
      (element) => element.tag === "Textbox" && element.text.toUpperCase().includes(banner),
    );
    if (!bannerBox)
      error(
        "audit-metadata",
        `audit.classification is ${audit.classification} but no textbox shows a ${banner} banner`,
      );
    else if (audit.status) {
      const saysDraft = elementLabel(bannerBox).toUpperCase().includes("DRAFT");
      if (saysDraft !== (audit.status === "draft"))
        error(
          "audit-metadata",
          audit.status === "draft"
            ? `the ${banner} banner must say DRAFT while audit.status is draft`
            : `the ${banner} banner still says DRAFT but audit.status is approved`,
        );
    }
  }
}

function checkRoles(diagram: Diagram, issues: Issue[]): void {
  for (const element of diagram.elements) {
    const role = element.tag === "Divider" ? undefined : element.role;
    if (isDashed(element) && !role && !notationDash(diagram, element))
      issues.push({
        level: "warning",
        code: "dashed-without-role",
        message: `${element.id} is dashed or dotted with no role; the stroke alone does not say what it means, so set role (trust-boundary, inherited, out-of-scope, external, or unverified)`,
        ids: [element.id],
      });
    if (role && BOUNDARY_ROLES.has(role) && element.tag !== "Group")
      issues.push({
        level: "error",
        code: "role-conflict",
        message: `${element.id} has role ${role}, which only a Group can have`,
        ids: [element.id],
      });
    const text = elementLabel(element);
    if (role === "unverified" && /\b(trust|authorization) boundary\b/i.test(text))
      issues.push({
        level: "error",
        code: "role-conflict",
        message: `${element.id} is labeled as a boundary but has role unverified; use role trust-boundary or authorization-boundary`,
        ids: [element.id],
      });
    if (role && role !== "unverified" && /\(unverified\)/i.test(text))
      issues.push({
        level: "error",
        code: "role-conflict",
        message: `${element.id} says (unverified) but has role ${role}; set role unverified`,
        ids: [element.id],
      });
  }
}

function checkDataClasses(diagram: Diagram, issues: Issue[]): void {
  for (const element of diagram.elements) {
    if (element.tag !== "Relationship" || !element.dataClass) continue;
    const expected = DATA_CLASS_COLORS[element.dataClass];
    if (element.color?.toLowerCase() !== expected)
      issues.push({
        level: "warning",
        code: "data-class-color",
        message: `${element.id} carries ${element.dataClass} data, so color it ${expected}${element.color ? `, not ${element.color}` : ""}`,
        ids: [element.id],
      });
  }
}

function checkBoundary(diagram: Diagram, issues: Issue[]): void {
  if (diagram.audit?.type !== "boundary") return;
  const boundaries = diagram.elements.filter(
    (element) => element.tag === "Group" && element.role === "authorization-boundary",
  );
  if (boundaries.length !== 1) {
    issues.push({
      level: "error",
      code: "boundary-scope",
      message: `a boundary diagram needs exactly one Group with role authorization-boundary; found ${boundaries.length}`,
      ids: boundaries.map((boundary) => boundary.id),
    });
    return;
  }
  const boundary = boundaries[0]!;
  const parent = new Map<string, string | undefined>();
  for (const element of diagram.elements)
    if (element.tag !== "Relationship") parent.set(element.id, element.containerId);
  const inside = (id: string): boolean => {
    const seen = new Set<string>();
    for (
      let current: string | undefined = id;
      current && !seen.has(current);
      current = parent.get(current)
    ) {
      if (current === boundary.id) return true;
      seen.add(current);
    }
    return false;
  };
  const crossing = diagram.elements.filter(
    (element) => element.tag === "Relationship" && inside(element.from) !== inside(element.to),
  );
  for (const flow of crossing)
    if (flow.tag === "Relationship" && !flow.protocol)
      issues.push({
        level: "error",
        code: "boundary-scope",
        message: `${flow.id} crosses the authorization boundary but has no protocol`,
        ids: [flow.id],
      });
  if (crossing.length === 0)
    issues.push({
      level: "error",
      code: "boundary-scope",
      message: `no connector crosses the authorization boundary ${boundary.id}; draw each interconnection`,
      ids: [boundary.id],
    });
}

function checkControls(diagram: Diagram, root: string | undefined, issues: Issue[]): void {
  const shapes = diagram.elements.filter((element) => element.tag === "Shape");
  const used = shapes.flatMap((shape) => (shape.tag === "Shape" ? (shape.controlIds ?? []) : []));
  const mapped = diagram.audit?.mappings ?? {};
  if (used.length === 0 && Object.keys(mapped).length === 0) return;
  const csv = root ? join(root, CONTROLS_CSV) : undefined;
  if (!csv || !existsSync(csv)) {
    issues.push({
      level: "warning",
      code: "unknown-control",
      message: `cannot find ${CONTROLS_CSV} above the diagram, so control IDs and mappings were not checked`,
      ids: [],
    });
    return;
  }
  const register = loadFrameworkMappings(csv);
  for (const shape of shapes) {
    if (shape.tag !== "Shape") continue;
    for (const id of shape.controlIds ?? [])
      if (!register.has(id))
        issues.push({
          level: "error",
          code: "unknown-control",
          message: `${shape.id} names ${id}, which is not in ${CONTROLS_CSV}`,
          ids: [shape.id],
        });
  }
  for (const [control, frameworks] of Object.entries(mapped)) {
    const known = register.get(control);
    if (!known) {
      issues.push({
        level: "error",
        code: "unknown-control",
        message: `audit.mappings names ${control}, which is not in ${CONTROLS_CSV}`,
        ids: [],
      });
      continue;
    }
    for (const [framework, criteria] of Object.entries(frameworks)) {
      const allowed = known.get(framework);
      if (!allowed) {
        issues.push({
          level: "error",
          code: "framework-mapping",
          message: `audit.mappings.${control} names framework "${framework}"; use ${[...known.keys()].join(", ")}`,
          ids: [],
        });
        continue;
      }
      for (const criterion of criteria)
        if (!allowed.has(criterion))
          issues.push({
            level: "error",
            code: "framework-mapping",
            message: `${framework} ${criterion} is not mapped to ${control} in ${CONTROLS_CSV}`,
            ids: [],
          });
    }
  }
}

function checkCitations(diagram: Diagram, root: string, issues: Issue[]): void {
  const cited: { citation: Citation; where: string; ids: string[] }[] = [
    ...(diagram.audit?.citations ?? []).map((citation, index) => ({
      citation,
      where: `audit.citations[${index}]`,
      ids: [],
    })),
    ...diagram.elements.flatMap((element) =>
      element.tag === "Divider"
        ? []
        : (element.citations ?? []).map((citation) => ({
            citation,
            where: element.id,
            ids: [element.id],
          })),
    ),
  ];
  for (const { citation, where, ids } of cited) {
    const problem = staleCitation(citation, root);
    if (problem)
      issues.push({
        level: "error",
        code: "stale-citation",
        message: `${where} ${problem}`,
        ids,
      });
  }
}

function checkHosts(diagram: Diagram, issues: Issue[]): void {
  const byId = new Map(diagram.elements.map((element) => [element.id, element]));
  const tagsByHost = new Map<string, { id: string; control: string }[]>();
  for (const element of diagram.elements) {
    if (element.tag === "Relationship" || element.tag === "Divider") continue;
    const control = controlTagId(element);
    if (control && !element.hostId) {
      issues.push({
        level: "error",
        code: "unbound-tag",
        message: `${element.id} is a ${control} tag with no hostId; set hostId to the shape it labels`,
        ids: [element.id],
      });
      continue;
    }
    if (!element.hostId) continue;
    if (element.hostId === element.id) {
      issues.push({
        level: "error",
        code: "missing-host",
        message: `${element.id} has hostId "${element.id}", which is itself`,
        ids: [element.id],
      });
      continue;
    }
    const host = byId.get(element.hostId);
    if (!host || host.tag === "Relationship" || host.tag === "Divider") {
      issues.push({
        level: "error",
        code: "missing-host",
        message: `${element.id} has hostId "${element.hostId}", which is not a shape on the diagram`,
        ids: [element.id],
      });
      continue;
    }
    if (host.hostId) {
      issues.push({
        level: "error",
        code: "missing-host",
        message: `${element.id} has hostId "${element.hostId}", which is itself a tag; bind the tag to the shape it labels`,
        ids: [element.id, host.id],
      });
      continue;
    }
    if (!control) continue;
    if (host.tag !== "Shape") {
      issues.push({
        level: "error",
        code: "tag-control",
        message: `${element.id} is a ${control} tag on ${host.id}, which is not a shape; put controlIds on the shape it labels`,
        ids: [element.id, host.id],
      });
      continue;
    }
    const list = tagsByHost.get(host.id) ?? [];
    list.push({ id: element.id, control });
    tagsByHost.set(host.id, list);
  }
  for (const [hostId, tags] of tagsByHost) {
    const host = byId.get(hostId);
    if (!host || host.tag !== "Shape") continue;
    const listed = new Set(host.controlIds ?? []);
    const seen = new Map<string, string[]>();
    for (const tag of tags) {
      const ids = seen.get(tag.control) ?? [];
      ids.push(tag.id);
      seen.set(tag.control, ids);
    }
    for (const [control, ids] of [...seen].sort((a, b) => a[0].localeCompare(b[0]))) {
      if (ids.length > 1)
        issues.push({
          level: "error",
          code: "tag-control",
          message: `${ids.join(" and ")} both say ${control} on ${hostId}`,
          ids: [...ids, hostId],
        });
      if (!listed.has(control))
        issues.push({
          level: "error",
          code: "tag-control",
          message: `${ids[0]} says ${control} but ${hostId} does not list it in controlIds`,
          ids: [ids[0]!, hostId],
        });
    }
    for (const control of [...listed].sort())
      if (!seen.has(control))
        issues.push({
          level: "error",
          code: "tag-control",
          message: `${hostId} lists ${control} but no control tag bound with hostId names it`,
          ids: [hostId],
        });
  }
}

function checkEvidenceFreshness(diagram: Diagram, options: AuditOptions, issues: Issue[]): void {
  const today = isoDay(options.today ?? new Date());
  const forAudit = Boolean(options.forAudit);
  for (const element of diagram.elements) {
    if (element.tag !== "Shape" || !element.evidence) continue;
    const { exhibit, verified } = element.evidence;
    const freshness = evidenceFreshness(verified, today, diagram.audit?.lastVerified);
    if (freshness.fresh === null) {
      if (forAudit)
        issues.push({
          level: "warning",
          code: "stale-evidence",
          message: `${element.id} evidence "${exhibit}" has no verified date`,
          ids: [element.id],
        });
      continue;
    }
    if (freshness.fresh) continue;
    const invalid = !verified || !isValidIsoDay(verified);
    const future = !invalid && verified > today;
    issues.push({
      level: invalid || future || forAudit ? "error" : "warning",
      code: "stale-evidence",
      message: `${element.id} evidence "${exhibit}" ${freshness.problem}`,
      ids: [element.id],
    });
  }
}

function checkEvidence(diagram: Diagram, root: string, issues: Issue[]): void {
  for (const element of diagram.elements) {
    if (element.tag !== "Shape" || !element.evidence?.source) continue;
    const { exhibit, source } = element.evidence;
    const path = resolve(root, source);
    if (!existsSync(path)) {
      issues.push({
        level: "error",
        code: "evidence-mismatch",
        message: `${element.id} takes its evidence from ${source}, which does not exist`,
        ids: [element.id],
      });
      continue;
    }
    if (!exhibitNames(path).has(exhibitKey(exhibit)))
      issues.push({
        level: "error",
        code: "evidence-mismatch",
        message: `${element.id} names exhibit "${exhibit}", which matches no caption or filed file in ${source}`,
        ids: [element.id],
      });
  }
}

/**
 * Checks the GRC metadata: review status and dates, the classification banner,
 * what dashed and boundary elements mean, data-class colors, the authorization
 * boundary of a boundary diagram, control IDs and framework mappings against the
 * control register, citation quotes against the files they cite, evidence
 * names against the control's exhibits.md, control tags bound with `hostId`,
 * and evidence verified dates.
 */
export function checkAudit(diagram: Diagram, options: AuditOptions = {}): Issue[] {
  const issues: Issue[] = [];
  const baseDir = options.baseDir ?? process.cwd();
  const repoRoot = options.repoRoot ?? findRepoRoot(baseDir);
  checkMetadata(diagram, options, issues);
  checkRoles(diagram, issues);
  checkDataClasses(diagram, issues);
  checkBoundary(diagram, issues);
  checkControls(diagram, repoRoot, issues);
  checkHosts(diagram, issues);
  checkCitations(diagram, repoRoot ?? baseDir, issues);
  checkEvidence(diagram, repoRoot ?? baseDir, issues);
  checkEvidenceFreshness(diagram, options, issues);
  return issues;
}
