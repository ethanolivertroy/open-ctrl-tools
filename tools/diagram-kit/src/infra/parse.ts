import { parseAwsConfig, isAwsConfig } from "./awsConfig.js";
import { isCartography, parseCartography } from "./cartography.js";
import { InventoryError, type Inventory } from "./model.js";
import { normalize } from "./normalize.js";
import { isTerraformShow, isTerraformState, parseTerraform } from "./terraform.js";

/**
 * Reads one inventory file. Terraform show JSON and state version 4, an AWS
 * Config `select-resource-config` export, or a Cartography-style node export.
 * The file is chosen by its shape. Credentials never belong in it.
 */
export function parseInventory(input: unknown): Inventory {
  if (isTerraformShow(input) || isTerraformState(input)) return normalize(parseTerraform(input));
  if (isAwsConfig(input)) return normalize(parseAwsConfig(input));
  if (isCartography(input)) return normalize(parseCartography(input));
  throw new InventoryError(
    "This file is not a Terraform state, an AWS Config export, or a Cartography node export. " +
      "Save `terraform show -json`, `aws configservice select-resource-config`, or a JSON object with nodes and relationships, then pass that file. " +
      "The Infrastructure inventory section of the diagram-kit README has the commands.",
  );
}
