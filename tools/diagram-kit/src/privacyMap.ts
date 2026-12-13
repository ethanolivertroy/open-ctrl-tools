import { DATA_CLASS_COLORS } from "./audit.js";
import { lineHeight, measureText, wrapText } from "./fonts.js";
import type {
  DataClass,
  Diagram,
  DiagramElement,
  GroupElement,
  RelationshipElement,
  ShapeElement,
  TextboxElement,
  TextSpec,
} from "./schema.js";

/**
 * Turns a data-inventory export into a privacy map or a subprocessor view.
 * The file is JSON shaped like Vanta's inventory (controllers, processing
 * activities, categories of processing, vendors). Nothing is fetched.
 */

export type PrivacyView = "map" | "subprocessors";

export interface PrivacyMapOptions {
  title?: string;
  /** `map` is where data lives and the Article 30 records. `subprocessors` is the vendor view. */
  view?: PrivacyView;
}

export class PrivacyMapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivacyMapError";
  }
}

type Sensitivity = "public" | "internal" | "confidential" | "customer-shareable";

interface Category {
  name: string;
  special: boolean;
  sensitivity?: Sensitivity;
  retention?: string;
  system?: string;
}

interface SystemRec {
  id: string;
  name: string;
  location?: string;
}

interface VendorRec {
  id: string;
  name: string;
  location?: string;
  special: boolean;
  mechanism?: string;
  /** Activity names or ids this vendor record already points at. */
  activityRefs: string[];
}

interface ActivityRec {
  id: string;
  name: string;
  kind: "controller" | "processor";
  purpose?: string;
  businessFunction?: string;
  lawfulBases: string[];
  subjects: string[];
  categories: Category[];
  systems: string[];
  vendors: string[];
  jointControllers: string[];
  locations: string[];
  retention?: string;
  security: string[];
  protection?: string;
  /** Safeguard for a store that sits outside the establishment's region. */
  storageMechanism?: string;
  onBehalfOf: string[];
  customFields: boolean;
}

interface ControllerRec {
  id: string;
  name: string;
  /** Where the controller is established. A contract venue is not this. */
  establishment?: string;
}

interface Inventory {
  organization: string;
  establishment?: string;
  fictional: boolean;
  controllers: ControllerRec[];
  systems: SystemRec[];
  vendors: VendorRec[];
  activities: ActivityRec[];
}

const CHIP: Record<Sensitivity, { text: string; color: string; bg: string }> = {
  public: { text: "PUBLIC", color: "#1e4620", bg: "#d5e8d4" },
  internal: { text: "INTERNAL", color: "#5c4400", bg: "#fff2cc" },
  confidential: { text: "CONFIDENTIAL", color: "#6b1010", bg: "#f8cecc" },
  "customer-shareable": { text: "CUSTOMER-SHAREABLE", color: "#1f3a5f", bg: "#dae8fc" },
};

const SEVERITY: readonly DataClass[] = [
  "credentials",
  "customer-content",
  "personal",
  "telemetry",
  "public",
];

const ART9 = [
  "racial or ethnic origin",
  "political opinions",
  "religious or philosophical beliefs",
  "trade union membership",
  "health data",
  "genetic data",
  "biometric data for identification",
  "sexual orientation or sex life",
];

/**
 * Names and ISO codes for the same place. EEA members share a region, so a
 * move from Ireland to Germany is not a Chapter V transfer. This is not an
 * adequacy list: the UK and Switzerland stay outside the region.
 */
const COUNTRIES: readonly { canon: string; label: string; eea: boolean; codes: readonly string[] }[] = [
  { canon: "austria", label: "Austria", eea: true, codes: ["at", "aut"] },
  { canon: "belgium", label: "Belgium", eea: true, codes: ["be", "bel"] },
  { canon: "bulgaria", label: "Bulgaria", eea: true, codes: ["bg", "bgr"] },
  { canon: "croatia", label: "Croatia", eea: true, codes: ["hr", "hrv"] },
  { canon: "cyprus", label: "Cyprus", eea: true, codes: ["cy", "cyp"] },
  { canon: "czech republic", label: "Czech Republic", eea: true, codes: ["cz", "cze", "czechia"] },
  { canon: "denmark", label: "Denmark", eea: true, codes: ["dk", "dnk"] },
  { canon: "estonia", label: "Estonia", eea: true, codes: ["ee", "est"] },
  { canon: "finland", label: "Finland", eea: true, codes: ["fi", "fin"] },
  { canon: "france", label: "France", eea: true, codes: ["fr", "fra"] },
  { canon: "germany", label: "Germany", eea: true, codes: ["de", "deu"] },
  { canon: "greece", label: "Greece", eea: true, codes: ["gr", "grc"] },
  { canon: "hungary", label: "Hungary", eea: true, codes: ["hu", "hun"] },
  { canon: "ireland", label: "Ireland", eea: true, codes: ["ie", "irl"] },
  { canon: "italy", label: "Italy", eea: true, codes: ["it", "ita"] },
  { canon: "latvia", label: "Latvia", eea: true, codes: ["lv", "lva"] },
  { canon: "lithuania", label: "Lithuania", eea: true, codes: ["lt", "ltu"] },
  { canon: "luxembourg", label: "Luxembourg", eea: true, codes: ["lu", "lux"] },
  { canon: "malta", label: "Malta", eea: true, codes: ["mt", "mlt"] },
  { canon: "netherlands", label: "Netherlands", eea: true, codes: ["nl", "nld"] },
  { canon: "poland", label: "Poland", eea: true, codes: ["pl", "pol"] },
  { canon: "portugal", label: "Portugal", eea: true, codes: ["pt", "prt"] },
  { canon: "romania", label: "Romania", eea: true, codes: ["ro", "rou"] },
  { canon: "slovakia", label: "Slovakia", eea: true, codes: ["sk", "svk"] },
  { canon: "slovenia", label: "Slovenia", eea: true, codes: ["si", "svn"] },
  { canon: "spain", label: "Spain", eea: true, codes: ["es", "esp"] },
  { canon: "sweden", label: "Sweden", eea: true, codes: ["se", "swe"] },
  { canon: "iceland", label: "Iceland", eea: true, codes: ["is", "isl"] },
  { canon: "liechtenstein", label: "Liechtenstein", eea: true, codes: ["li", "lie"] },
  { canon: "norway", label: "Norway", eea: true, codes: ["no", "nor"] },
  { canon: "european union", label: "European Union", eea: true, codes: ["eu"] },
  { canon: "european economic area", label: "European Economic Area", eea: true, codes: ["eea"] },
  { canon: "united kingdom", label: "United Kingdom", eea: false, codes: ["uk", "gb", "gbr", "great britain"] },
  { canon: "switzerland", label: "Switzerland", eea: false, codes: ["ch", "che"] },
  { canon: "united states", label: "United States", eea: false, codes: ["us", "usa"] },
  { canon: "canada", label: "Canada", eea: false, codes: ["ca", "can"] },
  { canon: "australia", label: "Australia", eea: false, codes: ["au", "aus"] },
  { canon: "india", label: "India", eea: false, codes: ["in", "ind"] },
  { canon: "japan", label: "Japan", eea: false, codes: ["jp", "jpn"] },
  { canon: "singapore", label: "Singapore", eea: false, codes: ["sg", "sgp"] },
  { canon: "brazil", label: "Brazil", eea: false, codes: ["br", "bra"] },
];

const PLACES: Record<string, string> = {};
const PLACE_LABELS: Record<string, string> = {};
const EEA = new Set<string>();
for (const country of COUNTRIES) {
  PLACES[country.canon] = country.canon;
  PLACE_LABELS[country.canon] = country.label;
  if (country.eea) EEA.add(country.canon);
  for (const code of country.codes) PLACES[code] = country.canon;
}

const MARGIN = 24;
const GAP = 200;
const ROW_GAP = 22;
const BODY = 12;
const CHIP_SIZE = 12;

function fail(message: string): never {
  throw new PrivacyMapError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | undefined {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return undefined;
}

function asList(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  if (!isRecord(value)) return [];
  if (isRecord(value.results) && Array.isArray(value.results.data)) return value.results.data;
  for (const key of ["results", "items", "data", "records", "nodes"]) {
    if (Array.isArray(value[key])) return value[key] as unknown[];
  }
  return [];
}

function stringsOf(value: unknown, keys: readonly string[] = ["name", "label", "value", "text", "category"]): string[] {
  if (typeof value === "string")
    return value
      .split(/[;]/)
      .flatMap((part) => part.split(","))
      .map((part) => part.trim())
      .filter(Boolean);
  const out: string[] = [];
  for (const item of asList(value)) {
    const direct = text(item);
    if (direct) {
      out.push(direct);
      continue;
    }
    if (!isRecord(item)) continue;
    const named = firstText(item, [...keys]);
    if (named) out.push(named);
  }
  return out;
}

function firstText(record: Record<string, unknown>, keys: string[]): string | undefined {
  for (const key of keys) {
    const value = text(record[key]);
    if (value) return value;
  }
  return undefined;
}

function joinList(record: Record<string, unknown>, keys: string[], itemKeys?: readonly string[]): string[] {
  const out: string[] = [];
  for (const key of keys) out.push(...stringsOf(record[key], itemKeys));
  return [...new Set(out)];
}

function yes(value: unknown): boolean {
  if (value === true) return true;
  return typeof value === "string" && /^(true|yes)$/i.test(value.trim());
}

function slug(value: string): string {
  const cleaned = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return cleaned || "item";
}

function uniqueId(base: string, used: Set<string>): string {
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

function canonPlace(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const key = value
    .trim()
    .toLowerCase()
    .replace(/\./g, "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return PLACES[key] ?? key;
}

/** A readable country name. Unknown codes stay as they were written. */
function placeLabel(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const canon = canonPlace(value);
  if (!canon) return undefined;
  return PLACE_LABELS[canon] ?? value.trim();
}

/** EEA countries share a region. Anywhere else is its own country. */
function regionOf(place: string | undefined): string | undefined {
  const canon = canonPlace(place);
  if (!canon) return undefined;
  return EEA.has(canon) ? "eea" : canon;
}

function crossBorder(place: string | undefined, home: string | undefined): boolean {
  const there = regionOf(place);
  const here = regionOf(home);
  return Boolean(there && here && there !== here);
}

function readSensitivity(value: unknown): Sensitivity | undefined {
  if (typeof value !== "string") return undefined;
  const name = value.trim().toLowerCase().replace(/[\s_]+/g, "-");
  switch (name) {
    case "public":
      return "public";
    case "internal":
      return "internal";
    case "confidential":
    case "restricted":
    case "special":
    case "special-category":
      return "confidential";
    case "customer-shareable":
    case "customer-content":
      return "customer-shareable";
    default:
      return undefined;
  }
}

function isArt9(name: string): boolean {
  const lower = name.toLowerCase();
  return ART9.some((item) => lower.includes(item));
}

function dataClassOf(name: string, sensitivity: Sensitivity): DataClass {
  const lower = name.toLowerCase();
  if (/authenticat|credential|password|secret/.test(lower)) return "credentials";
  if (/communication content|customer content|prompt content|message content/.test(lower))
    return "customer-content";
  if (sensitivity === "customer-shareable") return "customer-content";
  if (/technical|usage|telemetry|log data|device data/.test(lower)) return "telemetry";
  if (sensitivity === "public" || /^public\b/.test(lower)) return "public";
  return "personal";
}

function sensitivityOf(category: Category): Sensitivity {
  if (category.special || isArt9(category.name)) return "confidential";
  if (category.sensitivity) return category.sensitivity;
  const lower = category.name.toLowerCase();
  if (/authenticat|credential|password|\bfinancial\b|government id|national id/.test(lower))
    return "confidential";
  if (/communication content|customer content/.test(lower)) return "customer-shareable";
  if (/^public\b/.test(lower)) return "public";
  return "internal";
}

function strictest(categories: Category[]): DataClass | undefined {
  if (categories.length === 0) return undefined;
  const classes = categories.map((category) =>
    dataClassOf(category.name, sensitivityOf(category)),
  );
  return SEVERITY.find((item) => classes.includes(item)) ?? "personal";
}

function pickCollection(root: Record<string, unknown>, keys: string[]): unknown[] {
  for (const key of keys) if (key in root) return asList(root[key]);
  return [];
}

function unwrap(root: Record<string, unknown>): Record<string, unknown> {
  const markers = [
    "controllers",
    "dataControllers",
    "processingActivities",
    "controllerProcessingActivities",
    "activities",
    "categoriesOfProcessing",
    "processingCategories",
    "processorCategoriesOfProcessing",
    "vendors",
    "dataProcessingVendors",
    "subprocessors",
  ];
  const has = (record: Record<string, unknown>): boolean => markers.some((key) => key in record);
  if (has(root)) return root;
  if (isRecord(root.data) && has(root.data)) return root.data;
  if (isRecord(root.organization) && has(root.organization))
    return { ...root, ...root.organization };
  return root;
}

function readCategory(value: unknown): Category | null {
  if (typeof value === "string" && value.trim()) return { name: value.trim(), special: false };
  if (!isRecord(value)) return null;
  const name = firstText(value, ["name", "category", "dataCategory", "label"]);
  if (!name) return null;
  const system = firstText(value, ["system", "livesIn", "storedIn", "systemName"]);
  return {
    name,
    special:
      yes(value.specialCategory) ||
      yes(value.isSpecialCategory) ||
      yes(value.specialCategoryData) ||
      isArt9(name),
    ...(readSensitivity(value.sensitivity ?? value.classification)
      ? { sensitivity: readSensitivity(value.sensitivity ?? value.classification) }
      : {}),
    ...(firstText(value, ["retention", "retentionPeriod", "retentionSchedule"])
      ? { retention: firstText(value, ["retention", "retentionPeriod", "retentionSchedule"]) }
      : {}),
    ...(system ? { system } : {}),
  };
}

/** Same name on two systems is two rows. An exact repeat is one. */
function categoryKey(category: Category): string {
  return [
    category.name,
    category.system ?? "",
    category.retention ?? "",
    category.sensitivity ?? "",
    category.special ? "yes" : "no",
  ]
    .join("\0")
    .toLowerCase();
}

function categoriesOf(record: Record<string, unknown>, keys: string[]): Category[] {
  const out: Category[] = [];
  const seen = new Set<string>();
  for (const key of keys) {
    const raw = record[key];
    const items = typeof raw === "string" ? [raw] : asList(raw);
    for (const item of items) {
      const category = readCategory(item);
      if (!category) continue;
      const id = categoryKey(category);
      if (seen.has(id)) continue;
      seen.add(id);
      out.push(category);
    }
  }
  return out;
}

function refOf(value: unknown): { id?: string; name?: string } | null {
  const direct = text(value);
  if (direct) return { id: direct, name: direct };
  if (!isRecord(value)) return null;
  const id = firstText(value, ["id", "vendorId", "systemId", "controllerId"]);
  const name = firstText(value, ["name", "vendorName", "systemName"]);
  if (!id && !name) return null;
  return { ...(id ? { id } : {}), ...(name ? { name } : {}) };
}

interface Bag<T extends { id: string; name: string }> {
  items: T[];
  used: Set<string>;
}

function bag<T extends { id: string; name: string }>(): Bag<T> {
  return { items: [], used: new Set() };
}

function sameToken(left: string, right: string): boolean {
  return left.toLowerCase() === right.toLowerCase() || slug(left) === slug(right);
}

function findByRef<T extends { id: string; name: string }>(
  items: T[],
  ref: { id?: string; name?: string },
): T | undefined {
  const keys = [ref.id, ref.name].filter((item): item is string => Boolean(item));
  if (keys.length === 0) return undefined;
  return items.find((item) => keys.some((key) => sameToken(item.id, key) || sameToken(item.name, key)));
}

/** An id written again as an object is one system or vendor, not two rows. */
function firstIds(ids: (string | undefined)[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const id of ids) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

function rawRefs(record: Record<string, unknown>, keys: string[]): unknown[] {
  const out: unknown[] = [];
  for (const key of keys) {
    const raw = record[key];
    if (typeof raw === "string") out.push(raw);
    else out.push(...asList(raw));
  }
  return out;
}

function parseInventory(input: unknown): Inventory {
  if (!isRecord(input))
    fail(
      "expected a JSON object with controllers, processing activities, categories of processing, and vendors",
    );
  const root = unwrap(input);
  const ids = new Set<string>();
  const systems = bag<SystemRec>();
  const vendors = bag<VendorRec>();
  const controllers: ControllerRec[] = [];

  const addSystem = (value: unknown): string | undefined => {
    const ref = refOf(value);
    if (!ref) return undefined;
    const existing = findByRef(systems.items, ref);
    if (existing) {
      if (isRecord(value)) {
        const name = firstText(value, ["name", "systemName"]);
        const placeholder = [existing.id, ref.id].some((token) => token && sameToken(existing.name, token));
        if (name && placeholder && !sameToken(name, existing.id) && !(ref.id && sameToken(name, ref.id)))
          existing.name = name;
        const location = firstText(value, ["location", "country", "countryCode", "region"]);
        if (location && !existing.location) existing.location = location;
      }
      return existing.id;
    }
    const name = ref.name ?? ref.id ?? "System";
    const id = uniqueId(ref.id && !findByRef(systems.items, { id: ref.id }) ? slug(ref.id) : `sys-${slug(name)}`, ids);
    const location = isRecord(value)
      ? firstText(value, ["location", "country", "countryCode", "region"])
      : undefined;
    systems.items.push({ id, name, ...(location ? { location } : {}) });
    return id;
  };

  const addVendor = (value: unknown): string | undefined => {
    const ref = refOf(value);
    if (!ref) return undefined;
    const existing = findByRef(vendors.items, ref);
    if (existing) {
      if (isRecord(value)) fillVendor(existing, value);
      return existing.id;
    }
    const name = (isRecord(value) ? firstText(value, ["name", "vendorName"]) : undefined) ?? ref.name ?? ref.id ?? "Vendor";
    const id = uniqueId(ref.id ? slug(ref.id) : `vnd-${slug(name)}`, ids);
    const vendor: VendorRec = { id, name, special: false, activityRefs: [] };
    if (isRecord(value)) fillVendor(vendor, value);
    vendors.items.push(vendor);
    return id;
  };

  for (const item of pickCollection(root, ["systems", "assets"])) addSystem(item);
  for (const item of pickCollection(root, ["vendors", "dataProcessingVendors", "subprocessors"]))
    addVendor(item);

  for (const item of pickCollection(root, ["controllers", "dataControllers"])) {
    if (!isRecord(item) && typeof item !== "string") continue;
    const record = isRecord(item) ? item : { name: item };
    const name = firstText(record, ["name"]) ?? "Controller";
    const id = uniqueId(`ctrl-${slug(firstText(record, ["id"]) ?? name)}`, ids);
    const establishment = firstText(record, ["establishment", "location", "country", "countryCode"]);
    controllers.push({ id, name, ...(establishment ? { establishment } : {}) });
  }

  const activities: ActivityRec[] = [];
  const addActivity = (record: Record<string, unknown>, kind: ActivityRec["kind"]): void => {
    const name = firstText(record, ["name", "activityName"]) ?? "Processing activity";
    const given = firstText(record, ["id"]);
    const id = uniqueId(given ? slug(given) : `act-${slug(name)}`, ids);
    const systemIds = firstIds(rawRefs(record, ["systems", "assets", "dataStores"]).map((item) => addSystem(item)));
    const vendorIds = firstIds(
      rawRefs(record, ["vendors", "recipients", "subprocessors", "processingVendors"]).map((item) => addVendor(item)),
    );
    const categories = categoriesOf(record, [
      "dataCategories",
      "categoriesOfPersonalData",
      "personalDataCategories",
      "personalData",
    ]);
    for (const category of categories) if (category.system) addSystem(category.system);
    const custom = record.customFields ?? record.customFieldValues;
    activities.push({
      id,
      name,
      kind,
      ...(firstText(record, ["purpose", "processingPurpose"]) || joinList(record, ["purposes"])[0]
        ? {
            purpose:
              firstText(record, ["purpose", "processingPurpose"]) ?? joinList(record, ["purposes"]).join(" · "),
          }
        : {}),
      ...(firstText(record, ["businessFunction"]) || joinList(record, ["businessFunctions"])[0]
        ? {
            businessFunction:
              firstText(record, ["businessFunction"]) ?? joinList(record, ["businessFunctions"]).join(" · "),
          }
        : {}),
      lawfulBases: joinList(record, ["lawfulBases", "legalBases", "lawfulBasis", "legalBasis"]),
      subjects: joinList(record, ["dataSubjectCategories", "categoriesOfIndividuals", "dataSubjects"]),
      categories,
      systems: systemIds,
      vendors: vendorIds,
      jointControllers: joinList(record, ["jointControllers"]),
      locations: joinList(
        record,
        ["dataLocations", "locations", "internationalTransfers"],
        ["country", "countryCode", "name", "label", "value", "text"],
      ),
      ...(firstText(record, ["retention", "retentionPeriod", "retentionSchedule"])
        ? { retention: firstText(record, ["retention", "retentionPeriod", "retentionSchedule"]) }
        : {}),
      security: joinList(record, [
        "securityMeasures",
        "security",
        "technicalAndOrganisationalMeasures",
      ]),
      ...(firstText(record, ["protection", "inTransitProtection"])
        ? { protection: firstText(record, ["protection", "inTransitProtection"]) }
        : {}),
      ...(firstText(record, ["storageTransferMechanism", "internationalTransferMechanism"])
        ? {
            storageMechanism: firstText(record, [
              "storageTransferMechanism",
              "internationalTransferMechanism",
            ]),
          }
        : {}),
      onBehalfOf: joinList(record, ["controllers", "associatedControllers", "onBehalfOf"]),
      customFields: isRecord(custom) && Object.keys(custom).length > 0,
    });
  };

  for (const item of pickCollection(root, [
    "processingActivities",
    "controllerProcessingActivities",
    "activities",
  ])) {
    if (isRecord(item)) addActivity(item, "controller");
  }
  for (const item of pickCollection(root, [
    "categoriesOfProcessing",
    "processingCategories",
    "processorCategoriesOfProcessing",
  ])) {
    if (isRecord(item)) addActivity(item, "processor");
  }

  for (const vendor of vendors.items) {
    for (const ref of vendor.activityRefs) {
      const activity = activities.find(
        (item) => sameToken(item.id, ref) || sameToken(item.name, ref),
      );
      if (activity && !activity.vendors.includes(vendor.id)) activity.vendors.push(vendor.id);
    }
  }

  const orgRecord = isRecord(root.organization) ? root.organization : undefined;
  const organization =
    (typeof root.organization === "string" ? text(root.organization) : undefined) ??
    (typeof root.organisation === "string" ? text(root.organisation) : undefined) ??
    text(root.org) ??
    (orgRecord ? firstText(orgRecord, ["name"]) : undefined) ??
    controllers[0]?.name ??
    "Unnamed organization";
  const establishment =
    firstText(root, ["establishment", "controllerEstablishment"]) ??
    (orgRecord ? firstText(orgRecord, ["establishment", "location", "country"]) : undefined) ??
    controllers[0]?.establishment;

  if (activities.length === 0 && vendors.items.length === 0)
    fail(
      "the export has no processing activities, categories of processing, or vendors to draw",
    );

  return {
    organization,
    ...(establishment ? { establishment } : {}),
    fictional: root.fictional === true,
    controllers,
    systems: systems.items,
    vendors: vendors.items,
    activities,
  };
}

function fillVendor(vendor: VendorRec, record: Record<string, unknown>): void {
  const name = firstText(record, ["name", "vendorName"]);
  if (name) vendor.name = name;
  const location = firstText(record, [
    "location",
    "country",
    "countryCode",
    "headquarters",
    "headquartersLocation",
  ]);
  if (location) vendor.location = location;
  if (
    yes(record.handlesSpecialCategoryData) ||
    yes(record.specialCategoryData) ||
    yes(record.specialCategory)
  )
    vendor.special = true;
  const mechanism = firstText(record, [
    "transferMechanism",
    "internationalTransferMechanism",
    "safeguard",
    "transferSafeguard",
  ]);
  if (mechanism) vendor.mechanism = mechanism;
  for (const item of asList(record.processingActivities ?? record.activities)) {
    const ref = refOf(item) ?? (isRecord(item) ? { name: firstText(item, ["name", "activityName"]) } : null);
    const label = ref?.name ?? ref?.id;
    if (label && !vendor.activityRefs.includes(label)) vendor.activityRefs.push(label);
    if (!isRecord(item)) continue;
    if (yes(item.handlesSpecialCategoryData)) vendor.special = true;
  }
}

function systemBy(inventory: Inventory, id: string): SystemRec | undefined {
  return inventory.systems.find((item) => item.id === id);
}

function vendorBy(inventory: Inventory, id: string): VendorRec | undefined {
  return inventory.vendors.find((item) => item.id === id);
}

function activitiesFor(inventory: Inventory, vendor: VendorRec): ActivityRec[] {
  const linked = inventory.activities.filter((activity) => activity.vendors.includes(vendor.id));
  if (linked.length > 0) return linked;
  return inventory.activities.filter((activity) =>
    vendor.activityRefs.some((ref) => sameToken(activity.id, ref) || sameToken(activity.name, ref)),
  );
}

function retentionOf(activity: ActivityRec): string {
  if (activity.retention) return activity.retention;
  const listed = [
    ...new Set(activity.categories.flatMap((category) => (category.retention ? [category.retention] : []))),
  ];
  if (listed.length === 1) return listed[0]!;
  if (listed.length > 1) return "per category, on the store";
  return "not in this export";
}

function line(label: string, value: string | undefined, empty: string): string {
  return `${label}: ${value && value.length > 0 ? value : empty}`;
}

function subprocessorLines(activity: ActivityRec): string[] {
  const lines = [
    activity.kind === "processor" ? "Art. 30(2) processor record" : "Art. 30(1) controller record",
  ];
  if (activity.onBehalfOf.length > 0) lines.push(`On behalf of: ${activity.onBehalfOf.join(" · ")}`);
  if (activity.kind === "controller" || activity.lawfulBases.length > 0)
    lines.push(line("Legal basis", activity.lawfulBases.join(" · "), "not in this export"));
  lines.push(`Retention: ${retentionOf(activity)}`);
  return lines;
}

function activityLines(activity: ActivityRec): string[] {
  const lines = [
    activity.kind === "processor" ? "Art. 30(2) processor record" : "Art. 30(1) controller record",
  ];
  if (activity.onBehalfOf.length > 0) lines.push(`On behalf of: ${activity.onBehalfOf.join(" · ")}`);
  lines.push(line("Purpose", activity.purpose, "not in this export"));
  if (activity.businessFunction) lines.push(`Function: ${activity.businessFunction}`);
  if (activity.kind === "controller" || activity.lawfulBases.length > 0)
    lines.push(line("Legal basis", activity.lawfulBases.join(" · "), "not in this export"));
  lines.push(`Retention: ${retentionOf(activity)}`);
  if (activity.subjects.length > 0) lines.push(`Subjects: ${activity.subjects.join(" · ")}`);
  if (activity.jointControllers.length > 0)
    lines.push(`Joint controller: ${activity.jointControllers.join(" · ")}`);
  if (activity.security.length > 0) lines.push(`Security: ${activity.security.join(" · ")}`);
  return lines;
}

/** One entry per country. Ireland and IRL are the same place. Germany stays, even inside the EEA. */
function distinctPlaces(places: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const place of places) {
    const canon = canonPlace(place);
    if (!canon || seen.has(canon)) continue;
    seen.add(canon);
    out.push(place);
  }
  return out;
}

function storesFor(inventory: Inventory, activity: ActivityRec): { system: SystemRec; categories: Category[] }[] {
  const home = inventory.establishment;
  const explicit = new Map<string, Category[]>();
  const loose: Category[] = [];
  for (const category of activity.categories) {
    if (!category.system) {
      loose.push(category);
      continue;
    }
    const system =
      inventory.systems.find((item) => sameToken(item.name, category.system!)) ??
      inventory.systems.find((item) => sameToken(item.id, category.system!));
    const key = system?.id ?? category.system;
    const list = explicit.get(key) ?? [];
    list.push(category);
    explicit.set(key, list);
  }
  const chosen: { system: SystemRec; categories: Category[] }[] = [];
  const listed = activity.systems.map((id) => systemBy(inventory, id)).filter((item): item is SystemRec => Boolean(item));
  if (listed.length === 0 && explicit.size === 0) {
    const places = activity.locations.length > 0 ? distinctPlaces(activity.locations) : home ? [home] : [];
    if (places.length === 0) {
      chosen.push({
        system: { id: `${activity.id}-records`, name: "Records" },
        categories: activity.categories,
      });
    } else {
      places.forEach((location, index) => {
        chosen.push({
          system: {
            id: places.length === 1 ? `${activity.id}-records` : `${activity.id}-records-${index + 1}`,
            name: "Records",
            location,
          },
          categories: activity.categories,
        });
      });
    }
    return chosen;
  }
  const seen = new Set<string>();
  for (const system of listed) {
    if (seen.has(system.id)) continue;
    seen.add(system.id);
    const mine = explicit.get(system.id) ?? explicit.get(system.name) ?? [];
    chosen.push({ system, categories: mine });
  }
  for (const [key, categories] of explicit) {
    if (seen.has(key)) continue;
    const system = systemBy(inventory, key) ?? {
      id: `${activity.id}-${slug(key)}`,
      name: key,
    };
    seen.add(system.id);
    chosen.push({ system, categories });
  }
  if (loose.length > 0) {
    if (chosen.length === 0) {
      chosen.push({
        system: { id: `${activity.id}-records`, name: "Records", ...(home ? { location: home } : {}) },
        categories: loose,
      });
    } else {
      const first = chosen[0]!;
      first.categories = [...loose, ...first.categories];
    }
  }
  const covered = new Set<string>();
  for (const store of chosen) {
    const canon = canonPlace(store.system.location);
    if (canon) covered.add(canon);
  }
  let extra = 0;
  for (const location of distinctPlaces(activity.locations)) {
    const canon = canonPlace(location);
    if (!canon || covered.has(canon)) continue;
    covered.add(canon);
    extra += 1;
    chosen.push({
      system: {
        id: `${activity.id}-place-${extra}`,
        name: "Records",
        location,
      },
      categories: activity.categories,
    });
  }
  return chosen;
}

interface Stack {
  height: number;
  place: (x: number, y: number, prefix: string) => DiagramElement[];
}

function categoryStack(categories: Category[], width: number): Stack {
  const rows: { category: Category; chip: Sensitivity; beside: boolean; nameWidth: number; nameLines: number }[] = [];
  let height = 0;
  for (const category of categories) {
    const chip = sensitivityOf(category);
    const mark = CHIP[chip];
    const chipWidth = measureText(mark.text, CHIP_SIZE, 700);
    const art9 = category.special || isArt9(category.name);
    const label = `${category.name}${art9 ? " · Art. 9" : ""}${category.retention ? ` · ${category.retention}` : ""}`;
    const remain = width - chipWidth - 14;
    const beside = remain >= 80 && measureText(label, BODY, 400) <= remain;
    const nameWidth = beside ? remain : width;
    const nameLines = wrapText(label, BODY, 400, nameWidth).length;
    const rowHeight = beside
      ? Math.max(lineHeight(CHIP_SIZE), nameLines * lineHeight(BODY))
      : lineHeight(CHIP_SIZE) + 4 + nameLines * lineHeight(BODY);
    rows.push({ category, chip, beside, nameWidth, nameLines });
    height += rowHeight + 8;
  }
  return {
    height,
    place: (x, y, prefix) => {
      const elements: DiagramElement[] = [];
      let cursor = y;
      rows.forEach((row, index) => {
        const mark = CHIP[row.chip];
        const chipWidth = measureText(mark.text, CHIP_SIZE, 700);
        const art9 = row.category.special || isArt9(row.category.name);
        const label = `${row.category.name}${art9 ? " · Art. 9" : ""}${row.category.retention ? ` · ${row.category.retention}` : ""}`;
        const chipId = `${prefix}-chip-${index + 1}`;
        const nameId = `${prefix}-cat-${index + 1}`;
        const chipEl: TextboxElement = {
          tag: "Textbox",
          id: chipId,
          text: mark.text,
          x,
          y: cursor,
          fontSize: CHIP_SIZE,
          fontWeight: 700,
          color: mark.color,
          bgColor: mark.bg,
        };
        const nameEl: TextboxElement = {
          tag: "Textbox",
          id: nameId,
          text: label,
          x: row.beside ? x + chipWidth + 14 : x,
          y: row.beside ? cursor : cursor + lineHeight(CHIP_SIZE) + 4,
          width: row.nameWidth,
          wrap: true,
          fontSize: BODY,
          color: "#1a1a1a",
        };
        elements.push(chipEl, nameEl);
        const rowHeight = row.beside
          ? Math.max(lineHeight(CHIP_SIZE), row.nameLines * lineHeight(BODY))
          : lineHeight(CHIP_SIZE) + 4 + row.nameLines * lineHeight(BODY);
        cursor += rowHeight + 8;
      });
      return elements;
    },
  };
}

function shapeHeight(specs: TextSpec[], width: number): number {
  const maxText = Math.max(40, width - 20);
  let textHeight = 0;
  specs.forEach((spec, index) => {
    const fontSize = spec.fontSize ?? BODY;
    const fontWeight = spec.fontWeight ?? 400;
    if (index > 0) textHeight += 2;
    textHeight += wrapText(spec.text, fontSize, fontWeight, maxText).length * lineHeight(fontSize);
  });
  return Math.ceil(textHeight + 22);
}

function specsOf(title: string, lines: string[]): TextSpec[] {
  return [
    { text: title, fontSize: 13, fontWeight: 700, color: "#1a1a1a", hAlign: "left" },
    ...lines.map(
      (line): TextSpec => ({ text: line, fontSize: BODY, fontWeight: 400, color: "#1a1a1a", hAlign: "left" }),
    ),
  ];
}

function titleInset(title: string, width: number): number {
  const lines = wrapText(title, BODY, 700, Math.max(40, width - 24));
  return 9 + lines.length * lineHeight(BODY) + 10;
}

function fitLabel(candidates: string[]): string {
  const budget = GAP - 28;
  for (const candidate of candidates) {
    if (measureText(candidate, BODY, 500) + 10 <= budget) return candidate;
  }
  return candidates[candidates.length - 1] ?? "";
}

function shortMechanism(value: string | undefined, abroad: boolean): string {
  if (!abroad) return "No transfer";
  if (!value) return "Safeguard unstated";
  const lower = value.toLowerCase();
  if (lower.includes("standard contractual")) return "SCCs";
  if (lower.includes("binding corporate")) return "BCRs";
  if (lower.includes("adequacy")) return "Adequacy";
  if (lower.includes("derogation")) return "Derogation";
  if (lower.includes("consent")) return "Consent";
  return value;
}

function dataLabel(n: number, categories: Category[], protection?: string): string {
  const head = categories[0]?.name ?? "Categories unstated";
  const extra = categories.length > 1 ? ` +${categories.length - 1}` : "";
  const prot = protection ? ` (${protection})` : "";
  const kind = strictest(categories);
  const fallback = kind ? `${n}. ${kind === "customer-content" ? "Customer content" : kind[0]!.toUpperCase()}${kind.slice(1)}` : `${n}. Unstated`;
  return fitLabel([
    `${n}. ${head}${extra}${prot}`,
    `${n}. ${head}${prot}`,
    `${n}. ${head}`,
    fallback,
  ]);
}

function transferLabel(
  n: number,
  mechanism: string | undefined,
  abroad: boolean,
  categories: Category[] = [],
): string {
  const short = shortMechanism(mechanism, abroad);
  const head = categories[0]?.name;
  const extra = categories.length > 1 ? ` +${categories.length - 1}` : "";
  const withData = head
    ? [`${n}. ${head}${extra} (${short})`, `${n}. ${head} (${short})`]
    : [];
  const full = abroad ? (mechanism ?? "Safeguard unstated") : "No transfer";
  return fitLabel([...withData, `${n}. ${full}`, `${n}. ${short}`]);
}

function flow(
  id: string,
  from: string,
  to: string,
  label: string,
  dataClass: DataClass | undefined,
  abroad: boolean,
  protection?: string,
): RelationshipElement {
  return {
    tag: "Relationship",
    id,
    from,
    to,
    fromPort: "right",
    toPort: "left",
    label,
    lineStyle: abroad ? "dashed" : "solid",
    lineWidth: 1.5,
    ...(abroad ? { role: "external" } : {}),
    ...(protection ? { protection } : {}),
    ...(dataClass ? { dataClass, color: DATA_CLASS_COLORS[dataClass] } : { color: "#777777" }),
  };
}

function banner(): TextboxElement {
  return {
    tag: "Textbox",
    id: "classification",
    text: "INTERNAL · DRAFT",
    x: MARGIN,
    y: 18,
    fontSize: 13,
    fontWeight: 700,
    color: "#5c4400",
    bgColor: "#fff2cc",
  };
}

function headerBlock(
  title: string,
  subtitle: string,
  width: number,
): { elements: DiagramElement[]; bottom: number } {
  const elements: DiagramElement[] = [banner()];
  const bannerWidth = measureText("INTERNAL · DRAFT", 13, 700);
  elements.push({
    tag: "Textbox",
    id: "title",
    text: title,
    x: MARGIN + bannerWidth + 18,
    y: 16,
    fontSize: 18,
    fontWeight: 700,
    color: "#1a1a1a",
  });
  const subWidth = width - MARGIN * 2;
  const subLines = wrapText(subtitle, BODY, 400, subWidth);
  elements.push({
    tag: "Textbox",
    id: "subtitle",
    text: subtitle,
    x: MARGIN,
    y: 48,
    width: subWidth,
    wrap: true,
    fontSize: BODY,
    color: "#333333",
  });
  return { elements, bottom: 48 + subLines.length * lineHeight(BODY) + 16 };
}

function legend(x: number, y: number, width: number, home: string | undefined): { elements: DiagramElement[]; height: number } {
  const elements: DiagramElement[] = [];
  let cursor = x;
  (Object.keys(CHIP) as Sensitivity[]).forEach((kind) => {
    const mark = CHIP[kind];
    elements.push({
      tag: "Textbox",
      id: `legend-${kind}`,
      text: mark.text,
      x: cursor,
      y,
      fontSize: CHIP_SIZE,
      fontWeight: 700,
      color: mark.color,
      bgColor: mark.bg,
    });
    cursor += measureText(mark.text, CHIP_SIZE, 700) + 22;
  });
  const sentence = [
    "Chips mark sensitivity: PUBLIC is public data, INTERNAL is ordinary personal data, CONFIDENTIAL is special-category (Art. 9), financial, or credentials, and CUSTOMER-SHAREABLE is customer content.",
    "A dashed line leaves the establishment's region" +
      (home ? ` (${placeLabel(home) ?? home})` : "") +
      ". Countries in the EEA count as one region, so Ireland to Germany is not a transfer. The UK and anywhere else are.",
    "Flow color is the strictest data class on that hop: gold customer content, purple personal, red credentials, blue telemetry, grey public.",
  ].join(" ");
  const lines = wrapText(sentence, BODY, 400, width);
  elements.push({
    tag: "Textbox",
    id: "legend",
    text: sentence,
    x,
    y: y + lineHeight(CHIP_SIZE) + 12,
    width,
    wrap: true,
    fontSize: BODY,
    color: "#333333",
  });
  return { elements, height: lineHeight(CHIP_SIZE) + 12 + lines.length * lineHeight(BODY) };
}

function columnHeads(labels: string[], xs: number[], y: number): TextboxElement[] {
  return labels.map((label, index) => ({
    tag: "Textbox",
    id: `column-${index + 1}`,
    text: label,
    x: xs[index]!,
    y,
    fontSize: BODY,
    fontWeight: 700,
    color: "#1a1a1a",
  }));
}

interface Frame {
  id: string;
  title: string;
  width: number;
  body: number;
  abroad: boolean;
  fill: string;
  stroke: string;
  titleColor: string;
}

function groupBox(frame: Frame, x: number, y: number, height: number): GroupElement {
  return {
    tag: "Group",
    id: frame.id,
    x,
    y,
    width: frame.width,
    height,
    title: { text: frame.title, fontSize: BODY, fontWeight: 700, color: frame.titleColor },
    color: frame.stroke,
    bgColor: frame.fill,
    borderWidth: 1.5,
    ...(frame.abroad ? { borderStyle: "dashed" as const, role: "external" as const } : {}),
  };
}

function card(
  id: string,
  title: string,
  lines: string[],
  x: number,
  y: number,
  width: number,
  height: number,
  abroad: boolean,
): ShapeElement {
  return {
    tag: "Shape",
    id,
    shape: "rounded",
    x,
    y,
    width,
    height,
    vAlign: "top",
    color: abroad ? "#1f3a5f" : "#6c8ebf",
    bgColor: abroad ? "#ffffff" : "#dae8fc",
    borderWidth: 1.5,
    ...(abroad ? { borderStyle: "dashed", role: "external" } : {}),
    texts: specsOf(title, lines),
  };
}

function recipientLines(vendor: VendorRec | undefined, abroad: boolean, home: string | undefined): string[] {
  const homeName = placeLabel(home) ?? home;
  if (!vendor) {
    return [
      homeName ? `Stays in ${homeName}` : "No external recipient",
      "No cross-border transfer",
    ];
  }
  const lines = [
    placeLabel(vendor.location) ?? "Location unstated",
    abroad ? "Cross-border transfer" : "No cross-border transfer",
  ];
  if (abroad) lines.push(`Safeguard: ${vendor.mechanism ?? "unstated"}`);
  lines.push(`Special category data: ${vendor.special ? "yes" : "no"}`);
  return lines;
}

function buildMap(inventory: Inventory, title: string): Diagram {
  const home = inventory.establishment;
  const columns = [400, 420, 400];
  const xs = [MARGIN, MARGIN + columns[0]! + GAP, MARGIN + columns[0]! + GAP + columns[1]! + GAP];
  const width = xs[2]! + columns[2]! + MARGIN;
  const subtitle = [
    `${inventory.organization}`,
    home ? `establishment ${placeLabel(home) ?? home}` : "establishment unstated, so no transfer is marked",
    "GDPR Article 30",
    inventory.fictional ? "Fictional example, not a real controller." : "Drawn from the inventory file.",
  ].join(" · ");
  const head = headerBlock(title, subtitle, width);
  const elements: DiagramElement[] = [...head.elements];
  const headY = head.bottom;
  elements.push(...columnHeads(["Where data lives", "Article 30 record", "Who processes it"], xs, headY));
  let y = headY + lineHeight(BODY) + 12;
  let flowNo = 1;
  for (const activity of inventory.activities) {
    const stores = storesFor(inventory, activity);
    const storeTitles = stores.map((store) => {
      const place = placeLabel(store.system.location);
      const abroad = crossBorder(place, home);
      const where = place ? `${store.system.name} · ${place}` : store.system.name;
      return { ...store, title: abroad ? `${where} · stored abroad` : where, abroad };
    });
    const inner = columns[0]! - 28;
    const stacks = storeTitles.map((store) => categoryStack(store.categories, inner));
    const headings = storeTitles.length;
    const headingHeight = (title: string): number =>
      wrapText(title, BODY, 700, inner).length * lineHeight(BODY) + 6;
    const leftBody =
      storeTitles.reduce((sum, store, index) => {
        const heading = headings > 1 ? headingHeight(store.title) : 0;
        return sum + heading + Math.max(stacks[index]!.height, lineHeight(BODY));
      }, 0) + 8;
    const leftInset = titleInset(storeTitles.length === 1 ? storeTitles[0]!.title : "Where it lives", columns[0]!);
    const recordLines = activityLines(activity);
    const midH = shapeHeight(specsOf(activity.name, recordLines), columns[1]!);
    const vendors = activity.vendors
      .map((id) => vendorBy(inventory, id))
      .filter((item): item is VendorRec => Boolean(item));
    const recipientTitle =
      vendors.length === 0
        ? "No external recipient"
        : vendors.length === 1
          ? vendors[0]!.name
          : "Recipients";
    const recipientBody = vendors.length === 0
      ? recipientLines(undefined, false, home)
      : vendors.flatMap((vendor, index) => {
          const abroad = crossBorder(vendor.location, home);
          const block = recipientLines(vendor, abroad, home);
          return vendors.length > 1 ? [`${vendor.name}`, ...block] : block;
        });
    const anyAbroad = vendors.some((vendor) => crossBorder(vendor.location, home));
    const rightH = shapeHeight(specsOf(recipientTitle, recipientBody), columns[2]!);
    const leftH = leftInset + leftBody + 12;
    const rowH = Math.max(leftH, midH, rightH, 96);
    const leftId = `${activity.id}-lives`;
    const midId = `${activity.id}-record`;
    const rightId = `${activity.id}-recipient`;
    const leftAbroad = storeTitles.length === 1 && storeTitles[0]!.abroad;
    elements.push(
      groupBox(
        {
          id: leftId,
          title: storeTitles.length === 1 ? storeTitles[0]!.title : "Where it lives",
          width: columns[0]!,
          body: leftBody,
          abroad: leftAbroad,
          fill: "#fff2cc",
          stroke: "#5c4400",
          titleColor: "#5c4400",
        },
        xs[0]!,
        y,
        rowH,
      ),
    );
    let innerY = y + leftInset;
    storeTitles.forEach((store, index) => {
      if (storeTitles.length > 1) {
        elements.push({
          tag: "Textbox",
          id: `${leftId}-store-${index + 1}`,
          containerId: leftId,
          text: store.title,
          x: xs[0]! + 14,
          y: innerY,
          width: inner,
          wrap: true,
          fontSize: BODY,
          fontWeight: 700,
          color: "#1a1a1a",
        });
        innerY += headingHeight(store.title);
      }
      const stack = stacks[index]!;
      if (store.categories.length === 0) {
        elements.push({
          tag: "Textbox",
          id: `${leftId}-empty-${index + 1}`,
          containerId: leftId,
          text: "No categories assigned",
          x: xs[0]! + 14,
          y: innerY,
          fontSize: BODY,
          color: "#1a1a1a",
        });
        innerY += lineHeight(BODY) + 8;
      } else {
        for (const element of stack.place(xs[0]! + 14, innerY, `${leftId}-${index + 1}`)) {
          elements.push({ ...element, containerId: leftId });
        }
        innerY += stack.height;
      }
    });
    elements.push(card(midId, activity.name, recordLines, xs[1]!, y, columns[1]!, rowH, false));
    elements.push(
      card(rightId, recipientTitle, recipientBody, xs[2]!, y, columns[2]!, rowH, anyAbroad),
    );
    const dataClass = strictest(activity.categories);
    const outAbroad = anyAbroad;
    const storeAbroad = storeTitles.some((store) => store.abroad);
    elements.push(
      flow(
        `${activity.id}-in`,
        leftId,
        midId,
        storeAbroad
          ? transferLabel(flowNo, activity.storageMechanism, true, activity.categories)
          : dataLabel(flowNo, activity.categories, activity.protection),
        dataClass,
        storeAbroad,
        activity.protection,
      ),
    );
    flowNo += 1;
    elements.push(
      flow(
        `${activity.id}-out`,
        midId,
        rightId,
        transferLabel(
          flowNo,
          vendors.map((vendor) => vendor.mechanism).find(Boolean),
          outAbroad,
          activity.categories,
        ),
        dataClass,
        outAbroad,
        activity.protection,
      ),
    );
    flowNo += 1;
    y += rowH + ROW_GAP;
  }
  const note = legend(MARGIN, y, width - MARGIN * 2, home);
  elements.push(...note.elements);
  return finish(inventory, title, "map", subtitle, elements);
}

function buildSubprocessors(inventory: Inventory, title: string): Diagram {
  if (inventory.vendors.length === 0)
    fail("this export has no vendors; the map view still shows processing activities");
  const home = inventory.establishment;
  const columns = [560, 460];
  const xs = [MARGIN, MARGIN + columns[0]! + GAP];
  const width = xs[1]! + columns[1]! + MARGIN;
  const subtitle = [
    `${inventory.organization}`,
    home ? `establishment ${placeLabel(home) ?? home}` : "establishment unstated, so no transfer is marked",
    "Subprocessors linked from the inventory",
    "Activities with no vendor are on the map view only.",
    inventory.fictional ? "Fictional example, not a real controller." : "Drawn from the inventory file.",
  ].join(" · ");
  const head = headerBlock(title, subtitle, width);
  const elements: DiagramElement[] = [...head.elements];
  elements.push(...columnHeads(["Records, sensitivity, and retention", "Subprocessor"], xs, head.bottom));
  let y = head.bottom + lineHeight(BODY) + 12;
  let flowNo = 1;
  for (const vendor of inventory.vendors) {
    const activities = activitiesFor(inventory, vendor);
    const categories = dedupeCategories([
      ...activities.flatMap((activity) => activity.categories),
    ]);
    if (categories.some((category) => category.special || isArt9(category.name))) vendor.special = true;
    const abroad = crossBorder(vendor.location, home);
    const recordLines = activities.length
      ? activities.flatMap((activity, index) => {
          const lines = subprocessorLines(activity);
          return activities.length > 1 ? [`${index + 1}. ${activity.name}`, ...lines] : lines;
        })
      : ["No processing activity in this export names this vendor."];
    const titleText = activities.length === 1 ? activities[0]!.name : vendor.name;
    const inner = columns[0]! - 28;
    const stack = categoryStack(categories, inner);
    const inset = titleInset(titleText, columns[0]!);
    const textBlock = recordLines.reduce((sum, line) => {
      return sum + wrapText(line, BODY, 400, inner).length * lineHeight(BODY) + 2;
    }, 0);
    const leftH = inset + textBlock + (categories.length ? stack.height + 8 : lineHeight(BODY)) + 14;
    const rightLines = recipientLines(vendor, abroad, home);
    const rightH = shapeHeight(specsOf(vendor.name, rightLines), columns[1]!);
    const rowH = Math.max(leftH, rightH, 110);
    const leftId = `${vendor.id}-records`;
    const rightId = `${vendor.id}-vendor`;
    elements.push(
      groupBox(
        {
          id: leftId,
          title: titleText,
          width: columns[0]!,
          body: 0,
          abroad: false,
          fill: "#dae8fc",
          stroke: "#6c8ebf",
          titleColor: "#1a1a1a",
        },
        xs[0]!,
        y,
        rowH,
      ),
    );
    let innerY = y + inset;
    recordLines.forEach((line, index) => {
      const wrapped = wrapText(line, BODY, 400, inner);
      elements.push({
        tag: "Textbox",
        id: `${leftId}-line-${index + 1}`,
        containerId: leftId,
        text: line,
        x: xs[0]! + 14,
        y: innerY,
        width: inner,
        wrap: true,
        fontSize: BODY,
        color: "#1a1a1a",
      });
      innerY += wrapped.length * lineHeight(BODY) + 2;
    });
    innerY += 6;
    if (categories.length === 0) {
      elements.push({
        tag: "Textbox",
        id: `${leftId}-empty`,
        containerId: leftId,
        text: "No data categories in this export",
        x: xs[0]! + 14,
        y: innerY,
        fontSize: BODY,
        color: "#1a1a1a",
      });
    } else {
      for (const element of stack.place(xs[0]! + 14, innerY, leftId)) {
        elements.push({ ...element, containerId: leftId });
      }
    }
    elements.push(card(rightId, vendor.name, rightLines, xs[1]!, y, columns[1]!, rowH, abroad));
    const dataClass = strictest(categories);
    elements.push(
      flow(
        `${vendor.id}-flow`,
        leftId,
        rightId,
        abroad
          ? transferLabel(flowNo, vendor.mechanism, true, categories)
          : dataLabel(flowNo, categories, activities.find((activity) => activity.protection)?.protection),
        dataClass,
        abroad,
        activities.find((activity) => activity.protection)?.protection,
      ),
    );
    flowNo += 1;
    y += rowH + ROW_GAP;
  }
  const note = legend(MARGIN, y, width - MARGIN * 2, home);
  elements.push(...note.elements);
  return finish(inventory, title, "subprocessors", subtitle, elements);
}

function dedupeCategories(categories: Category[]): Category[] {
  const seen = new Set<string>();
  const out: Category[] = [];
  for (const category of categories) {
    const key = categoryKey(category);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(category);
  }
  return out;
}

function markSpecialVendors(inventory: Inventory): void {
  for (const vendor of inventory.vendors) {
    const special = activitiesFor(inventory, vendor).some((activity) =>
      activity.categories.some((category) => category.special || isArt9(category.name)),
    );
    if (special) vendor.special = true;
  }
}

function finish(
  inventory: Inventory,
  title: string,
  view: PrivacyView,
  subtitle: string,
  elements: DiagramElement[],
): Diagram {
  const notes: string[] = [];
  if (inventory.activities.some((activity) => activity.customFields))
    notes.push("Custom fields on processing activities are not drawn. The Article 30 fields are.");
  if (!inventory.establishment)
    notes.push("No establishment was set, so cross-border transfers are not marked.");
  return {
    title,
    description: `${subtitle} Diagram-kit reads a file and does not call Vanta or any other API.`,
    layout: { mode: "fixed" },
    routing: { mode: "auto" },
    audit: {
      type: "data-flow",
      classification: "internal",
      status: "draft",
      sources: ["Data inventory file shaped like a Vanta export. Not a live pull."],
    },
    source: { tool: "privacy-map", view, ...(notes.length > 0 ? { notes } : {}) },
    elements,
  };
}

/** Reads the export and lays out one view. The same file always produces the same diagram. */
export function importPrivacyMap(input: unknown, options: PrivacyMapOptions = {}): Diagram {
  const view = options.view ?? "map";
  const inventory = parseInventory(input);
  markSpecialVendors(inventory);
  const title =
    options.title ??
    (view === "subprocessors"
      ? `Subprocessors: ${inventory.organization}`
      : `Privacy map: ${inventory.organization}`);
  switch (view) {
    case "map":
      if (inventory.activities.length === 0)
        fail("the map view needs at least one processing activity or category of processing");
      return buildMap(inventory, title);
    case "subprocessors":
      return buildSubprocessors(inventory, title);
    default: {
      const exhaustive: never = view;
      return fail(`unknown privacy map view ${String(exhaustive)}`);
    }
  }
}
