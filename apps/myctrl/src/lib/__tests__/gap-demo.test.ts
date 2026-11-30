import { describe, expect, it } from 'vitest';
import {
  DEMO_STATUS_ORDER,
  demoStorageKey,
  isGap,
  parseStatuses,
  sampleStatuses,
  scopeItems,
  serializeStatuses,
  summarizeItems,
  withStatus,
  type DemoItem,
  type DemoScope,
} from '../gap-demo';
import { buildGapDemoCatalog } from '../gap-demo-catalog';

function makeItems(count: number): DemoItem[] {
  return Array.from({ length: count }, (_, i) => ({ id: `X-${i + 1}`, title: `Item ${i + 1}`, href: '/x' }));
}

function makeScope(items: DemoItem[]): DemoScope {
  return {
    id: 'nist-csf-v2',
    label: 'Test',
    noun: 'items',
    frameworkId: 'test',
    frameworkHref: '/frameworks/test',
    sourceNote: '',
    families: [{ id: 'X', name: 'Test family', items }],
  };
}

describe('gap demo scoring', () => {
  it('reports zero readiness and nothing assessed for an untouched scope', () => {
    const summary = summarizeItems(makeItems(4), {});
    expect(summary).toMatchObject({ total: 4, assessed: 0, readiness: 0 });
    expect(summary.counts['not-assessed']).toBe(4);
  });

  it('weights implemented, partial, and planned as 1, 0.5, and 0.25', () => {
    const summary = summarizeItems(makeItems(4), {
      'X-1': 'implemented',
      'X-2': 'partially-implemented',
      'X-3': 'planned',
      'X-4': 'not-implemented',
    });
    // (1 + 0.5 + 0.25 + 0) / 4
    expect(summary.readiness).toBe(43.8);
    expect(summary.assessed).toBe(4);
  });

  it('leaves not-applicable items out of the denominator', () => {
    const summary = summarizeItems(makeItems(4), {
      'X-1': 'implemented',
      'X-2': 'implemented',
      'X-3': 'not-applicable',
      'X-4': 'not-applicable',
    });
    expect(summary.readiness).toBe(100);
    expect(summary.counts['not-applicable']).toBe(2);
  });

  it('counts unassessed items against readiness', () => {
    expect(summarizeItems(makeItems(4), { 'X-1': 'implemented' }).readiness).toBe(25);
  });

  it('treats a scope where everything is not applicable as fully ready', () => {
    expect(summarizeItems(makeItems(1), { 'X-1': 'not-applicable' }).readiness).toBe(100);
  });

  it('ignores statuses for items outside the list being summarized', () => {
    const summary = summarizeItems(makeItems(1), { 'X-1': 'implemented', 'OTHER-9': 'implemented' });
    expect(summary).toMatchObject({ total: 1, assessed: 1, readiness: 100 });
  });

  it('calls anything applicable and not implemented a gap', () => {
    expect(isGap(undefined)).toBe(true);
    expect(isGap('not-assessed')).toBe(true);
    expect(isGap('partially-implemented')).toBe(true);
    expect(isGap('planned')).toBe(true);
    expect(isGap('not-implemented')).toBe(true);
    expect(isGap('implemented')).toBe(false);
    expect(isGap('not-applicable')).toBe(false);
  });
});

describe('gap demo selections', () => {
  it('sets a status without mutating the previous selections', () => {
    const before = { 'X-1': 'planned' } as const;
    const after = withStatus(before, 'X-2', 'implemented');
    expect(after).toEqual({ 'X-1': 'planned', 'X-2': 'implemented' });
    expect(before).toEqual({ 'X-1': 'planned' });
  });

  it('removes the entry when an item goes back to not assessed', () => {
    expect(withStatus({ 'X-1': 'planned' }, 'X-1', 'not-assessed')).toEqual({});
  });

  it('round-trips selections through session storage text', () => {
    const scope = makeScope(makeItems(3));
    const statuses = { 'X-1': 'implemented', 'X-3': 'not-applicable' } as const;
    expect(parseStatuses(serializeStatuses(statuses), scope)).toEqual(statuses);
  });

  it('drops unknown ids, unknown statuses, and malformed storage', () => {
    const scope = makeScope(makeItems(2));
    const raw = JSON.stringify({
      'X-1': 'implemented',
      'X-2': 'totally-done',
      'RETIRED-1': 'implemented',
      'X-2 ': 'planned',
    });
    expect(parseStatuses(raw, scope)).toEqual({ 'X-1': 'implemented' });
    expect(parseStatuses('{not json', scope)).toEqual({});
    expect(parseStatuses('["implemented"]', scope)).toEqual({});
    expect(parseStatuses('null', scope)).toEqual({});
    expect(parseStatuses(null, scope)).toEqual({});
  });

  it('does not store explicit not-assessed entries', () => {
    const scope = makeScope(makeItems(1));
    expect(parseStatuses(JSON.stringify({ 'X-1': 'not-assessed' }), scope)).toEqual({});
  });

  it('keeps each scope under its own storage key', () => {
    expect(demoStorageKey('fedramp-20x-low')).not.toBe(demoStorageKey('fedramp-20x-moderate'));
    expect(demoStorageKey('nist-csf-v2')).toContain('nist-csf-v2');
  });

  it('produces the same sample answers every time, using only known statuses', () => {
    const scope = makeScope(makeItems(60));
    const first = sampleStatuses(scope);
    expect(sampleStatuses(scope)).toEqual(first);
    for (const status of Object.values(first)) expect(DEMO_STATUS_ORDER).toContain(status);
    // A believable in-progress program: mostly assessed, with real gaps left.
    const summary = summarizeItems(scopeItems(scope), first);
    expect(summary.assessed).toBeGreaterThan(40);
    expect(summary.readiness).toBeGreaterThan(30);
    expect(summary.readiness).toBeLessThan(90);
  });
});

describe('gap demo catalog', () => {
  const catalog = buildGapDemoCatalog();
  const byId = Object.fromEntries(catalog.map((scope) => [scope.id, scope]));

  it('offers only FedRAMP 20x and NIST CSF 2.0', () => {
    expect(catalog.map((scope) => scope.id)).toEqual(['fedramp-20x-low', 'fedramp-20x-moderate', 'nist-csf-v2']);
    expect(new Set(catalog.map((scope) => scope.frameworkId))).toEqual(new Set(['fedramp-20x-ksi', 'nist-csf-v2']));
  });

  it('scopes FedRAMP 20x Low as a subset of Moderate', () => {
    const low = scopeItems(byId['fedramp-20x-low']).map((item) => item.id);
    const moderate = scopeItems(byId['fedramp-20x-moderate']).map((item) => item.id);
    expect(low.length).toBeGreaterThan(0);
    expect(low.length).toBeLessThan(moderate.length);
    for (const id of low) expect(moderate).toContain(id);
  });

  it('gives every KSI a statement and a link to its control page', () => {
    for (const item of scopeItems(byId['fedramp-20x-moderate'])) {
      expect(item.id).toMatch(/^KSI-[A-Z]{3}-[A-Z]{3}$/);
      expect(item.description?.length).toBeGreaterThan(20);
      expect(item.href).toMatch(/^\/frameworks\/fedramp-20x-ksi\/ksi-/);
    }
  });

  it('lists the 106 CSF 2.0 subcategories under the six functions in framework order', () => {
    const csf = byId['nist-csf-v2'];
    expect(csf.families.map((family) => family.id)).toEqual(['GV', 'ID', 'PR', 'DE', 'RS', 'RC']);
    const items = scopeItems(csf);
    expect(items).toHaveLength(106);
    for (const item of items) {
      expect(item.group).toMatch(/^[A-Z]{2}\.[A-Z]{2} \S/);
      expect(item.href).toMatch(/^\/frameworks\/nist-csf-v2\//);
    }
  });

  it('has unique item ids within each scope', () => {
    for (const scope of catalog) {
      const ids = scopeItems(scope).map((item) => item.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('carries no fields beyond what the demo renders', () => {
    const allowed = new Set(['id', 'title', 'description', 'group', 'href']);
    for (const scope of catalog) {
      for (const item of scopeItems(scope)) {
        for (const key of Object.keys(item)) expect(allowed.has(key)).toBe(true);
      }
    }
  });
});
