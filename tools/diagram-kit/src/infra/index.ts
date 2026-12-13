import { buildInfraDiagram, type BuildOptions } from "./build.js";
import { type Diagram } from "../schema.js";
import { parseInventory } from "./parse.js";

export { buildInfraDiagram, isInfraElement, type BuildOptions, type InfraKind } from "./build.js";
export { driftAgainstInventory, formatDrift, formatDriftMarkdown, type DriftReport } from "./drift.js";
export { InventoryError, type Inventory, type InventorySource } from "./model.js";
export { parseInventory } from "./parse.js";

/** Parses an inventory file and builds the boundary or network diagram. */
export function importInfra(input: unknown, options: BuildOptions = {}): Diagram {
  return buildInfraDiagram(parseInventory(input), options);
}
