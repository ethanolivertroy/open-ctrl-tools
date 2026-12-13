import { diffDiagrams, formatDiff, formatDiffMarkdown, type DiagramDiff } from "../diff.js";
import { type Diagram, type DiagramElement, parseDiagram } from "../schema.js";
import { buildInfraDiagram, isInfraElement, type BuildOptions, type InfraKind } from "./build.js";
import { type Inventory } from "./model.js";
import { parseInventory } from "./parse.js";
import { isRecord } from "./read.js";

export interface DriftReport {
  drifted: boolean;
  added: number;
  removed: number;
  changed: number;
  diff: DiagramDiff;
  /** Set when the diagram has no inventory ids, so every component is reported as added. */
  note?: string;
}

/**
 * Compares a diagram with an inventory. Added means the inventory has a
 * component the diagram does not, removed means the diagram still shows one
 * the inventory no longer has, and changed means the same id differs in label,
 * containment, protocol, or role. Layout is ignored. The kind and boundary
 * name stored by `import-infra` are reused unless `options` overrides them.
 */
export function driftAgainstInventory(
  diagram: Diagram,
  inventory: unknown,
  options: BuildOptions = {},
): DriftReport {
  const parsed = isInventory(inventory) ? inventory : parseInventory(inventory);
  const generated = buildInfraDiagram(parsed, {
    kind: options.kind ?? storedKind(diagram),
    name: options.name ?? storedName(diagram),
    sourcePath: options.sourcePath,
    forDrift: true,
  });
  const diff = diffDiagrams(comparable(diagram), comparable(generated));
  const added = diff.added.length;
  const removed = diff.removed.length;
  const changed = diff.changed.length;
  const hasInfra = diagram.elements.some(isInfraElement);
  return {
    drifted: added + removed + changed > 0,
    added,
    removed,
    changed,
    diff,
    ...(hasInfra
      ? {}
      : {
          note: "This diagram has no inventory component ids (boundary, region:, vpc:, subnet:, lb:, db:, workload:, sg:, ext:, edge:). Every inventory component is reported as added. Import the inventory with import-infra and keep those ids.",
        }),
  };
}

export function formatDrift(report: DriftReport): string {
  if (!report.drifted && !report.note) return "no drift";
  const head = report.drifted
    ? `drift: ${report.added} added, ${report.removed} removed, ${report.changed} changed`
    : "no drift";
  const body = report.drifted ? formatDiff(report.diff) : "";
  return [head, report.note, body].filter((line) => line !== undefined && line !== "").join("\n");
}

export function formatDriftMarkdown(
  report: DriftReport,
  paths?: { diagram?: string; inventory?: string },
): string {
  const lines = ["# Infrastructure drift", ""];
  if (paths?.diagram && paths?.inventory)
    lines.push(`Compared \`${paths.diagram}\` with \`${paths.inventory}\`.`, "");
  lines.push(
    report.drifted
      ? `${report.added} added, ${report.removed} removed, ${report.changed} changed.`
      : "No drift. The diagram matches the inventory.",
  );
  if (report.note) lines.push("", report.note);
  if (report.drifted) {
    const body = formatDiffMarkdown(report.diff).replace(/^# Diagram change log\n\n/, "");
    lines.push("", body);
  }
  return lines.join("\n");
}

function comparable(diagram: Diagram): Diagram {
  return parseDiagram({
    elements: diagram.elements.filter(isInfraElement).map(withoutConnectionIndex),
  });
}

/** `I3. Client traffic (HTTPS)` and `I4. Client traffic (HTTPS)` are the same path. */
function withoutConnectionIndex(element: DiagramElement): DiagramElement {
  if (element.tag !== "Relationship" || element.label === undefined) return element;
  const label = element.label.replace(/^I\d+\. /, "");
  return label === element.label ? element : { ...element, label };
}

function storedKind(diagram: Diagram): InfraKind | undefined {
  const source = diagram.source;
  if (!isRecord(source)) return undefined;
  return source.inventoryKind === "network" || source.inventoryKind === "boundary"
    ? source.inventoryKind
    : undefined;
}

function storedName(diagram: Diagram): string | undefined {
  const source = diagram.source;
  if (!isRecord(source) || typeof source.boundaryName !== "string") return undefined;
  return source.boundaryName;
}

function isInventory(value: unknown): value is Inventory {
  return (
    isRecord(value) &&
    (value.source === "terraform" || value.source === "aws-config" || value.source === "cartography") &&
    Array.isArray(value.vpcs) &&
    Array.isArray(value.securityGroups) &&
    Array.isArray(value.loadBalancers)
  );
}
