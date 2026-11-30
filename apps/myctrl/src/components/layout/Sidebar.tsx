import * as React from 'react';
import { PanelLeftClose, Search, X } from 'lucide-react';
import {
  getAllFrameworkIds,
  getBasePath,
  getFrameworkConfig,
} from '@/data/framework-configs';
import { loadFrameworkNav } from '@/lib/client-framework-data';
import { slugifyControlId as slugify } from '@/lib/slugify';

export interface SidebarInitialData {
  frameworkId: string;
  name: string;
  version: string;
  basePath: string;
  loaded: boolean;
  families: Record<string, string>;
  controls: Array<{ control_id: string; title: string; family: string }>;
}

interface SidebarProps {
  frameworkId?: string;
  initialData?: SidebarInitialData;
  showCollapseToggle?: boolean;
}

function sortFamilyCodes(codes: string[]): string[] {
  return [...codes].sort((a, b) => {
    const aNum = parseInt(a, 10);
    const bNum = parseInt(b, 10);
    if (!isNaN(aNum) && !isNaN(bNum)) return aNum - bNum;
    return a.localeCompare(b);
  });
}

type NavLoadState =
  | { status: 'loading' }
  | { status: 'loaded'; dataset: SidebarInitialData }
  | { status: 'external'; dataset: SidebarInitialData }
  | { status: 'error'; message: string };

export default function Sidebar({ frameworkId, initialData, showCollapseToggle = false }: SidebarProps) {
  const frameworkIds = React.useMemo(() => getAllFrameworkIds(), []);

  const activeFramework = React.useMemo<string>(() => {
    if (frameworkId && frameworkIds.includes(frameworkId)) {
      return frameworkId;
    }
    if (typeof window === 'undefined') return 'nist-800-53-r5';
    const match = window.location.pathname.match(/\/(frameworks|risk-lists)\/([^\/]+)/);
    if (match && frameworkIds.includes(match[2])) {
      return match[2];
    }
    return 'nist-800-53-r5';
  }, [frameworkId, frameworkIds]);

  const [navState, setNavState] = React.useState<NavLoadState>(() => {
    if (initialData && initialData.frameworkId === activeFramework) {
      return initialData.loaded
        ? { status: 'loaded', dataset: initialData }
        : { status: 'external', dataset: initialData };
    }
    return { status: 'loading' };
  });
  const [retryNonce, setRetryNonce] = React.useState(0);
  const [expandedFamily, setExpandedFamily] = React.useState<string | null>(null);
  const [filterQuery, setFilterQuery] = React.useState('');
  const [currentPath] = React.useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '',
  );

  const [focusState, setFocusState] = React.useState<{ index: number; version: number }>({
    index: -1,
    version: 0,
  });
  const navRef = React.useRef<HTMLElement | null>(null);
  const linkRefs = React.useRef<(HTMLAnchorElement | null)[]>([]);
  const activeControlRef = React.useRef<HTMLAnchorElement | null>(null);

  React.useEffect(() => {
    if (initialData && initialData.frameworkId === activeFramework) {
      setNavState(
        initialData.loaded
          ? { status: 'loaded', dataset: initialData }
          : { status: 'external', dataset: initialData },
      );
      return;
    }

    let cancelled = false;
    setNavState({ status: 'loading' });
    void (async () => {
      try {
        const nav = await loadFrameworkNav(activeFramework);
        if (cancelled) return;
        if (!nav) {
          const cfg = getFrameworkConfig(activeFramework);
          setNavState({
            status: 'external',
            dataset: {
              frameworkId: activeFramework,
              name: cfg.name,
              version: cfg.version,
              basePath: getBasePath(activeFramework),
              loaded: false,
              families: {},
              controls: [],
            },
          });
          return;
        }
        setNavState(
          nav.loaded
            ? { status: 'loaded', dataset: nav }
            : { status: 'external', dataset: nav },
        );
      } catch (err) {
        if (cancelled) return;
        setNavState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Failed to load framework controls.',
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeFramework, initialData, retryNonce]);

  const dataset =
    navState.status === 'loaded' || navState.status === 'external' ? navState.dataset : null;
  const focusedIndex = focusState.index;

  const toggleFamily = (family: string) => {
    setExpandedFamily((prev) => (prev === family ? null : family));
  };

  React.useEffect(() => {
    const handleNavigateList = (e: CustomEvent<{ direction: 'next' | 'prev' }>) => {
      // Only handle keyboard navigation in the currently visible sidebar instance
      if (!navRef.current || navRef.current.offsetParent === null) return;
      const links = linkRefs.current.filter(Boolean) as HTMLAnchorElement[];
      if (links.length === 0) return;

      setFocusState((prev) => {
        const nextIndex =
          e.detail.direction === 'next'
            ? prev.index < links.length - 1
              ? prev.index + 1
              : 0
            : prev.index > 0
              ? prev.index - 1
              : links.length - 1;
        return { index: nextIndex, version: prev.version + 1 };
      });
    };

    document.addEventListener('navigate-list', handleNavigateList as EventListener);
    return () => {
      document.removeEventListener('navigate-list', handleNavigateList as EventListener);
    };
  }, []);

  React.useEffect(() => {
    if (focusState.version === 0 || focusState.index < 0) return;
    const links = linkRefs.current.filter(Boolean) as HTMLAnchorElement[];
    const target = links[focusState.index];
    if (!target) return;
    target.scrollIntoView({ block: 'nearest' });
    target.focus();
  }, [focusState]);

  const config = getFrameworkConfig(activeFramework);
  const basePath = dataset?.basePath || getBasePath(activeFramework);
  const controlsList = dataset?.controls ?? [];
  const familyNames = dataset?.families ?? {};

  const controlsByFamily = React.useMemo(() => {
    const grouped = new Map<string, Array<{ control_id: string; title: string; family: string }>>();
    for (const c of controlsList) {
      const arr = grouped.get(c.family);
      if (arr) arr.push(c);
      else grouped.set(c.family, [c]);
    }
    return grouped;
  }, [controlsList]);

  const families = React.useMemo(
    () => sortFamilyCodes(Array.from(controlsByFamily.keys())),
    [controlsByFamily],
  );

  const normalizedFilter = filterQuery.trim().toLowerCase();
  const filteredControls = React.useMemo(() => {
    if (!normalizedFilter) return [];
    const matches: Array<{ control_id: string; title: string; family: string }> = [];
    for (const c of controlsList) {
      if (
        c.control_id.toLowerCase().includes(normalizedFilter) ||
        c.title.toLowerCase().includes(normalizedFilter)
      ) {
        matches.push(c);
        if (matches.length >= 60) break;
      }
    }
    return matches;
  }, [controlsList, normalizedFilter]);

  React.useEffect(() => {
    setFocusState({ index: -1, version: 0 });
  }, [activeFramework, expandedFamily, normalizedFilter]);

  const autoExpandedFrameworkRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (
      typeof window === 'undefined' ||
      autoExpandedFrameworkRef.current === activeFramework ||
      families.length === 0
    ) {
      return;
    }
    const match = window.location.pathname.match(/\/(frameworks|risk-lists)\/[^\/]+\/([^\/]+)$/);
    if (!match) return;
    const slug = match[2];

    for (const family of families) {
      const controls = controlsByFamily.get(family) || [];
      if (controls.some((c) => slugify(c.control_id) === slug)) {
        setExpandedFamily(family);
        autoExpandedFrameworkRef.current = activeFramework;
        break;
      }
    }
  }, [activeFramework, controlsByFamily, families]);

  React.useEffect(() => {
    if (activeControlRef.current) {
      const timer = setTimeout(() => {
        activeControlRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [expandedFamily]);

  const isFlatList =
    families.length > 0 && families.every((f) => (controlsByFamily.get(f)?.length ?? 0) === 1);

  linkRefs.current = [];
  activeControlRef.current = null;
  let linkIndex = 0;

  return (
    <nav ref={navRef} className="space-y-3" aria-label="Framework navigation">
      {/* Framework Context Header */}
      <div className="space-y-2 pb-3 border-b border-border/60">
        <div className="flex items-center justify-between gap-2">
          <a
            href="/all"
            className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
          >
            <span aria-hidden="true">←</span>
            <span>All frameworks</span>
          </a>

          {showCollapseToggle && (
            <button
              type="button"
              onClick={() => {
                if (typeof document !== 'undefined') {
                  document.documentElement.setAttribute('data-sidebar-collapsed', 'true');
                }
                try {
                  localStorage.setItem('myctrl-sidebar-collapsed', '1');
                } catch {
                  // Ignore storage errors.
                }
              }}
              title="Collapse sidebar"
              aria-label="Collapse sidebar"
              className="hidden lg:inline-flex items-center justify-center rounded-md p-1 text-muted-foreground hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
            >
              <PanelLeftClose className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        <div>
          <a
            href={`${basePath}/${activeFramework}`}
            className="block text-sm font-semibold text-foreground hover:text-primary transition-colors leading-snug"
          >
            {config.name}
          </a>
          <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono text-muted-foreground tabular-nums">
            <span>v{config.version}</span>
            {controlsList.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  {controlsList.length.toLocaleString()} {config.itemLabel}
                </span>
              </>
            )}
          </div>
          {navState.status === 'loading' && (
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              Loading {config.itemLabel}…
            </p>
          )}
          {navState.status === 'external' && (
            <p className="text-xs text-muted-foreground mt-1.5 leading-relaxed">
              External reference — see official source or local overlay.
            </p>
          )}
          {navState.status === 'error' && (
            <div className="mt-1.5 space-y-1.5 text-xs text-destructive" role="alert">
              <p className="leading-relaxed">{navState.message}</p>
              <button
                type="button"
                onClick={() => setRetryNonce((n) => n + 1)}
                className="inline-flex items-center rounded border border-border/70 px-2 py-1 text-[11px] font-medium text-foreground hover:bg-muted/60 transition-colors cursor-pointer"
              >
                Retry
              </button>
            </div>
          )}
        </div>

        {/* Quick filter within current framework */}
        {controlsList.length > 0 && (
          <div className="relative pt-1">
            <Search
              className="pointer-events-none absolute left-2.5 top-[calc(50%+2px)] -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground/70"
              aria-hidden="true"
            />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && filterQuery) {
                  e.preventDefault();
                  setFilterQuery('');
                }
              }}
              placeholder={`Filter ${config.itemLabel}...`}
              aria-label={`Filter ${config.name} ${config.itemLabel}`}
              className="h-8 w-full rounded-md border border-border/70 bg-muted/30 pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-primary/60 focus:outline-none transition-colors"
            />
            {filterQuery && (
              <button
                type="button"
                onClick={() => setFilterQuery('')}
                aria-label="Clear filter"
                className="absolute right-2 top-[calc(50%+2px)] -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground transition-colors"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Filtered search results */}
      {normalizedFilter ? (
        <div className="space-y-1">
          <div className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground/80">
            Matches ({filteredControls.length}
            {filteredControls.length === 60 ? '+' : ''})
          </div>
          {filteredControls.length === 0 ? (
            <p className="px-2 py-3 text-xs text-muted-foreground">
              No matching {config.itemLabel}.
            </p>
          ) : (
            <div className="space-y-0.5">
              {filteredControls.map((control) => {
                const href = `${basePath}/${activeFramework}/${slugify(control.control_id)}`;
                const isActive = currentPath === href;
                const idx = linkIndex++;

                return (
                  <a
                    key={control.control_id}
                    href={href}
                    ref={(el) => {
                      linkRefs.current[idx] = el;
                      if (isActive) activeControlRef.current = el;
                    }}
                    title={`${control.control_id} — ${control.title}`}
                    className={`flex items-baseline gap-2 px-2 py-1.5 rounded-md text-xs transition-colors group ${
                      isActive
                        ? 'bg-primary/10 text-primary font-medium'
                        : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                    } ${focusedIndex === idx ? 'ring-2 ring-primary/50' : ''}`}
                  >
                    <span className="font-mono text-[11px] text-primary/90 shrink-0">
                      {control.control_id}
                    </span>
                    <span className="truncate">{control.title}</span>
                  </a>
                );
              })}
            </div>
          )}
        </div>
      ) : isFlatList ? (
        <div className="space-y-0.5">
          {controlsList.map((control) => {
            const href = `${basePath}/${activeFramework}/${slugify(control.control_id)}`;
            const isActive = currentPath === href;
            const idx = linkIndex++;

            return (
              <a
                key={control.control_id}
                href={href}
                ref={(el) => {
                  linkRefs.current[idx] = el;
                  if (isActive) activeControlRef.current = el;
                }}
                title={`${control.control_id} — ${control.title}`}
                className={`flex items-baseline gap-2 px-2 py-1.5 rounded-md text-xs transition-colors ${
                  isActive
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground hover:bg-muted/50'
                } ${focusedIndex === idx ? 'ring-2 ring-primary/50' : ''}`}
              >
                <span className="font-mono text-[11px] text-primary/90 shrink-0">
                  {control.control_id}
                </span>
                <span className="truncate">{control.title}</span>
              </a>
            );
          })}
        </div>
      ) : (
        <div className="space-y-0.5">
          <div className="px-2 pb-1">
            <span className="text-[11px] font-semibold text-muted-foreground/80 uppercase tracking-wider">
              {config.familyLabel.endsWith('y')
                ? config.familyLabel.slice(0, -1) + 'ies'
                : config.familyLabel + 's'}
            </span>
          </div>

          {families.map((family) => {
            const controls = controlsByFamily.get(family) || [];
            const isExpanded = expandedFamily === family;
            const familyName = familyNames[family] || family;
            const familyHref = `${basePath}/${activeFramework}/family/${family.toLowerCase()}`;
            const isFamilyPage = currentPath === familyHref;

            return (
              <div key={family} className="space-y-0.5">
                <div className="flex items-center">
                  <a
                    href={familyHref}
                    className={`flex items-baseline gap-2 min-w-0 px-2 py-1.5 text-[13px] rounded-l-md hover:bg-muted/50 transition-colors group flex-1 ${
                      isFamilyPage ? 'bg-primary/10 text-primary font-medium' : ''
                    }`}
                    title={`View all ${familyName} ${config.itemLabel}`}
                  >
                    <span className="font-mono text-[11px] text-primary/90 shrink-0 min-w-[1.75rem]">
                      {family}
                    </span>
                    <span
                      className={`truncate text-left ${
                        isFamilyPage
                          ? 'text-primary'
                          : 'text-foreground/80 group-hover:text-foreground'
                      }`}
                    >
                      {familyName}
                    </span>
                  </a>
                  <button
                    type="button"
                    onClick={() => toggleFamily(family)}
                    className="flex items-center gap-1.5 shrink-0 px-1.5 py-1.5 rounded-r-md hover:bg-muted/50 transition-colors cursor-pointer"
                    aria-label={isExpanded ? `Collapse ${family}` : `Expand ${family}`}
                    aria-expanded={isExpanded}
                  >
                    <span className="text-[11px] font-mono tabular-nums text-muted-foreground/70">
                      {controls.length}
                    </span>
                    <ChevronIcon
                      className={`h-3.5 w-3.5 text-muted-foreground/80 transition-transform ${
                        isExpanded ? 'rotate-90 text-foreground' : ''
                      }`}
                    />
                  </button>
                </div>

                {isExpanded && (
                  <div className="ml-2.5 border-l border-border/60 space-y-0.5 my-1">
                    {controls.map((control) => {
                      const href = `${basePath}/${activeFramework}/${slugify(control.control_id)}`;
                      const isActive = currentPath === href;
                      const idx = linkIndex++;

                      return (
                        <a
                          key={control.control_id}
                          href={href}
                          ref={(el) => {
                            linkRefs.current[idx] = el;
                            if (isActive) activeControlRef.current = el;
                          }}
                          title={`${control.control_id} — ${control.title}`}
                          className={`flex items-baseline gap-2 -ml-px border-l-2 py-1.5 pl-3 pr-2 rounded-r-md text-xs transition-colors group ${
                            isActive
                              ? 'border-primary bg-primary/10 text-primary font-medium'
                              : 'border-transparent text-muted-foreground hover:text-foreground hover:bg-muted/40 hover:border-border'
                          } ${focusedIndex === idx ? 'ring-2 ring-primary/50' : ''}`}
                        >
                          <span
                            className={`font-mono text-[11px] shrink-0 ${
                              isActive ? 'text-primary' : 'text-foreground/80 group-hover:text-foreground'
                            }`}
                          >
                            {control.control_id}
                          </span>
                          <span
                            className={`truncate ${
                              isActive ? 'text-primary/85' : 'text-muted-foreground group-hover:text-foreground/85'
                            }`}
                          >
                            {control.title}
                          </span>
                        </a>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </nav>
  );
}

function ChevronIcon({ className }: { className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d="m9 18 6-6-6-6" />
    </svg>
  );
}
