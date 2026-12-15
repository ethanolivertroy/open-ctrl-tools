import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { extractSvg } from "./svg.js";
import type { CloudIconSet, CloudProvider, IconProvider, ResolvedIcon } from "./types.js";

const require = createRequire(import.meta.url);
const ASSETS = fileURLToPath(new URL("../../assets/icons/", import.meta.url));
const LUCIDE_DIR = join(dirname(require.resolve("lucide-static/package.json")), "icons");
const EXTRA_BRANDS_DIR = join(ASSETS, "brands");

/** Short names for the cloud services that show up most in architecture diagrams. */
const CLOUD_SHORT_NAMES: Record<CloudProvider, Record<string, string>> = {
  aws: {
    acm: "aws-certificate-manager",
    alb: "elastic-load-balancing-application-load-balancer",
    "api-gateway": "amazon-api-gateway",
    "application-load-balancer": "elastic-load-balancing-application-load-balancer",
    athena: "amazon-athena",
    aurora: "amazon-aurora",
    backup: "aws-backup",
    bedrock: "amazon-bedrock",
    "certificate-manager": "aws-certificate-manager",
    cloud: "group-aws-cloud",
    cloudfront: "amazon-cloudfront",
    cloudtrail: "aws-cloudtrail",
    cloudwatch: "amazon-cloudwatch",
    codebuild: "aws-codebuild",
    codepipeline: "aws-codepipeline",
    cognito: "amazon-cognito",
    config: "aws-config",
    "control-tower": "aws-control-tower",
    "direct-connect": "aws-direct-connect",
    dynamodb: "amazon-dynamodb",
    ebs: "amazon-elastic-block-store",
    ec2: "amazon-ec2",
    ecr: "amazon-elastic-container-registry",
    ecs: "amazon-elastic-container-service",
    efs: "amazon-efs",
    eks: "amazon-elastic-kubernetes-service",
    elasticache: "amazon-elasticache",
    elb: "elastic-load-balancing",
    emr: "amazon-emr",
    eventbridge: "amazon-eventbridge",
    fargate: "aws-fargate",
    glacier: "amazon-simple-storage-service-glacier",
    glue: "aws-glue",
    guardduty: "amazon-guardduty",
    iam: "aws-identity-and-access-management",
    "iam-identity-center": "aws-iam-identity-center",
    "identity-center": "aws-iam-identity-center",
    inspector: "amazon-inspector",
    "internet-gateway": "amazon-vpc-internet-gateway",
    kafka: "amazon-managed-streaming-for-apache-kafka",
    kinesis: "amazon-kinesis",
    kms: "aws-key-management-service",
    lambda: "aws-lambda",
    macie: "amazon-macie",
    memorydb: "amazon-memorydb",
    msk: "amazon-managed-streaming-for-apache-kafka",
    "nat-gateway": "amazon-vpc-nat-gateway",
    "network-load-balancer": "elastic-load-balancing-network-load-balancer",
    "nitro-enclaves": "aws-nitro-enclaves",
    nlb: "elastic-load-balancing-network-load-balancer",
    opensearch: "amazon-opensearch-service",
    organizations: "aws-organizations",
    privatelink: "aws-privatelink",
    rds: "amazon-rds",
    redshift: "amazon-redshift",
    region: "group-region",
    route53: "amazon-route-53",
    "route-53": "amazon-route-53",
    "route-53-resolver": "amazon-route-53-resolver",
    s3: "amazon-simple-storage-service",
    "s3-bucket": "amazon-simple-storage-service-bucket",
    sagemaker: "amazon-sagemaker-ai",
    "secrets-manager": "aws-secrets-manager",
    "security-hub": "aws-security-hub",
    ses: "amazon-simple-email-service",
    shield: "aws-shield",
    sns: "amazon-simple-notification-service",
    sqs: "amazon-simple-queue-service",
    ssm: "aws-systems-manager",
    "step-functions": "aws-step-functions",
    "systems-manager": "aws-systems-manager",
    "transit-gateway": "aws-transit-gateway",
    vpc: "amazon-virtual-private-cloud",
    "vpc-endpoints": "amazon-vpc-endpoints",
    waf: "aws-waf",
  },
  gcp: {
    functions: "cloud-functions",
    gke: "gke",
    "kubernetes-engine": "gke",
    sql: "cloud-sql",
    storage: "cloud-storage",
    gcs: "cloud-storage",
    iam: "identity-and-access-management",
    kms: "key-management-service",
    vpc: "virtual-private-cloud",
    "load-balancing": "cloud-load-balancing",
    gce: "compute-engine",
  },
  azure: {
    aks: "kubernetes-services",
    "app-service": "app-services",
    "blob-storage": "storage-accounts",
    "cosmos-db": "azure-cosmos-db",
    functions: "function-apps",
    "key-vault": "key-vaults",
    "kubernetes-service": "kubernetes-services",
    "sql-database": "sql-database",
    "storage-account": "storage-accounts",
    vm: "virtual-machine",
    vnet: "virtual-networks",
  },
};

/** Feather-era names lucide no longer ships under the same file. */
const LUCIDE_ALIASES: Record<string, string> = {
  tool: "wrench",
};

/** Bare provider names map to the provider's own logo from its icon package. */
const PROVIDER_LOGOS: Record<string, [CloudProvider, string]> = {
  aws: ["aws", "group-aws-cloud-logo"],
  azure: ["azure", "azure-a"],
};

/** Names that differ from the simple-icons slug, plus marks lucide used to carry. */
const BRAND_ALIASES: Record<string, string> = {
  chrome: "googlechrome",
  gcp: "googlecloud",
  "gcp-cloud": "googlecloud",
  "google-cloud": "googlecloud",
  k8s: "kubernetes",
  kafka: "apachekafka",
  postgres: "postgresql",
  twitter: "x",
};

interface SimpleIcon {
  title: string;
  slug: string;
  hex: string;
  path: string;
}

const cloudSets = new Map<CloudProvider, CloudIconSet>();
function cloud(provider: CloudProvider): CloudIconSet {
  let set = cloudSets.get(provider);
  if (!set) {
    set = JSON.parse(readFileSync(join(ASSETS, `${provider}.json`), "utf8")) as CloudIconSet;
    cloudSets.set(provider, set);
  }
  return set;
}

let brandIndex: Map<string, SimpleIcon> | undefined;
function brands(): Map<string, SimpleIcon> {
  if (!brandIndex) {
    const simpleIcons = require("simple-icons") as Record<string, unknown>;
    brandIndex = new Map();
    for (const value of Object.values(simpleIcons)) {
      if (value && typeof value === "object" && "slug" in value && "path" in value) {
        const icon = value as SimpleIcon;
        brandIndex.set(icon.slug, icon);
      }
    }
  }
  return brandIndex;
}

function extraBrandNames(): string[] {
  if (!existsSync(EXTRA_BRANDS_DIR)) return [];
  return readdirSync(EXTRA_BRANDS_DIR)
    .filter((name) => name.endsWith(".svg"))
    .map((name) => name.slice(0, -4));
}

function cloudCandidates(provider: CloudProvider, name: string): string[] {
  const short = CLOUD_SHORT_NAMES[provider][name];
  switch (provider) {
    case "aws":
      return [name, short, `amazon-${name}`, `aws-${name}`, `group-${name}`].filter(
        Boolean,
      ) as string[];
    case "gcp":
      return [name, short, `cloud-${name}`, `google-${name}`, `category-${name}`].filter(
        Boolean,
      ) as string[];
    case "azure":
      return [name, short, `${name}s`, name.replace(/s$/, ""), `azure-${name}`].filter(
        Boolean,
      ) as string[];
    default: {
      const exhaustive: never = provider;
      throw new Error(`unknown provider ${String(exhaustive)}`);
    }
  }
}

function resolveCloud(provider: CloudProvider, name: string): ResolvedIcon | null {
  const icons = cloud(provider).icons;
  for (const candidate of cloudCandidates(provider, name)) {
    const icon = icons[candidate];
    if (icon) {
      return {
        ref: `${provider}:${candidate}`,
        provider,
        viewBox: icon.viewBox,
        body: icon.body,
        paint: { mode: "native" },
      };
    }
  }
  return null;
}

function resolveLucide(name: string): ResolvedIcon | null {
  const resolved = LUCIDE_ALIASES[name] ?? name;
  const path = join(LUCIDE_DIR, `${resolved}.svg`);
  if (!/^[a-z0-9-]+$/.test(resolved) || !existsSync(path)) return null;
  const { viewBox, body } = extractSvg(readFileSync(path, "utf8"));
  return {
    ref: `lucide:${resolved}`,
    provider: "lucide",
    viewBox,
    body,
    paint: { mode: "stroke" },
  };
}

function resolveBrand(name: string): ResolvedIcon | null {
  const extra = join(EXTRA_BRANDS_DIR, `${name}.svg`);
  if (/^[a-z0-9-]+$/.test(name) && existsSync(extra)) {
    const { viewBox, body } = extractSvg(readFileSync(extra, "utf8"), { keepRootPaint: true });
    return { ref: `brand:${name}`, provider: "brand", viewBox, body, paint: { mode: "native" } };
  }
  const slug = BRAND_ALIASES[name] ?? name.replace(/[^a-z0-9]/g, "");
  const icon = brands().get(slug);
  if (!icon) return null;
  return {
    ref: `brand:${icon.slug}`,
    provider: "brand",
    viewBox: "0 0 24 24",
    body: `<path d="${icon.path}"/>`,
    paint: { mode: "fill", defaultColor: `#${icon.hex}` },
  };
}

/** Raster formats a `file:` icon may use, by extension. */
const RASTER_TYPES: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
};

type IconFile =
  | { found: true; path: string }
  | { found: false; reason: "absolute" | "outside" | "missing"; path: string };

/**
 * Finds a `file:` icon under `baseDir`. Absolute paths and paths that leave
 * `baseDir`, including through a symlink, are refused so a diagram cannot
 * inline files from elsewhere on disk.
 */
function locateIconFile(reference: string, baseDir: string): IconFile {
  if (isAbsolute(reference)) return { found: false, reason: "absolute", path: reference };
  const path = resolve(baseDir, reference);
  if (!isInside(resolve(baseDir), path)) return { found: false, reason: "outside", path };
  if (!existsSync(path)) return { found: false, reason: "missing", path };
  if (!isInside(realpathSync(baseDir), realpathSync(path)))
    return { found: false, reason: "outside", path };
  return { found: true, path };
}

function isInside(directory: string, path: string): boolean {
  const rest = relative(directory, path);
  return rest !== "" && rest !== ".." && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
}

function resolveCustomFile(reference: string, baseDir: string): ResolvedIcon | null {
  const located = locateIconFile(reference, baseDir);
  if (!located.found) return null;
  const { path } = located;
  const extension = extname(path).toLowerCase();
  if (extension === ".svg") {
    // An unreadable SVG is reported as a missing icon instead of failing the render.
    try {
      const { viewBox, body } = extractSvg(readFileSync(path, "utf8"), { keepRootPaint: true });
      return {
        ref: `file:${reference}`,
        provider: "file",
        viewBox,
        body,
        paint: { mode: "native" },
      };
    } catch {
      return null;
    }
  }
  const mime = RASTER_TYPES[extension];
  if (!mime) return null;
  const data = readFileSync(path).toString("base64");
  return {
    ref: `file:${reference}`,
    provider: "file",
    viewBox: "0 0 100 100",
    body: `<image href="data:${mime};base64,${data}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>`,
    paint: { mode: "native" },
  };
}

function resolveDataUri(reference: string): ResolvedIcon | null {
  const match = /^data:image\/(svg\+xml|png|jpe?g|webp)(;base64)?,(.*)$/s.exec(reference);
  if (!match) return null;
  const [, type, base64, payload = ""] = match;
  if (type === "svg+xml") {
    try {
      const svg = base64
        ? Buffer.from(payload, "base64").toString("utf8")
        : decodeURIComponent(payload);
      const { viewBox, body } = extractSvg(svg, { keepRootPaint: true });
      return {
        ref: "data:image/svg+xml",
        provider: "file",
        viewBox,
        body,
        paint: { mode: "native" },
      };
    } catch {
      return null;
    }
  }
  return {
    ref: `data:image/${type}`,
    provider: "file",
    viewBox: "0 0 100 100",
    body: `<image href="${reference.replace(/["&<>]/g, encodeURIComponent)}" x="0" y="0" width="100" height="100" preserveAspectRatio="xMidYMid meet"/>`,
    paint: { mode: "native" },
  };
}

export interface ResolveOptions {
  /** Directory that relative `file:` icon references resolve against. */
  baseDir?: string;
}

const CLOUD_PREFIX = /^(aws|gcp|azure)-(.+)$/;

/**
 * Resolves an icon reference. Accepted forms:
 * - `aws:<slug>`, `gcp:<slug>`, `azure:<slug>`, `brand:<slug>`, `lucide:<name>`, `file:<path to svg|png|jpg|webp>`
 * - Eraser-style names such as `aws-eks`, `gcp-cloud-run`, `azure-key-vault`, `planetscale`, `lock`
 * - Inline `data:image/...` URIs (SVG, PNG, JPEG, WebP), which draw.io imports produce for custom images
 */
export function resolveIcon(reference: string, options: ResolveOptions = {}): ResolvedIcon | null {
  const name = reference.trim();
  if (name.startsWith("data:")) return resolveDataUri(name);
  const prefixed = /^(aws|gcp|azure|brand|lucide|file):(.+)$/.exec(name);
  if (prefixed) {
    const provider = prefixed[1] as IconProvider;
    const value = prefixed[2] ?? "";
    switch (provider) {
      case "aws":
      case "gcp":
      case "azure":
        return resolveCloud(provider, value.toLowerCase());
      case "brand":
        return resolveBrand(value.toLowerCase());
      case "lucide":
        return resolveLucide(value.toLowerCase());
      case "file":
        return resolveCustomFile(value, options.baseDir ?? process.cwd());
      default: {
        const exhaustive: never = provider;
        throw new Error(`unknown provider ${String(exhaustive)}`);
      }
    }
  }
  const lower = name.toLowerCase();
  const logo = PROVIDER_LOGOS[lower];
  if (logo) return resolveCloud(logo[0], logo[1]);
  const googleCloud = /^google-cloud-(.+)$/.exec(lower);
  if (googleCloud) {
    const found = resolveCloud("gcp", googleCloud[1]!);
    if (found) return found;
  }
  const cloudName = CLOUD_PREFIX.exec(lower);
  if (cloudName) {
    const provider = cloudName[1] as CloudProvider;
    const found =
      resolveCloud(provider, cloudName[2]!) ?? resolveCloud(provider, lower) ?? resolveBrand(lower);
    if (found) return found;
  }
  return resolveLucide(lower) ?? resolveBrand(lower) ?? resolveCloud("aws", lower);
}

export interface IconListing {
  ref: string;
  provider: IconProvider;
  detail?: string;
}

let allIcons: IconListing[] | undefined;

/** Lists bundled icons; a query matches when every word appears in the reference or its description. */
export function listIcons(query?: string): IconListing[] {
  allIcons ??= bundledIcons();
  return searchIcons([...allIcons], query ?? "");
}

function bundledIcons(): IconListing[] {
  const out: IconListing[] = [];
  for (const provider of ["aws", "gcp", "azure"] as const) {
    for (const [slug, icon] of Object.entries(cloud(provider).icons)) {
      out.push({ ref: `${provider}:${slug}`, provider, detail: `${icon.kind}, ${icon.category}` });
    }
    for (const [short, slug] of Object.entries(CLOUD_SHORT_NAMES[provider])) {
      out.push({ ref: `${provider}:${short}`, provider, detail: `alias for ${provider}:${slug}` });
    }
  }
  for (const file of readdirSync(LUCIDE_DIR)) {
    if (file.endsWith(".svg")) out.push({ ref: `lucide:${file.slice(0, -4)}`, provider: "lucide" });
  }
  for (const name of extraBrandNames())
    out.push({ ref: `brand:${name}`, provider: "brand", detail: "bundled mark" });
  for (const icon of brands().values())
    out.push({ ref: `brand:${icon.slug}`, provider: "brand", detail: icon.title });
  return out;
}

function searchIcons(icons: IconListing[], query: string): IconListing[] {
  const words = query
    .toLowerCase()
    .split(/[\s_-]+/)
    .filter(Boolean);
  if (words.length === 0) return icons;
  // Whole-word matches in the name rank first, so `lock` lists lucide:lock before block storage.
  const rank = (item: IconListing): number => {
    const name = iconName(item.ref).split("-");
    if (words.join("-") === name.join("-")) return 0;
    return words.every((word) => name.includes(word)) ? 1 : 2;
  };
  return icons
    .filter((item) => {
      const haystack = `${item.ref} ${item.detail ?? ""}`.toLowerCase();
      return words.every((word) => haystack.includes(word));
    })
    .map((item, index) => ({ item, index, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(({ item }) => item);
}

function iconName(ref: string): string {
  return ref.slice(ref.indexOf(":") + 1);
}

const MAX_SUGGESTIONS = 3;
const SUGGESTION_CACHE_SIZE = 64;
const suggestionCache = new Map<string, string[]>();
let iconNames: { icon: IconListing; name: string }[] | undefined;

/**
 * Bundled icons that a reference which does not resolve was probably meant to
 * be: the names fewest typos away, or else names containing all of its words.
 * An `aws:`, `gcp:`, `azure:`, `brand:`, or `lucide:` prefix, or an
 * Eraser-style `aws-`, `gcp-`, or `azure-` one, keeps suggestions within that
 * icon set.
 */
export function suggestIcons(reference: string): string[] {
  const lower = reference
    .trim()
    .toLowerCase()
    .replace(/[\s_]+/g, "-");
  const cached = suggestionCache.get(lower);
  if (cached) {
    suggestionCache.delete(lower);
    suggestionCache.set(lower, cached);
    return [...cached];
  }
  const found = nearestIcons(lower);
  if (suggestionCache.size >= SUGGESTION_CACHE_SIZE)
    suggestionCache.delete(suggestionCache.keys().next().value!);
  suggestionCache.set(lower, found);
  return [...found];
}

function nearestIcons(lower: string): string[] {
  const scoped = /^(aws|gcp|azure|brand|lucide):(.+)$/.exec(lower) ?? CLOUD_PREFIX.exec(lower);
  const name = scoped?.[2] ?? lower;
  iconNames ??= listIcons().map((icon) => ({ icon, name: iconName(icon.ref) }));
  const candidates = iconNames.filter(({ icon }) => !scoped || icon.provider === scoped[1]);
  let fewest = Math.max(1, Math.floor(name.length / 3));
  let nearest: IconListing[] = [];
  for (const candidate of candidates) {
    if (Math.abs(candidate.name.length - name.length) > fewest) continue;
    const distance = editDistance(name, candidate.name, fewest);
    if (distance > fewest) continue;
    if (distance < fewest) {
      fewest = distance;
      nearest = [];
    }
    nearest.push(candidate.icon);
  }
  if (nearest.length === 0)
    nearest = searchIcons(
      candidates.map(({ icon }) => icon),
      name,
    );
  return nearest.slice(0, MAX_SUGGESTIONS).map((icon) => icon.ref);
}

/** "did you mean a, b, or c?" */
export function didYouMean(refs: readonly string[]): string {
  const choices =
    refs.length <= 2 ? refs.join(" or ") : `${refs.slice(0, -1).join(", ")}, or ${refs.at(-1)}`;
  return `did you mean ${choices}?`;
}

/**
 * Inserts, deletions, substitutions, and swaps of adjacent letters that turn
 * `a` into `b`. Stops counting past `limit` and returns `limit + 1`.
 */
function editDistance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let twoRowsUp: number[] = [];
  let rowUp = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      let cost = Math.min(
        rowUp[j]! + 1,
        row[j - 1]! + 1,
        rowUp[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1])
        cost = Math.min(cost, twoRowsUp[j - 2]! + 1);
      row.push(cost);
    }
    if (Math.min(...row) > limit) return limit + 1;
    twoRowsUp = rowUp;
    rowUp = row;
  }
  return Math.min(rowUp[b.length]!, limit + 1);
}

const ICON_SETS = ["aws", "gcp", "azure", "brand", "lucide", "file"];

/**
 * Why `resolveIcon` finds nothing for a reference, phrased to follow
 * `"<id>" uses`: a file that is missing or unreadable, a prefix that is not an
 * icon set, a web address, or an unknown name and the bundled names nearest it.
 */
export function explainMissingIcon(reference: string, options: ResolveOptions = {}): string {
  const name = reference.trim();
  if (name.startsWith("data:image/svg+xml")) return "an inline SVG icon that cannot be read";
  if (name.startsWith("data:"))
    return "an inline icon that is not an SVG, PNG, JPEG, or WebP image";
  if (/^https?:\/\//i.test(name))
    return `icon "${name}", but icons are never downloaded; save the image beside the diagram and use file:<path>`;
  const [, set, value = ""] = /^([\w-]+):(.*)$/s.exec(name) ?? [];
  if (set === "file") return explainMissingFile(value, options.baseDir ?? process.cwd());
  if (set && !ICON_SETS.includes(set)) {
    const sets = ICON_SETS.map((known) => `${known}:`);
    return `icon "${name}", but "${set}:" is not an icon set (use ${sets.slice(0, -1).join(", ")}, or ${sets.at(-1)})`;
  }
  const close = suggestIcons(name);
  if (close.length > 0) return `unknown icon "${name}"; ${didYouMean(close)}`;
  return `unknown icon "${name}" (search with \`diagram-kit icons <words>\`)`;
}

function explainMissingFile(reference: string, baseDir: string): string {
  const located = locateIconFile(reference, baseDir);
  if (!located.found) {
    switch (located.reason) {
      case "absolute":
        return `icon file "${reference}", but icon paths must be relative to the diagram file`;
      case "outside":
        return `icon file "${reference}", which is outside the diagram's folder ${baseDir}`;
      case "missing":
        return `icon file "${reference}", which is not at ${located.path}`;
      default: {
        const exhaustive: never = located.reason;
        throw new Error(`unknown reason ${String(exhaustive)}`);
      }
    }
  }
  const { path } = located;
  const extension = extname(path).toLowerCase();
  if (extension !== ".svg" && RASTER_TYPES[extension] === undefined)
    return `icon file "${reference}", which is not an SVG, PNG, JPEG, or WebP image`;
  return `icon file "${reference}", which is not a readable SVG`;
}

export function cloudShortNames(provider: CloudProvider): Readonly<Record<string, string>> {
  return CLOUD_SHORT_NAMES[provider];
}

export function cloudIconSlugs(provider: CloudProvider): string[] {
  return Object.keys(cloud(provider).icons);
}
