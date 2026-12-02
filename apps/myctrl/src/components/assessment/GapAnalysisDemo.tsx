import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { FedRamp20xClassBanner } from '@/components/controls/FedRamp20xClassClarification';
import { STATUS_COLORS, STATUS_LABELS, type ImplementationStatus } from '@/lib/storage-types';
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
  type DemoFamily,
  type DemoItem,
  type DemoScope,
  type DemoScopeId,
  type DemoStatuses,
} from '@/lib/gap-demo';

interface GapAnalysisDemoProps {
  scopes: DemoScope[];
}

const ACTIVE_SCOPE_KEY = 'myctrl-gap-demo:v1:scope';

/** Session storage can be blocked; the demo works without it, just not across reloads. */
function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string | null): void {
  try {
    if (value === null) window.sessionStorage.removeItem(key);
    else window.sessionStorage.setItem(key, value);
  } catch {
    // Selections simply stay in memory for this page view.
  }
}

export function GapAnalysisDemo({ scopes }: GapAnalysisDemoProps) {
  const [scopeId, setScopeId] = useState<DemoScopeId>(scopes[0].id);
  const [statusesByScope, setStatusesByScope] = useState<Record<string, DemoStatuses>>({});
  const [gapsOnly, setGapsOnly] = useState(false);

  // Restore after hydration so the server-rendered markup matches the first client render.
  useEffect(() => {
    const restored: Record<string, DemoStatuses> = {};
    for (const scope of scopes) {
      restored[scope.id] = parseStatuses(readSession(demoStorageKey(scope.id)), scope);
    }
    setStatusesByScope(restored);
    const lastScope = readSession(ACTIVE_SCOPE_KEY);
    if (scopes.some((scope) => scope.id === lastScope)) setScopeId(lastScope as DemoScopeId);
  }, [scopes]);

  const scope = scopes.find((candidate) => candidate.id === scopeId) ?? scopes[0];
  const statuses = statusesByScope[scope.id] ?? {};
  const items = useMemo(() => scopeItems(scope), [scope]);
  const summary = useMemo(() => summarizeItems(items, statuses), [items, statuses]);

  function selectScope(id: DemoScopeId) {
    setScopeId(id);
    writeSession(ACTIVE_SCOPE_KEY, id);
  }

  function replaceStatuses(next: DemoStatuses) {
    setStatusesByScope((previous) => ({ ...previous, [scope.id]: next }));
    const hasAny = Object.keys(next).length > 0;
    writeSession(demoStorageKey(scope.id), hasAny ? serializeStatuses(next) : null);
  }

  return (
    <div className="grid gap-4">
      <div role="tablist" aria-label="Standard to assess against" className="grid gap-2 sm:flex sm:flex-wrap">
        {scopes.map((candidate) => {
          const selected = candidate.id === scope.id;
          return (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectScope(candidate.id)}
              className={`flex min-h-11 items-center justify-between gap-3 rounded-md border px-3 py-2 text-left text-sm font-medium transition-colors ${
                selected
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border/70 bg-card/50 text-muted-foreground hover:text-foreground hover:border-foreground/35'
              }`}
            >
              {candidate.label}
              <span className="text-xs font-normal tabular-nums text-muted-foreground">
                {scopeItems(candidate).length}
              </span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-label={scope.label} className="grid gap-4 sm:gap-6">
        {scope.frameworkId === 'fedramp-20x-ksi' && (
          <FedRamp20xClassBanner
            highlightLevel={scope.id === 'fedramp-20x-low' ? 'low' : 'moderate'}
          />
        )}

        <section
          aria-label={`${scope.label} readiness`}
          className="grid gap-4 rounded-xl border border-border bg-card/50 p-4 sm:p-6"
        >
          <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-xs uppercase tracking-wide text-muted-foreground">Readiness</p>
              <p className="text-4xl font-bold tracking-tight tabular-nums" data-testid="readiness">
                {summary.readiness}%
              </p>
              <p className="text-sm text-muted-foreground">
                {summary.assessed} of {summary.total} {scope.noun} assessed
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button
                variant="outline"
                size="sm"
                className="pointer-coarse:min-h-11"
                onClick={() => replaceStatuses(sampleStatuses(scope))}
              >
                Fill with sample answers
              </Button>
              <Button
                variant="ghost"
                size="sm"
                className="pointer-coarse:min-h-11"
                onClick={() => replaceStatuses({})}
                disabled={summary.assessed === 0}
              >
                Reset
              </Button>
            </div>
          </div>

          <StatusBar counts={summary.counts} total={summary.total} />

          <ul className="grid grid-cols-2 gap-x-3 gap-y-2 text-xs text-muted-foreground sm:flex sm:flex-wrap sm:gap-x-5">
            {DEMO_STATUS_ORDER.map((status) => (
              <li key={status} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className="size-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: STATUS_COLORS[status] }}
                />
                <span className="tabular-nums text-foreground">{summary.counts[status]}</span>
                {STATUS_LABELS[status]}
              </li>
            ))}
          </ul>

          <p className="text-xs text-muted-foreground">
            {scope.sourceNote} Implemented counts in full, partial as half, planned as a quarter;
            not-applicable items are left out.
          </p>
        </section>

        <div className="grid gap-3">
          <label className="inline-flex min-h-8 w-fit cursor-pointer items-center gap-2 text-sm text-muted-foreground pointer-coarse:min-h-11">
            <input
              type="checkbox"
              checked={gapsOnly}
              onChange={(event) => setGapsOnly(event.target.checked)}
              className="size-4 accent-[var(--color-primary)]"
            />
            Show gaps only
          </label>

          <div className="grid gap-6 sm:gap-8">
            {scope.families.map((family) => (
              <FamilySection
                key={family.id}
                family={family}
                statuses={statuses}
                gapsOnly={gapsOnly}
                onChange={(itemId, status) => replaceStatuses(withStatus(statuses, itemId, status))}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

function StatusBar({
  counts,
  total,
}: {
  counts: Record<ImplementationStatus, number>;
  total: number;
}) {
  return (
    <div
      className="flex h-2.5 w-full overflow-hidden rounded-full bg-muted"
      role="img"
      aria-label={DEMO_STATUS_ORDER.map((status) => `${counts[status]} ${STATUS_LABELS[status]}`).join(', ')}
    >
      {DEMO_STATUS_ORDER.filter((status) => status !== 'not-assessed' && counts[status] > 0).map((status) => (
        <span
          key={status}
          style={{ width: `${(counts[status] / total) * 100}%`, backgroundColor: STATUS_COLORS[status] }}
        />
      ))}
    </div>
  );
}

function FamilySection({
  family,
  statuses,
  gapsOnly,
  onChange,
}: {
  family: DemoFamily;
  statuses: DemoStatuses;
  gapsOnly: boolean;
  onChange: (itemId: string, status: ImplementationStatus) => void;
}) {
  const summary = summarizeItems(family.items, statuses);
  const visible = gapsOnly ? family.items.filter((item) => isGap(statuses[item.id])) : family.items;

  return (
    <section aria-label={`${family.id} ${family.name}`} className="grid gap-3">
      <h2 className="flex flex-col gap-1 sm:flex-row sm:flex-wrap sm:items-baseline sm:justify-between sm:gap-x-4">
        <span className="flex items-baseline gap-2 text-base font-semibold">
          <span className="font-mono text-primary">{family.id}</span>
          {family.name}
        </span>
        <span className="text-xs font-normal text-muted-foreground tabular-nums">
          {summary.readiness}% ready · {summary.assessed}/{summary.total} assessed
        </span>
      </h2>

      {visible.length === 0 ? (
        <p className="text-sm text-muted-foreground">No gaps in this group.</p>
      ) : (
        <ul className="divide-y divide-border/60 rounded-lg border border-border/70 bg-card/30">
          {visible.map((item, index) => (
            <ItemRow
              key={item.id}
              item={item}
              showGroup={Boolean(item.group) && item.group !== visible[index - 1]?.group}
              status={statuses[item.id] ?? 'not-assessed'}
              onChange={onChange}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function ItemRow({
  item,
  showGroup,
  status,
  onChange,
}: {
  item: DemoItem;
  showGroup: boolean;
  status: ImplementationStatus;
  onChange: (itemId: string, status: ImplementationStatus) => void;
}) {
  return (
    <li className="px-4 py-4 sm:px-6">
      {showGroup && (
        <p className="mb-2 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {item.group}
        </p>
      )}
      <div className="grid gap-2 md:grid-cols-[6rem_minmax(0,1fr)_auto] md:items-center md:gap-4">
        <a
          href={item.href}
          className="w-fit max-w-full font-mono text-xs text-primary hover:underline"
        >
          {item.id}
        </a>
        <div className="min-w-0">
          <p className="text-sm leading-relaxed text-foreground">{item.title}</p>
          {item.description && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
          )}
        </div>
        <div className="relative mt-1 md:mt-0">
          <span
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-3 size-2 -translate-y-1/2 rounded-full"
            style={{ backgroundColor: STATUS_COLORS[status] }}
          />
          <select
            aria-label={`Status for ${item.id}`}
            value={status}
            onChange={(event) => onChange(item.id, event.target.value as ImplementationStatus)}
            className="min-h-9 w-full rounded-md border border-border bg-background py-1.5 pr-2 pl-7 text-sm pointer-coarse:min-h-11 pointer-coarse:text-base"
          >
            {DEMO_STATUS_ORDER.map((option) => (
              <option key={option} value={option}>
                {STATUS_LABELS[option]}
              </option>
            ))}
          </select>
        </div>
      </div>
    </li>
  );
}
