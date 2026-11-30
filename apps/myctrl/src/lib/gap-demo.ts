/**
 * Gap analysis demo: the small, stateless model behind /assess.
 *
 * The public site only illustrates how a gap assessment works. It covers two
 * public-domain standards, takes no free-text input (no system names, owners,
 * notes, or evidence), and keeps selections in sessionStorage for the current
 * tab only. Real assessments belong in selfgap (`apps/selfgap`).
 *
 * This module is pure so the scoring and persistence rules are unit tested;
 * the catalog itself is built at render time in `gap-demo-catalog.ts`.
 */
import type { ImplementationStatus } from './storage-types';

export type DemoScopeId = 'fedramp-20x-low' | 'fedramp-20x-moderate' | 'nist-csf-v2';

export interface DemoItem {
  id: string;
  title: string;
  /** Requirement statement, when it adds to the title. */
  description?: string;
  /** Sub-grouping inside a family (CSF category), when the standard has one. */
  group?: string;
  href: string;
}

export interface DemoFamily {
  id: string;
  name: string;
  items: DemoItem[];
}

export interface DemoScope {
  id: DemoScopeId;
  label: string;
  /** What one item is called, plural ("KSIs", "subcategories"). */
  noun: string;
  frameworkId: string;
  frameworkHref: string;
  sourceNote: string;
  families: DemoFamily[];
}

export type DemoStatuses = Record<string, ImplementationStatus>;

/** Order statuses appear in the picker and the summary, best outcome first. */
export const DEMO_STATUS_ORDER: readonly ImplementationStatus[] = [
  'implemented',
  'partially-implemented',
  'planned',
  'not-implemented',
  'not-applicable',
  'not-assessed',
];

const VALID_STATUSES = new Set<string>(DEMO_STATUS_ORDER);

/** A gap is anything applicable that is not fully implemented yet. */
export function isGap(status: ImplementationStatus | undefined): boolean {
  return status !== 'implemented' && status !== 'not-applicable';
}

/**
 * Credit each status earns toward readiness. Same weights selfgap uses, so a
 * demo score means the same thing as a score in the full app.
 */
const STATUS_WEIGHT: Record<ImplementationStatus, number> = {
  'implemented': 1,
  'partially-implemented': 0.5,
  'planned': 0.25,
  'not-implemented': 0,
  'not-applicable': 0, // excluded from the denominator instead
  'not-assessed': 0,
};

export interface DemoSummary {
  total: number;
  assessed: number;
  /** 0-100, one decimal. Not-applicable items do not count against it. */
  readiness: number;
  counts: Record<ImplementationStatus, number>;
}

function roundToTenth(value: number): number {
  return Math.round(value * 10) / 10;
}

export function summarizeItems(items: readonly DemoItem[], statuses: DemoStatuses): DemoSummary {
  const counts: Record<ImplementationStatus, number> = {
    'not-assessed': 0,
    'implemented': 0,
    'partially-implemented': 0,
    'planned': 0,
    'not-implemented': 0,
    'not-applicable': 0,
  };
  let earned = 0;
  for (const item of items) {
    const status = statuses[item.id] ?? 'not-assessed';
    counts[status] += 1;
    earned += STATUS_WEIGHT[status];
  }
  const applicable = items.length - counts['not-applicable'];
  return {
    total: items.length,
    assessed: items.length - counts['not-assessed'],
    // Nothing applicable means nothing is outstanding.
    readiness: applicable > 0 ? roundToTenth((earned / applicable) * 100) : 100,
    counts,
  };
}

export function scopeItems(scope: DemoScope): DemoItem[] {
  return scope.families.flatMap((family) => family.items);
}

/** Stable 32-bit hash so sample answers are the same on every visit. */
function hashId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i++) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

// Out of 20: a plausible mid-flight program, mostly done with visible gaps.
const SAMPLE_DISTRIBUTION: readonly ImplementationStatus[] = [
  'implemented', 'implemented', 'implemented', 'implemented', 'implemented',
  'implemented', 'implemented', 'implemented', 'implemented',
  'partially-implemented', 'partially-implemented', 'partially-implemented', 'partially-implemented',
  'planned', 'planned',
  'not-implemented', 'not-implemented', 'not-implemented',
  'not-applicable',
  'not-assessed',
];

/** Illustrative answers for a scope, so the demo shows a filled-in assessment. */
export function sampleStatuses(scope: DemoScope): DemoStatuses {
  const statuses: DemoStatuses = {};
  for (const item of scopeItems(scope)) {
    const status = SAMPLE_DISTRIBUTION[hashId(item.id) % SAMPLE_DISTRIBUTION.length];
    if (status !== 'not-assessed') statuses[item.id] = status;
  }
  return statuses;
}

/** Return a copy with one item changed; "not assessed" removes the entry. */
export function withStatus(
  statuses: DemoStatuses,
  itemId: string,
  status: ImplementationStatus,
): DemoStatuses {
  const next = { ...statuses };
  if (status === 'not-assessed') delete next[itemId];
  else next[itemId] = status;
  return next;
}

export function demoStorageKey(scopeId: DemoScopeId): string {
  return `myctrl-gap-demo:v1:${scopeId}`;
}

export function serializeStatuses(statuses: DemoStatuses): string {
  return JSON.stringify(statuses);
}

/**
 * Read stored selections defensively: session storage is user-editable and a
 * dataset refresh can retire ids, so anything unrecognized is dropped.
 */
export function parseStatuses(raw: string | null, scope: DemoScope): DemoStatuses {
  if (!raw) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {};
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
  const known = new Set(scopeItems(scope).map((item) => item.id));
  const statuses: DemoStatuses = {};
  for (const [id, status] of Object.entries(parsed as Record<string, unknown>)) {
    if (!known.has(id)) continue;
    if (typeof status !== 'string' || !VALID_STATUSES.has(status) || status === 'not-assessed') continue;
    statuses[id] = status as ImplementationStatus;
  }
  return statuses;
}
