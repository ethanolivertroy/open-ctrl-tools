import { useEffect, useState } from 'react';
import { CoverageMatrix } from './CoverageMatrix';
import { CrosswalkTable } from './CrosswalkTable';
import { CSFPCICrosswalkTable } from './CSFPCICrosswalkTable';
import { getBridgeTargetsForControl, loadFrameworkNav } from '@/lib/client-framework-data';
import { slugifyControlId } from '@/lib/slugify';
import { MAPPING_BROWSER_URL } from '@/lib/compliance-explorer/mapping-links';
import { mappingSource } from '@/lib/compliance-explorer/mapping-sources';
import {
  findMappingControl,
  frameworkName,
  loadMappingCatalog,
  type MappingCatalog,
} from '@/lib/compliance-explorer/mapping-query';
import { MappingSourceCredit } from './MappingSourceCredit';

interface MappingRow {
  fromId: string;
  toId: string;
  fromTitle: string;
  toTitle: string;
  fromHref: string;
  toHref: string;
}

function rowsForPair(catalog: MappingCatalog, from: string, to: string): Record<string, string[]> {
  const pair = catalog.index.pairs.find(
    ([a, b]) => (a === from && b === to) || (a === to && b === from),
  );
  if (pair) return pair[0] === from ? pair[2] : pair[3];
  const sourceBridge = catalog.index.bridge.find(([id]) => id === from);
  if (!sourceBridge) return {};
  const result: Record<string, string[]> = {};
  for (const id of Object.keys(sourceBridge[1])) {
    const targets = getBridgeTargetsForControl(catalog.index, from, id, to);
    if (targets.length) result[id] = targets;
  }
  return result;
}

async function loadRows(from: string, to: string) {
  const [catalog, left, right] = await Promise.all([
    loadMappingCatalog(),
    loadFrameworkNav(from),
    loadFrameworkNav(to),
  ]);
  const titles = (nav: typeof left) =>
    new Map(nav?.controls.map((c) => [slugifyControlId(c.control_id), c.title]));
  const aTitles = titles(left),
    bTitles = titles(right);
  const rows: MappingRow[] = [];
  for (const [fromId, ids] of Object.entries(rowsForPair(catalog, from, to))) {
    for (const toId of ids) {
      rows.push({
        fromId,
        toId,
        fromTitle: aTitles.get(slugifyControlId(fromId)) || fromId,
        toTitle: bTitles.get(slugifyControlId(toId)) || toId,
        fromHref: findMappingControl(catalog, { frameworkId: from, controlId: fromId })!.href,
        toHref: findMappingControl(catalog, { frameworkId: to, controlId: toId })!.href,
      });
    }
  }
  const direct = catalog.index.pairs.some(
    ([a, b]) => (a === from && b === to) || (a === to && b === from),
  );
  return { rows, derived: !direct || [from, to].includes('kubernetes-stig-v2r4') };
}

function FrameworkPairTable({ from, to }: { from: string; to: string }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadRows>>>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [query, setQuery] = useState('');
  const [limit, setLimit] = useState(100);
  useEffect(() => {
    let active = true;
    setError(false);
    loadRows(from, to)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setError(true);
      });
    return () => {
      active = false;
    };
  }, [from, to, attempt]);

  if (error)
    return (
      <p role="alert">
        Couldn’t load this mapping table.{' '}
        <button
          type="button"
          className="text-primary underline"
          onClick={() => setAttempt((n) => n + 1)}
        >
          Retry
        </button>
      </p>
    );
  if (!data)
    return (
      <p role="status" className="text-sm text-muted-foreground">
        Loading mappings…
      </p>
    );
  if (!data.rows.length)
    return (
      <p className="text-sm text-muted-foreground">No recorded mappings for this framework pair.</p>
    );
  const filtered = data.rows.filter((row) =>
    [row.fromId, row.toId, row.fromTitle, row.toTitle].some((text) =>
      text.toLowerCase().includes(query.trim().toLowerCase()),
    ),
  );
  return (
    <div className="space-y-4">
      <MappingSourceCredit source={mappingSource(from, to, data.derived)} derived={data.derived} />
      {from === 'nist-csf-v2' && to === 'nist-800-53-r5' ? (
        <CrosswalkTable
          entries={data.rows.map((r) => ({
            csf_id: r.fromId,
            csf_title: r.fromTitle,
            nist_id: r.toId,
            nist_title: r.toTitle,
          }))}
        />
      ) : from === 'nist-csf-v2' && to === 'pci-dss-v4' ? (
        <CSFPCICrosswalkTable
          entries={data.rows.map((r) => ({
            csf_id: r.fromId,
            csf_title: r.fromTitle,
            pci_id: r.toId,
            pci_title: r.toTitle,
          }))}
        />
      ) : (
        <>
          <input
            aria-label="Filter mappings"
            placeholder="Filter by control ID or title"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setLimit(100);
            }}
            className="w-full max-w-sm rounded-md border border-input bg-background px-3 py-2 text-sm"
          />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b">
                  <th className="p-2">{frameworkName(from)}</th>
                  <th className="p-2">{frameworkName(to)}</th>
                </tr>
              </thead>
              <tbody>
                {filtered.slice(0, limit).map((row) => (
                  <tr key={row.fromId + '|' + row.toId} className="border-b border-border/50">
                    <td className="p-2">
                      <a className="text-primary hover:underline" href={row.fromHref}>
                        {row.fromId}
                      </a>
                      {row.fromTitle !== row.fromId && (
                        <span className="block text-xs text-muted-foreground">{row.fromTitle}</span>
                      )}
                    </td>
                    <td className="p-2">
                      <a className="text-primary hover:underline" href={row.toHref}>
                        {row.toId}
                      </a>
                      {row.toTitle !== row.toId && (
                        <span className="block text-xs text-muted-foreground">{row.toTitle}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-muted-foreground">{filtered.length} matching mappings</p>
          {filtered.length > limit && (
            <button
              type="button"
              className="text-sm text-primary hover:underline"
              onClick={() => setLimit((n) => n + 100)}
            >
              Show more mappings
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function MappingPair({ from, to }: { from: string; to: string }) {
  // The two published CSF tables have framework-specific filters and exports.
  const reverse = to === 'nist-csf-v2' && ['nist-800-53-r5', 'pci-dss-v4'].includes(from);
  const [first, second] = reverse ? [to, from] : [from, to];
  return (
    <section aria-label="Framework mappings" className="min-w-0 space-y-4">
      <a href={MAPPING_BROWSER_URL} className="text-xs text-primary hover:underline">
        All framework mappings
      </a>
      <h2 className="text-xl font-semibold tracking-tight">
        {frameworkName(first)} ↔ {frameworkName(second)}
      </h2>
      <FrameworkPairTable key={first + '/' + second} from={first} to={second} />
    </section>
  );
}

export function MappingBrowser({ route }: { route: string }) {
  const [, from, to] = route.split('/');
  if (from && to) return <MappingPair from={from} to={to} />;
  return (
    <section aria-label="Framework coverage" className="min-w-0 space-y-4">
      <h2 className="text-xl font-semibold tracking-tight">Framework coverage</h2>
      <CoverageMatrix />
    </section>
  );
}
