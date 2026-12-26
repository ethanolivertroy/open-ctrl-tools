// Catalog search shared by the Worker (MCP, JSON and Markdown search endpoints) and the browser
// (catalog filter, WebMCP tool). Pure functions over plain objects: no imports from the catalog,
// so the browser bundle stays free of README text.

export interface SearchDoc {
  slug: string;
  category: string;
  title: string;
  tagline: string;
  summary: string;
  useWhen: string | null;
  stack: string[];
  frameworks: string[];
  targets: string[];
  interfaces: string[];
  skills: { name: string }[];
  /** Slug of the package that replaces this one, if any. */
  supersededBy?: string | null;
  /** Slug of the package this one is an add-on for, if any. */
  companionOf?: string | null;
  /** Full README text. Present in the Worker, absent in the browser. */
  readme?: string;
}

export interface SearchFilters {
  category?: string;
  framework?: string;
  target?: string;
  interface?: string;
}

export interface SearchOptions extends SearchFilters {
  limit?: number;
}

export interface SearchHit<T extends SearchDoc> {
  item: T;
  score: number;
  /** Query terms that matched, in query order. */
  matched: string[];
}

/** Words that carry no signal in "audit my okta tenant for fedramp". */
const STOPWORDS = new Set(
  'a an and are as at be by can do does for from how i in is it me my of on or our that the their this to us we what which with you your against need want help please check tool tools find get use using run'.split(
    ' ',
  ),
);

/** What people type -> what the catalog says. Each alias is tried in addition to the term itself. */
const ALIASES: Record<string, string[]> = {
  gcp: ['google cloud'],
  gws: ['google workspace'],
  workspace: ['google workspace'],
  gsuite: ['google workspace'],
  k8s: ['kubernetes'],
  kube: ['kubernetes'],
  iac: ['terraform', 'infrastructure as code'],
  tf: ['terraform'],
  pci: ['pci dss'],
  iso: ['iso 27001'],
  iso27001: ['iso 27001'],
  soc2: ['soc 2'],
  fips: ['cmvp / fips 140', 'fips'],
  cmvp: ['cmvp / fips 140'],
  crypto: ['cmvp', 'cryptographic'],
  kev: ['cisa kev'],
  cve: ['cisa kev', 'cve'],
  vuln: ['cisa kev', 'vulnerabilit'],
  stig: ['disa stig'],
  rmf: ['emass / rmf'],
  emass: ['emass'],
  mfa: ['duo', 'multi-factor', 'mfa'],
  sso: ['okta'],
  idp: ['okta', 'identity'],
  identity: ['okta', 'duo', 'identity'],
  siem: ['splunk'],
  logging: ['splunk'],
  bedrock: ['aws', 'bedrock'],
  pqc: ['post quantum'],
  quantum: ['post quantum'],
  drawio: ['draw io'],
  llm: ['bedrock', 'owasp llm top 10', 'llm'],
  ai: ['nist ai rmf', 'bedrock', 'agent'],
  mesh: ['service mesh'],
  istio: ['service mesh', 'istio'],
  trust: ['trust center'],
  ssp: ['oscal', 'ssp'],
  mcp: ['mcp-server', 'mcp'],
  skill: ['agent-skill'],
  skills: ['agent-skill'],
  tui: ['tui', 'terminal ui'],
  github: ['github'],
  microsoft: ['azure'],
  entra: ['azure'],
  '80053': ['nist 800-53'],
  '800-53': ['nist 800-53'],
  '800-171': ['nist 800-171'],
  '20x': ['fedramp 20x'],
  ksi: ['fedramp 20x', 'ksi'],
};

/** Lowercase, keep letters/digits, turn everything else into single spaces. `800-53` -> `800 53`. */
export function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function tokenize(query: string): string[] {
  const raw = (query.toLowerCase().match(/[a-z0-9]+(?:[-.][a-z0-9]+)*/g) ?? []).filter((term) => term.length > 1);
  const terms = raw.filter((term) => !STOPWORDS.has(term));
  // If the query was nothing but stopwords ("what can I use"), fall back to the raw words.
  return [...new Set(terms.length > 0 ? terms : raw)];
}

interface IndexedField {
  weight: number;
  /** ` words separated by spaces ` with a leading and trailing space, for whole-word tests. */
  spaced: string;
  /** Same text with spaces removed, so `soc2` finds `SOC 2`. */
  squashed: string;
}

interface IndexedDoc<T extends SearchDoc> {
  item: T;
  fields: IndexedField[];
}

function field(weight: number, text: string | null | undefined): IndexedField | null {
  if (!text) return null;
  const spaced = normalize(text);
  return spaced ? { weight, spaced: ` ${spaced} `, squashed: spaced.replace(/ /g, '') } : null;
}

/**
 * A tag means more on a package with two of them than on one with thirty: an Okta-only auditor is a
 * better answer to "okta" than a general assistant that lists Okta among its integrations.
 */
const specificity = (count: number) => Math.min(1.1, Math.max(0.6, 1.15 - 0.05 * count));

const indexCache = new WeakMap<readonly SearchDoc[], IndexedDoc<SearchDoc>[]>();

function indexDocs<T extends SearchDoc>(docs: readonly T[]): IndexedDoc<T>[] {
  const cached = indexCache.get(docs);
  if (cached) return cached as IndexedDoc<T>[];
  const indexed = docs.map((item) => ({
    item,
    fields: [
      field(12, item.slug),
      field(10, item.title),
      field(9 * specificity(item.targets.length), item.targets.join(' | ')),
      field(8 * specificity(item.frameworks.length), item.frameworks.join(' | ')),
      field(6, item.tagline),
      field(5, item.useWhen),
      field(4, item.skills.map((skill) => skill.name).join(' | ')),
      field(4, [item.category, ...item.stack, ...item.interfaces].join(' | ')),
      field(3, item.summary),
      field(1, item.readme),
    ].filter((value): value is IndexedField => value !== null),
  }));
  indexCache.set(docs, indexed);
  return indexed;
}

/**
 * Score for one needle: the best field it appears in, plus a little for every other field that also
 * has it, so a package that says "okta" in its name, target, and tagline beats one that says it once.
 * Whole-word hits count fully; substring hits count for less.
 */
function matchWeight(fields: IndexedField[], needle: string): number {
  const spaced = normalize(needle);
  if (!spaced) return 0;
  const squashed = spaced.replace(/ /g, '');
  let best = 0;
  let total = 0;
  for (const candidate of fields) {
    let weight = 0;
    if (candidate.spaced.includes(` ${spaced} `)) weight = candidate.weight;
    else if (candidate.spaced.includes(spaced) || (squashed.length > 3 && candidate.squashed.includes(squashed))) {
      weight = candidate.weight * 0.6;
    }
    total += weight;
    if (weight > best) best = weight;
  }
  return best + (total - best) * 0.12;
}

/** Results scoring below this fraction of the top result are dropped. */
const RELATIVE_FLOOR = 0.3;

const equalsLoose = (a: string, b: string) => normalize(a) === normalize(b);

export function matchesFilters(doc: SearchDoc, filters: SearchFilters): boolean {
  if (filters.category && !equalsLoose(doc.category, filters.category)) return false;
  if (filters.framework && !doc.frameworks.some((value) => equalsLoose(value, filters.framework!))) return false;
  if (filters.target && !doc.targets.some((value) => equalsLoose(value, filters.target!))) return false;
  if (filters.interface && !doc.interfaces.some((value) => equalsLoose(value, filters.interface!))) return false;
  return true;
}

/**
 * Rank catalog entries for a free-text query.
 *
 * Every query term must match somewhere (directly or through an alias) for an entry to rank in the
 * top tier; entries matching only some terms follow, so a query never comes back empty just because
 * one word was unusual. With an empty query the filtered catalog is returned in its given order.
 */
export function searchCatalog<T extends SearchDoc>(
  docs: readonly T[],
  query: string,
  options: SearchOptions = {},
): SearchHit<T>[] {
  const limit = Math.max(1, Math.min(options.limit ?? 10, 50));
  const candidates = indexDocs(docs).filter((entry) => matchesFilters(entry.item, options));
  const terms = tokenize(query);
  if (terms.length === 0) return candidates.slice(0, limit).map((entry) => ({ item: entry.item, score: 0, matched: [] }));

  const hits: (SearchHit<T> & { coverage: number })[] = [];
  for (const entry of candidates) {
    let score = 0;
    const matched: string[] = [];
    for (const term of terms) {
      const direct = matchWeight(entry.fields, term);
      const viaAlias = Math.max(0, ...(ALIASES[term] ?? []).map((alias) => matchWeight(entry.fields, alias) * 0.9));
      const weight = Math.max(direct, viaAlias);
      if (weight > 0) {
        score += weight;
        matched.push(term);
      }
    }
    if (matched.length === 0) continue;
    // A package kept only for reference should not outrank its replacement.
    if (entry.item.supersededBy) score *= 0.7;
    // An add-on should not outrank the package it is for when both match equally well.
    if (entry.item.companionOf) score *= 0.95;
    hits.push({ item: entry.item, score: Math.round(score * 10) / 10, matched, coverage: matched.length / terms.length });
  }

  hits.sort((a, b) => b.coverage - a.coverage || b.score - a.score || a.item.slug.localeCompare(b.item.slug));
  // Once a good match exists, a package that only mentions the words in passing is noise: keep
  // hits that cover every term (or match strongly) and score within reach of the best one.
  const strong = hits.filter((hit) => hit.coverage === 1 || hit.score >= 3);
  const pool = strong.length > 0 ? strong : hits;
  if (pool.length === 0) return [];
  const floor = pool[0].score * RELATIVE_FLOOR;
  return pool
    .filter((hit) => hit.score >= floor)
    .slice(0, limit)
    .map(({ coverage: _coverage, ...hit }) => hit);
}
