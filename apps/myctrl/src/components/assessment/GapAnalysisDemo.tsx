import { useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import { STATUS_COLORS, STATUS_LABELS, type ImplementationStatus } from '@/lib/db';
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
    <div className="space-y-6">
      <div role="tablist" aria-label="Standard to assess against" className="flex flex-wrap gap-2">
        {scopes.map((candidate) => {
          const selected = candidate.id === scope.id;
          return (
            <button
              key={candidate.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => selectScope(candidate.id)}
              className={`rounded-md border px-3 py-2 text-sm font-medium transition-colors ${
                selected
                  ? 'border-primary bg-primary/10 text-foreground'
                  : 'border-border/70 bg-card/50 text-muted-foreground hover:text-foreground hover:border-foreground/35'
              }`}
            >
              {candidate.label}{' '}
              <span className="ml-1 text-xs font-normal text-muted-foreground">
                {scopeItems(candidate).length}
              </span>
            </button>
          );
        })}
      </div>

      <div role="tabpanel" aria-label={scope.label} className="space-y-6">
      <section
        aria-label={`${scope.label} readiness`}
        className="rounded-xl border border-border bg-card/50 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-end justify-between gap-4">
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
            <Button variant="outline" size="sm" onClick={() => replaceStatuses(sampleStatuses(scope))}>
              Fill with sample answers
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => replaceStatuses({})}
              disabled={summary.assessed === 0}
            >
              Reset
            </Button>
          </div>
        </div>

        <StatusBar counts={summary.counts} total={summary.total} />

        <ul className="flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
          {DEMO_STATUS_ORDER.map((status) => (
            <li key={status} className="inline-flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="h-2.5 w-2.5 rounded-full"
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

      <label className="inline-flex items-center gap-2 text-sm text-muted-foreground cursor-pointer">
        <input
          type="checkbox"
          checked={gapsOnly}
          onChange={(event) => setGapsOnly(event.target.checked)}
          className="accent-[var(--color-primary)]"
        />
        Show gaps only
      </label>

      <div className="space-y-6">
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
    <section aria-label={`${family.id} ${family.name}`} className="space-y-2">
      <h2 className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-base font-semibold">
        <span className="font-mono text-primary">{family.id}</span>
        <span>{family.name}</span>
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
    <li>
      {showGroup && (
        <p className="px-4 pt-3 text-xs font-medium uppercase tracking-wide text-muted-foreground">
          {item.group}
        </p>
      )}
      <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-start sm:gap-4">
        <a
          href={item.href}
          className="shrink-0 font-mono text-xs text-primary hover:underline sm:w-32 sm:pt-0.5"
        >
          {item.id}
        </a>
        <div className="min-w-0 flex-1">
          <p className="text-sm text-foreground">{item.title}</p>
          {item.description && (
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{item.description}</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            aria-hidden="true"
            className="h-2.5 w-2.5 rounded-full"
            style={{ backgroundColor: STATUS_COLORS[status] }}
          />
          <select
            aria-label={`Status for ${item.id}`}
            value={status}
            onChange={(event) => onChange(item.id, event.target.value as ImplementationStatus)}
            className="rounded border border-border bg-background px-2 py-1 text-xs"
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
