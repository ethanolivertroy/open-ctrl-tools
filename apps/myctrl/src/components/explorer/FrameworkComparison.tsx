import { useMemo } from 'react';
import { ArrowUpRight, GitBranch } from 'lucide-react';
import { FRAMEWORK_CONFIGS } from '@/data/framework-configs';
import { MAX_COMPARISON_FRAMEWORKS } from '@/lib/compliance-explorer/framework-comparison';
import type { FrameworkEntity } from '@/lib/compliance-explorer/types';
import { downloadFile, escapeCSV } from '@/lib/export';

const PRESETS = [
  { label: '800-53 and FedRAMP', ids: ['nist-800-53-r5', 'fedramp-rev5'] },
  { label: 'CSF, 800-53 and CMMC', ids: ['nist-csf-v2', 'nist-800-53-r5', 'cmmc-v2'] },
  { label: 'CMMC and 800-171', ids: ['cmmc-v2', 'nist-800-171-r2'] },
  { label: 'GDPR, CCPA and HIPAA', ids: ['gdpr', 'ccpa', 'hipaa-security'] },
];

interface FrameworkComparisonProps {
  frameworks: FrameworkEntity[];
  selected: FrameworkEntity[];
  onChange: (ids: string[]) => void;
}

function familyCountLabel(framework: FrameworkEntity): string {
  const count = framework.families.length;
  const label = framework.familyLabel.toLowerCase();
  if (count === 1) return `1 ${label}`;
  const plural = label.endsWith('x') ? label + 'es' : label.replace(/y$/, 'ie') + 's';
  return `${count} ${plural}`;
}

export function FrameworkComparison({ frameworks, selected, onChange }: FrameworkComparisonProps) {
  const available = useMemo(
    () => frameworks.filter(fw => fw.controlCount > 0).sort((a, b) => a.title.localeCompare(b.title)),
    [frameworks],
  );
  const ids = selected.map(fw => fw.frameworkId);
  const familyCounts = selected.map(fw => new Map(fw.families.map(f => [f.code, f.count])));
  const families = [...new Set(selected.flatMap(fw => fw.families.map(f => f.code)))].sort();
  const mappings = selected.flatMap((left, index) => selected.slice(index + 1).flatMap(right => {
    const target = left.crosswalkTargets.find(t => t.id === right.frameworkId)
      ?? right.crosswalkTargets.find(t => t.id === left.frameworkId);
    return target ? [{ href: target.href, label: `${left.code} ↔ ${right.code}` }] : [];
  }));

  function selectFramework(index: number, frameworkId: string) {
    const next = [...ids];
    next.splice(index, 1, frameworkId);
    onChange(next.filter(Boolean));
  }

  function exportComparison(format: 'csv' | 'json') {
    const timestamp = new Date().toISOString();
    const filename = `comparison-${ids.join('-')}-${timestamp.slice(0, 10)}.${format}`;
    if (format === 'json') {
      downloadFile({
        metadata: { exportDate: timestamp, frameworkCount: selected.length },
        frameworks: selected.map((fw, i) => ({
          id: fw.frameworkId, name: fw.title, version: fw.version,
          description: FRAMEWORK_CONFIGS[fw.frameworkId]?.description ?? fw.description,
          controlCount: fw.controlCount, familyCount: fw.families.length,
          families: Object.fromEntries(familyCounts[i]),
        })),
        familyComparison: families.map(family => ({
          family,
          ...Object.fromEntries(ids.map((id, i) => [id, familyCounts[i].get(family) ?? 0])),
        })),
      }, filename, 'application/json');
      return;
    }
    const rows = [
      ['Family', ...selected.map(fw => fw.title)],
      ...families.map(family => [family, ...familyCounts.map(counts => counts.get(family) ?? 0)]),
      [],
      ['Total Controls', ...selected.map(fw => fw.controlCount)],
      ['Total Families', ...selected.map(fw => fw.families.length)],
    ];
    downloadFile(rows.map(row => row.map(escapeCSV).join(',')).join('\n'), filename, 'text/csv;charset=utf-8');
  }

  const presets = (
    <div className="flex flex-wrap gap-2">
      {PRESETS.filter(preset => preset.ids.every(id => available.some(fw => fw.frameworkId === id))).map(preset => (
        <button key={preset.label} type="button" onClick={() => onChange(preset.ids)}
          className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted focus-visible:ring-2">
          {preset.label}
        </button>
      ))}
    </div>
  );
  // Keep one empty picker available until all three places are filled.
  const slots = ids.length < MAX_COMPARISON_FRAMEWORKS ? [...ids, ''] : ids;

  return (
    <section aria-label="Framework comparison" className="min-w-0 space-y-4 rounded-xl border border-border bg-card/50 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Compare frameworks</h2>
        {selected.length > 0 && (
          <div className="flex gap-1.5">
            {(['csv', 'json'] as const).map(format => (
              <button type="button" key={format} onClick={() => exportComparison(format)}
                aria-label={`Export comparison as ${format.toUpperCase()}`}
                className="rounded-md border border-border px-2.5 py-1.5 text-xs hover:bg-muted">
                {format.toUpperCase()}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {slots.map((id, index) => (
          <label key={index} className="min-w-0 space-y-1 text-xs text-muted-foreground">
            <span>Framework {index + 1}{index === 2 && !id ? ' (optional)' : ''}</span>
            <select value={id} onChange={event => selectFramework(index, event.target.value)}
              className="block w-full rounded-md border border-border bg-background p-2 text-sm text-foreground focus-visible:ring-2">
              <option value="">{id ? 'Remove framework' : 'Choose a framework…'}</option>
              {available.map(fw => (
                <option key={fw.id} value={fw.frameworkId} disabled={fw.frameworkId !== id && ids.includes(fw.frameworkId)}>
                  {fw.title}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      <details key={selected.length === 0 ? 'empty' : 'selected'} open={selected.length === 0} className="text-sm">
        <summary className="w-fit cursor-pointer text-muted-foreground">Suggested comparisons</summary>
        <div className="pt-2">{presets}</div>
      </details>
      {selected.length === 0 && (
        <a href="/compare/controls/" className="inline-flex items-center gap-1 text-xs text-primary hover:underline">
          Compare individual controls <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      )}
      {selected.length > 0 && (
        <div className="grid gap-3 sm:grid-cols-[repeat(auto-fit,minmax(0,1fr))]">
          {selected.map(fw => (
            <article key={fw.id} className="min-w-0 space-y-2 rounded-lg border border-border bg-card p-3">
              <h3 className="text-sm font-semibold">
                <a href={fw.url} className="hover:text-primary hover:underline">
                  {fw.title} <ArrowUpRight aria-hidden="true" className="inline h-3.5 w-3.5" />
                </a>
              </h3>
              <p className="text-xs text-muted-foreground">Version {fw.version}</p>
              <p className="text-sm">{fw.description}</p>
              <p className="border-t border-border pt-2 text-sm">
                <strong>{fw.controlCount.toLocaleString()}</strong> {fw.itemLabel}
                <span className="text-muted-foreground"> · {familyCountLabel(fw)}</span>
              </p>
            </article>
          ))}
        </div>
      )}
      {mappings.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
          <span className="inline-flex items-center gap-1.5 font-medium"><GitBranch className="h-4 w-4" aria-hidden="true" />Control mappings</span>
          {mappings.map(pair => <a key={pair.href} href={pair.href} className="text-primary hover:underline">{pair.label}</a>)}
        </div>
      )}
      {selected.length > 1 && families.length > 0 && (
        <details className="border-t border-border pt-3 text-sm">
          <summary className="w-fit cursor-pointer font-medium">Family breakdown</summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-sm">
              <caption className="sr-only">Controls per family in each selected framework</caption>
              <thead><tr className="border-b border-border text-muted-foreground">
                <th scope="col" className="py-2 pr-4 text-left font-medium">Family</th>
                {selected.map(fw => <th scope="col" key={fw.id} className="px-2 py-2 text-right font-medium">{fw.code}</th>)}
              </tr></thead>
              <tbody>
                {families.map(family => (
                  <tr key={family} className="border-b border-border/50">
                    <th scope="row" className="py-1.5 pr-4 text-left font-normal">{family}</th>
                    {familyCounts.map((counts, i) => <td key={ids[i]} className="px-2 py-1.5 text-right tabular-nums">{counts.get(family) ?? '—'}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    </section>
  );
}
