/**
 * Rebuilds the bundled cloud icon sets from the vendors' official packages.
 * Download and unzip a package, then run, for example, from diagram-kit/:
 *
 *   npm run vendor-icons -- aws /tmp/Icon-package_07312026
 *   npm run vendor-icons -- gcp /tmp/google-cloud-legacy-icons /tmp/core-products-icons /tmp/category-icons
 *   npm run vendor-icons -- azure /tmp/Azure_Public_Service_Icons
 *
 * Sources:
 * - AWS: https://aws.amazon.com/architecture/icons/ ("Icon package")
 * - Google Cloud: https://cloud.google.com/icons (legacy product icons, core product icons, category icons)
 * - Azure: https://learn.microsoft.com/azure/architecture/icons/
 */
import { readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { extractSvg } from "../src/icons/svg.js";
import type { CloudIconSet, CloudProvider, VendoredCloudIcon } from "../src/icons/types.js";

const here = dirname(fileURLToPath(import.meta.url));

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "__MACOSX" || name.startsWith(".")) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (name.toLowerCase().endsWith(".svg")) out.push(full);
  }
  return out.sort();
}

export function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/\+/g, "plus")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

type Entry = { slug: string; kind: string; category: string; file: string };

function awsEntries(root: string): { entries: Entry[]; release: string } {
  const entries: Entry[] = [];
  let release = "";
  for (const file of walk(root)) {
    const rel = relative(root, file).split(sep).join("/");
    const name = basename(file, ".svg");
    if (/_Dark$/.test(name)) continue;
    release ||= /_(\d{8})/.exec(rel)?.[1] ?? "";
    const top = rel.split("/")[0] ?? "";
    const second = rel.split("/")[1] ?? "";
    if (top.startsWith("Architecture-Service-Icons") && rel.includes("/64/")) {
      entries.push({
        slug: slugify(name.replace(/^Arch_/, "").replace(/_64$/, "")),
        kind: "service",
        category: slugify(second.replace(/^Arch_/, "")),
        file,
      });
    } else if (top.startsWith("Resource-Icons") && name.endsWith("_48")) {
      entries.push({
        slug: slugify(name.replace(/^Res_/, "").replace(/_48$/, "")),
        kind: "resource",
        category: slugify(second.replace(/^Res_/, "")),
        file,
      });
    } else if (top.startsWith("Architecture-Group-Icons")) {
      entries.push({
        slug: `group-${slugify(name.replace(/_32$/, ""))}`,
        kind: "group",
        category: "groups",
        file,
      });
    } else if (top.startsWith("Category-Icons") && rel.includes("Arch-Category_64")) {
      entries.push({
        slug: `category-${slugify(name.replace(/^Arch-Category_/, "").replace(/_64$/, ""))}`,
        kind: "category",
        category: "categories",
        file,
      });
    }
  }
  return { entries, release };
}

/** Later roots win, so pass the legacy set first and the newer core product icons after it. */
function gcpEntries(roots: string[]): { entries: Entry[]; release: string } {
  const entries: Entry[] = [];
  for (const root of roots) {
    for (const file of walk(root)) {
      const rel = relative(root, file).split(sep).join("/");
      const parts = rel.split("/");
      if (rel.startsWith("Category Icons/")) {
        entries.push({
          slug: `category-${slugify(parts[1] ?? "")}`,
          kind: "category",
          category: "categories",
          file,
        });
      } else if (rel.startsWith("Unique Icons/")) {
        if (!/-color(-rgb)?\.svg$/i.test(rel)) continue;
        entries.push({
          slug: slugify(parts[1] ?? ""),
          kind: "service",
          category: "core-products",
          file,
        });
      } else if (parts.length === 2) {
        entries.push({
          slug: slugify(parts[0] ?? ""),
          kind: "service",
          category: "products",
          file,
        });
      }
    }
  }
  return { entries, release: "" };
}

function azureEntries(root: string): { entries: Entry[]; release: string } {
  const entries: Entry[] = [];
  for (const file of walk(root)) {
    const rel = relative(root, file).split(sep).join("/");
    const match = /^Icons\/([^/]+)\/\d+-icon-service-(.+)\.svg$/.exec(rel);
    if (!match) continue;
    entries.push({
      slug: slugify(match[2] ?? ""),
      kind: "service",
      category: slugify(match[1] ?? ""),
      file,
    });
  }
  return { entries, release: /V(\d+)/.exec(root)?.[1] ?? "" };
}

const SOURCES: Record<CloudProvider, string> = {
  aws: "AWS Architecture Icons (https://aws.amazon.com/architecture/icons/)",
  gcp: "Google Cloud icons (https://cloud.google.com/icons)",
  azure: "Azure architecture icons (https://learn.microsoft.com/azure/architecture/icons/)",
};

function main(): void {
  const [provider, ...roots] = process.argv.slice(2) as [CloudProvider | undefined, ...string[]];
  if (!provider || !(provider in SOURCES) || roots.length === 0) {
    console.error("usage: vendorCloudIcons.ts <aws|gcp|azure> <unzipped package folder>...");
    process.exit(2);
  }
  const { entries, release } =
    provider === "aws"
      ? awsEntries(roots[0]!)
      : provider === "gcp"
        ? gcpEntries(roots)
        : azureEntries(roots[0]!);
  const icons: Record<string, VendoredCloudIcon> = {};
  for (const entry of entries) {
    if (provider === "aws" && icons[entry.slug]) continue;
    const { viewBox, body } = extractSvg(readFileSync(entry.file, "utf8"));
    icons[entry.slug] = { kind: entry.kind, category: entry.category, viewBox, body };
  }
  const sorted = Object.fromEntries(Object.entries(icons).sort(([a], [b]) => a.localeCompare(b)));
  const set: CloudIconSet = { provider, source: SOURCES[provider], release, icons: sorted };
  const outPath = join(here, "..", "assets", "icons", `${provider}.json`);
  writeFileSync(outPath, `${JSON.stringify(set)}\n`);
  const counts = Object.values(icons).reduce<Record<string, number>>((acc, icon) => {
    acc[icon.kind] = (acc[icon.kind] ?? 0) + 1;
    return acc;
  }, {});
  console.log(`wrote ${Object.keys(icons).length} ${provider} icons to ${outPath}`, counts);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
