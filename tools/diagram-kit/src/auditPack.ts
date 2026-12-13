import { existsSync } from "node:fs";
import { join } from "node:path";

import {
  CONTROLS_CSV,
  controlTagId,
  elementLabel,
  evidenceFreshness,
  findRepoRoot,
  loadFrameworkMappings,
  type FrameworkMappings,
} from "./audit.js";
import type { Audit, Citation, Diagram, DiagramElement } from "./schema.js";

export interface AuditPackOptions {
  baseDir?: string;
  repoRoot?: string;
  /** Overrides the current date, for tests. */
  today?: Date;
}

export interface AuditElementRecord {
  id: string;
  tag: DiagramElement["tag"];
  label: string;
  role?: string;
  hostId?: string;
  controlIds?: string[];
  evidence?: {
    exhibit: string;
    owner?: string;
    verified?: string;
    source?: string;
    ageDays?: number;
    fresh: boolean | null;
  };
  citations?: Citation[];
  dataClass?: string;
  protection?: string;
  protocol?: string;
}

export interface ControlCoverageRow {
  id: string;
  claimedBy: string[];
  /** Null when the control register could not be read. */
  inRegister: boolean | null;
  frameworks: Record<string, string[]>;
}

export interface AuditPack {
  title?: string;
  asOf: string;
  audit?: Audit;
  elements: AuditElementRecord[];
  controls: ControlCoverageRow[];
  coverage: {
    claimed: string[];
    /** Claimed IDs missing from the register. Empty when the register was not found. */
    unknown: string[];
    registerFound: boolean;
    /** Criteria the claimed, registered controls map to, per framework. */
    criteria: Record<string, string[]>;
  };
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

function grcRecord(element: DiagramElement, today: string, lastVerified?: string): AuditElementRecord | undefined {
  const record: AuditElementRecord = {
    id: element.id,
    tag: element.tag,
    label: elementLabel(element),
  };
  let used = false;
  if (element.tag !== "Divider" && element.role) {
    record.role = element.role;
    used = true;
  }
  if (element.tag !== "Divider" && element.tag !== "Relationship" && element.hostId) {
    record.hostId = element.hostId;
    used = true;
  }
  if (element.tag !== "Divider" && element.citations?.length) {
    record.citations = element.citations;
    used = true;
  }
  if (element.tag === "Shape" && element.controlIds?.length) {
    record.controlIds = element.controlIds;
    used = true;
  }
  if (element.tag === "Shape" && element.evidence) {
    const freshness = evidenceFreshness(element.evidence.verified, today, lastVerified);
    record.evidence = {
      exhibit: element.evidence.exhibit,
      ...(element.evidence.owner ? { owner: element.evidence.owner } : {}),
      ...(element.evidence.verified ? { verified: element.evidence.verified } : {}),
      ...(element.evidence.source ? { source: element.evidence.source } : {}),
      ...(freshness.ageDays !== undefined ? { ageDays: freshness.ageDays } : {}),
      fresh: freshness.fresh,
    };
    used = true;
  }
  if (element.tag === "Relationship") {
    if (element.dataClass) {
      record.dataClass = element.dataClass;
      used = true;
    }
    if (element.protection) {
      record.protection = element.protection;
      used = true;
    }
    if (element.protocol) {
      record.protocol = element.protocol;
      used = true;
    }
  }
  if (controlTagId(element)) used = true;
  return used ? record : undefined;
}

/** True when a render should write an audit pack beside the picture. */
export function hasAuditContent(diagram: Diagram): boolean {
  if (diagram.audit) return true;
  const today = isoDay(new Date());
  return diagram.elements.some((element) => grcRecord(element, today) !== undefined);
}

function addClaim(claimed: Map<string, string[]>, id: string, by: string): void {
  const list = claimed.get(id) ?? [];
  if (!list.includes(by)) list.push(by);
  claimed.set(id, list);
}

function claimedControls(diagram: Diagram): Map<string, string[]> {
  const claimed = new Map<string, string[]>();
  for (const element of diagram.elements) {
    if (element.tag === "Shape")
      for (const id of element.controlIds ?? []) addClaim(claimed, id, element.id);
    const tag = controlTagId(element);
    if (tag) addClaim(claimed, tag, element.id);
  }
  for (const id of Object.keys(diagram.audit?.mappings ?? {})) addClaim(claimed, id, "audit.mappings");
  return claimed;
}

function frameworksOf(
  register: FrameworkMappings | undefined,
  id: string,
): { inRegister: boolean | null; frameworks: Record<string, string[]> } {
  if (!register) return { inRegister: null, frameworks: {} };
  const known = register.get(id);
  if (!known) return { inRegister: false, frameworks: {} };
  return {
    inRegister: true,
    frameworks: Object.fromEntries([...known].map(([name, criteria]) => [name, [...criteria].sort()])),
  };
}

/**
 * The auditor's copy of a diagram: one record per element that carries a role,
 * control, evidence item, citation, data class, or host binding, plus the
 * controls that record claims against the control register.
 */
export function buildAuditPack(diagram: Diagram, options: AuditPackOptions = {}): AuditPack {
  const today = isoDay(options.today ?? new Date());
  const baseDir = options.baseDir ?? process.cwd();
  const repoRoot = options.repoRoot ?? findRepoRoot(baseDir);
  const csv = repoRoot ? join(repoRoot, CONTROLS_CSV) : undefined;
  const register = csv && existsSync(csv) ? loadFrameworkMappings(csv) : undefined;
  const elements = diagram.elements.flatMap((element) => {
    const record = grcRecord(element, today, diagram.audit?.lastVerified);
    return record ? [record] : [];
  });
  const claimed = claimedControls(diagram);
  const controls = [...claimed]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([id, claimedBy]) => ({
      id,
      claimedBy,
      ...frameworksOf(register, id),
    }));
  const criteria: Record<string, Set<string>> = {};
  for (const control of controls) {
    if (control.inRegister !== true) continue;
    for (const [framework, list] of Object.entries(control.frameworks)) {
      const set = criteria[framework] ?? new Set<string>();
      for (const criterion of list) set.add(criterion);
      criteria[framework] = set;
    }
  }
  return {
    ...(diagram.title ? { title: diagram.title } : {}),
    asOf: today,
    ...(diagram.audit ? { audit: diagram.audit } : {}),
    elements,
    controls,
    coverage: {
      claimed: controls.map((control) => control.id),
      unknown: register ? controls.filter((control) => control.inRegister === false).map((control) => control.id) : [],
      registerFound: Boolean(register),
      criteria: Object.fromEntries(
        Object.entries(criteria).map(([framework, set]) => [framework, [...set].sort()]),
      ),
    },
  };
}

/** Plain-text audit pack, for a reviewer who does not want the JSON. */
export function formatAuditPack(pack: AuditPack): string {
  const lines = [pack.title ? `Audit pack: ${pack.title}` : "Audit pack", `as of ${pack.asOf}`];
  if (pack.audit?.status) lines.push(`status: ${pack.audit.status}`);
  if (pack.audit?.classification) lines.push(`classification: ${pack.audit.classification}`);
  lines.push("", "Controls claimed");
  if (pack.controls.length === 0) lines.push("  (none)");
  else {
    if (!pack.coverage.registerFound)
      lines.push("  the control register was not found, so framework columns were not checked");
    for (const control of pack.controls) {
      const where = control.claimedBy.length > 0 ? ` on ${control.claimedBy.join(", ")}` : "";
      if (control.inRegister === false) {
        lines.push(`  ${control.id}${where}: not in the control register`);
        continue;
      }
      const frameworks = Object.entries(control.frameworks)
        .map(([name, criteria]) => `${name} ${criteria.length > 0 ? criteria.join(", ") : "(none)"}`)
        .join("; ");
      lines.push(`  ${control.id}${where}${frameworks ? `: ${frameworks}` : ""}`);
    }
  }
  const evidence = pack.elements.flatMap((element) =>
    element.evidence ? [{ id: element.id, ...element.evidence }] : [],
  );
  lines.push("", "Evidence");
  if (evidence.length === 0) lines.push("  (none)");
  for (const item of evidence) {
    const when = item.verified ? `verified ${item.verified}` : "no verified date";
    const age = item.ageDays !== undefined ? `, ${item.ageDays} days old` : "";
    const state = item.fresh === false ? ", stale" : item.fresh ? ", fresh" : "";
    lines.push(`  ${item.id}: ${item.exhibit} (${when}${age}${state})`);
  }
  const citations = [
    ...(pack.audit?.citations ?? []).map((citation, index) => ({
      where: `audit.citations[${index}]`,
      citation,
    })),
    ...pack.elements.flatMap((element) =>
      (element.citations ?? []).map((citation) => ({ where: element.id, citation })),
    ),
  ];
  lines.push("", "Citations");
  if (citations.length === 0) lines.push("  (none)");
  for (const { where, citation } of citations)
    lines.push(`  ${where}: ${citation.path} lines ${citation.lines}`);
  const roles = pack.elements.filter((element) => element.role);
  lines.push("", "Roles");
  if (roles.length === 0) lines.push("  (none)");
  for (const element of roles) lines.push(`  ${element.id}: ${element.role}`);
  return lines.join("\n");
}
