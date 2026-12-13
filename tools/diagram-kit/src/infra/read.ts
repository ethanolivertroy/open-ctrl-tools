import { InventoryError } from "./model.js";

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function str(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export function num(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

export function bool(value: unknown): boolean | undefined {
  return typeof value === "boolean" ? value : undefined;
}

export function strList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    const text = str(item);
    return text ? [text] : [];
  });
}

export function records(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isRecord);
}

/** Name tag from a Terraform map or an AWS Config `{key, value}` list. */
export function tagName(value: unknown): string | undefined {
  if (isRecord(value)) {
    const named = str(value.Name) ?? str(value.name);
    if (named) return named;
  }
  if (!Array.isArray(value)) return undefined;
  for (const tag of value) {
    if (!isRecord(tag)) continue;
    const key = str(tag.key) ?? str(tag.Key);
    if (key?.toLowerCase() !== "name") continue;
    const named = str(tag.value) ?? str(tag.Value);
    if (named) return named;
  }
  return undefined;
}

/** `us-east-1a` to `us-east-1`. A value that is already a region is returned unchanged. */
export function regionFromAz(az: string | undefined): string | undefined {
  if (!az) return undefined;
  const zonal = /^(.+-\d+)[a-z]$/.exec(az);
  if (zonal?.[1]) return zonal[1];
  return /^.+-\d+$/.test(az) ? az : undefined;
}

export function arnRegion(arn: string | undefined): string | undefined {
  if (!arn?.startsWith("arn:")) return undefined;
  return str(arn.split(":")[3]);
}

export function arnAccount(arn: string | undefined): string | undefined {
  if (!arn?.startsWith("arn:")) return undefined;
  const account = arn.split(":")[4];
  return account && /^\d{12}$/.test(account) ? account : undefined;
}

/** Stable fragment of an element id. Throws when the value would disappear. */
export function slug(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!cleaned) throw new InventoryError(`cannot build an id from ${JSON.stringify(value)}`);
  return cleaned;
}

export function uniqueById<T extends { id: string }>(items: T[], kind: string): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const item of items) {
    if (seen.has(item.id))
      throw new InventoryError(`the export lists ${kind} ${item.id} more than once`);
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
