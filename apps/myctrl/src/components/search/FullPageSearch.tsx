import * as React from 'react';
import type { SearchEntryType, UnifiedSearchEntry } from '@/data/types';
import { CATEGORY_PREFIX_MAP } from '@/lib/search-constants';
import {
  trackSearchQueryExecuted,
  trackSearchSurfaceReady,
} from '@/lib/search/analytics';
import type { FrameworkOption } from '@/lib/search/build-artifacts';
import type {
  SearchWorkerRequest,
  SearchWorkerResponse,
} from '@/lib/search/unified-search.worker';
import { SearchFilters } from './SearchFilters';
import { SearchResultCard } from './SearchResultCard';

const PAGE_SIZE = 50;

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

function getUrlParams(): {
  q: string;
  type: SearchEntryType | null;
  category: string[];
  framework: string;
  page: number;
} {
  if (typeof window === 'undefined') {
    return { q: '', type: null, category: [], framework: '', page: 1 };
  }
  const params = new URLSearchParams(window.location.search);
  const typeParam = params.get('type');
  const validTypes: SearchEntryType[] = ['control', 'framework', 'guide', 'crosswalk', 'page'];
  return {
    q: params.get('q') || '',
    type: typeParam && validTypes.includes(typeParam as SearchEntryType)
      ? (typeParam as SearchEntryType)
      : null,
    category: params.get('category')?.split(',').filter(Boolean) || [],
    framework: params.get('framework') || '',
    page: Math.max(1, parseInt(params.get('page') || '1', 10) || 1),
  };
}

function setUrlParams(params: {
  q: string;
  type: SearchEntryType | null;
  category: string[];
  framework: string;
  page: number;
}) {
  if (typeof window === 'undefined') return;
  const search = new URLSearchParams();
  if (params.q) search.set('q', params.q);
  if (params.type) search.set('type', params.type);
  if (params.category.length > 0) search.set('category', params.category.join(','));
  if (params.framework) search.set('framework', params.framework);
  if (params.page > 1) search.set('page', String(params.page));
  const newUrl = `${window.location.pathname}${search.toString() ? '?' + search.toString() : ''}`;
  window.history.replaceState(null, '', newUrl);
}

interface SearchResultsSnapshot {
  items: UnifiedSearchEntry[];
  totalMatches: number;
  totalFiltered: number;
  typeCounts: Record<string, number>;
  searchTimeMs: number | null;
  frameworkOptions: FrameworkOption[];
}

export function FullPageSearch() {
  const initial = React.useMemo(() => getUrlParams(), []);
  const [query, setQuery] = React.useState(initial.q);
  const [typeFilter, setTypeFilter] = React.useState<SearchEntryType | null>(initial.type);
  const [categoryFilters, setCategoryFilters] = React.useState<string[]>(initial.category);
  const [frameworkFilter, setFrameworkFilter] = React.useState(initial.framework);
  const [displayPage, setDisplayPage] = React.useState(initial.page);
  const debounceRef = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const prevQueryRef = React.useRef(initial.q);
  const [debouncedQuery, setDebouncedQuery] = React.useState(initial.q);
  const [status, setStatus] = React.useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = React.useState('');
  const [snapshot, setSnapshot] = React.useState<SearchResultsSnapshot>({
    items: [],
    totalMatches: 0,
    totalFiltered: 0,
    typeCounts: {},
    searchTimeMs: null,
    frameworkOptions: [],
  });
  const [reloadToken, setReloadToken] = React.useState(0);

  const workerRef = React.useRef<Worker | null>(null);
  const fallbackRef = React.useRef<
    import('@/lib/search/precomputed-search').UnifiedSearchResources | null
  >(null);
  const requestIdRef = React.useRef(0);
  const startedAtRef = React.useRef(now());
  const hasTrackedSurfaceReadyRef = React.useRef(false);
  const hasTrackedFirstQueryRef = React.useRef(false);

  // Debounce query input — only reset displayPage when query actually changes (preserves deep-linked ?page=N)
  React.useEffect(() => {
    if (query === prevQueryRef.current) return;
    debounceRef.current = setTimeout(() => {
      prevQueryRef.current = query;
      setDebouncedQuery(query);
      setDisplayPage(1);
    }, 200);
    return () => clearTimeout(debounceRef.current);
  }, [query]);

  // Sync URL params
  React.useEffect(() => {
    setUrlParams({
      q: debouncedQuery,
      type: typeFilter,
      category: categoryFilters,
      framework: frameworkFilter,
      page: displayPage,
    });
  }, [debouncedQuery, typeFilter, categoryFilters, frameworkFilter, displayPage]);

  // Helper to run fallback query on main thread when Worker is unavailable
  const runFallbackQuery = React.useCallback(
    (
      resources: import('@/lib/search/precomputed-search').UnifiedSearchResources,
      q: string,
      type: SearchEntryType | null,
      categories: string[],
      fw: string,
      limit: number,
    ): SearchResultsSnapshot => {
      const trimmed = q.trim();
      let candidates: UnifiedSearchEntry[];
      let searchTimeMs: number | null = null;
      if (!trimmed) {
        candidates = resources.entries;
      } else {
        const start = now();
        candidates = resources.fuse.search(trimmed).map((m) => m.item);
        searchTimeMs = now() - start;
      }

      let filtered = candidates;
      if (categories.length > 0) {
        const categoryFrameworkIds = new Set<string>();
        for (const cat of categories) {
          const fws = CATEGORY_PREFIX_MAP[cat];
          if (fws) fws.forEach((f) => categoryFrameworkIds.add(f));
        }
        filtered = filtered.filter((entry) => {
          if (entry.type === 'control') return categoryFrameworkIds.has(entry.frameworkId);
          return entry.tags.some((tag) =>
            categories.some((cat) => {
              const label =
                cat === 'fed'
                  ? 'Federal'
                  : cat === 'ent'
                    ? 'Enterprise'
                    : cat === 'priv'
                      ? 'Privacy'
                      : cat === 'intl'
                        ? 'International'
                        : cat === 'owasp'
                          ? 'OWASP'
                          : cat === 'ai'
                            ? 'AI'
                            : cat;
              return tag === label;
            }),
          );
        });
      }
      if (fw) {
        filtered = filtered.filter((e) => e.type !== 'control' || e.frameworkId === fw);
      }
      const typeCounts: Record<string, number> = {};
      for (const entry of filtered) {
        typeCounts[entry.type] = (typeCounts[entry.type] || 0) + 1;
      }
      const totalFiltered = filtered.length;
      if (type) {
        filtered = filtered.filter((e) => e.type === type);
      }
      return {
        items: filtered.slice(0, limit),
        totalMatches: filtered.length,
        totalFiltered,
        typeCounts,
        searchTimeMs,
        frameworkOptions: resources.frameworkOptions,
      };
    },
    [],
  );

  // Initialize search worker (off-main-thread JSON parse + Fuse indexing) or fall back cleanly
  React.useEffect(() => {
    let cancelled = false;
    setStatus('loading');
    setErrorMessage('');

    if (typeof Worker !== 'undefined') {
      try {
        const worker = new Worker(
          new URL('../../lib/search/unified-search.worker.ts', import.meta.url),
          { type: 'module' },
        );
        workerRef.current = worker;

        worker.addEventListener('message', (event: MessageEvent<SearchWorkerResponse>) => {
          if (cancelled) return;
          const data = event.data;
          if (data.type === 'error') {
            setStatus('error');
            setErrorMessage(data.message);
            return;
          }
          if (data.type === 'results') {
            if (data.requestId !== requestIdRef.current) return;
            setSnapshot({
              items: data.items,
              totalMatches: data.totalMatches,
              totalFiltered: data.totalFiltered,
              typeCounts: data.typeCounts,
              searchTimeMs: data.searchTimeMs,
              frameworkOptions: data.frameworkOptions,
            });
            setStatus('ready');
            if (!hasTrackedSurfaceReadyRef.current) {
              hasTrackedSurfaceReadyRef.current = true;
              trackSearchSurfaceReady({
                surface: 'full-page',
                durationMs: now() - startedAtRef.current,
                cacheStatus: 'cold',
              });
            }
          }
        });

        worker.addEventListener('error', () => {
          if (cancelled) return;
          worker.terminate();
          workerRef.current = null;
          void import('@/lib/search/precomputed-search')
            .then((m) => m.loadUnifiedSearchResources())
            .then((resources) => {
              if (cancelled) return;
              fallbackRef.current = resources;
              setStatus('ready');
            })
            .catch(() => {
              if (!cancelled) {
                setStatus('error');
                setErrorMessage('Search index failed to load.');
              }
            });
        });

        const initMsg: SearchWorkerRequest = { type: 'init' };
        worker.postMessage(initMsg);

        return () => {
          cancelled = true;
          worker.terminate();
          workerRef.current = null;
        };
      } catch {
        // Fall through to main-thread fallback below.
      }
    }

    void import('@/lib/search/precomputed-search')
      .then((m) => m.loadUnifiedSearchResources())
      .then((resources) => {
        if (cancelled) return;
        fallbackRef.current = resources;
        setStatus('ready');
        if (!hasTrackedSurfaceReadyRef.current) {
          hasTrackedSurfaceReadyRef.current = true;
          trackSearchSurfaceReady({
            surface: 'full-page',
            durationMs: now() - startedAtRef.current,
            cacheStatus: 'cold',
          });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setStatus('error');
          setErrorMessage('Search index failed to load.');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  // Dispatch query whenever filters, query, or page changes
  React.useEffect(() => {
    const limit = displayPage * PAGE_SIZE;
    const worker = workerRef.current;
    if (worker) {
      const requestId = ++requestIdRef.current;
      const msg: SearchWorkerRequest = {
        type: 'query',
        requestId,
        q: debouncedQuery,
        typeFilter,
        categoryFilters,
        frameworkFilter,
        limit,
      };
      worker.postMessage(msg);
      return;
    }

    if (fallbackRef.current) {
      setSnapshot(
        runFallbackQuery(
          fallbackRef.current,
          debouncedQuery,
          typeFilter,
          categoryFilters,
          frameworkFilter,
          limit,
        ),
      );
    }
  }, [
    debouncedQuery,
    typeFilter,
    categoryFilters,
    frameworkFilter,
    displayPage,
    reloadToken,
    status === 'ready' && !workerRef.current ? 1 : 0,
    runFallbackQuery,
  ]);

  const { items: displayedResults, totalMatches, totalFiltered, typeCounts, searchTimeMs, frameworkOptions } =
    snapshot;
  const hasMore = displayedResults.length < totalMatches;

  React.useEffect(() => {
    const trimmedQuery = debouncedQuery.trim();
    if (hasTrackedFirstQueryRef.current || searchTimeMs === null || !trimmedQuery) {
      return;
    }
    hasTrackedFirstQueryRef.current = true;
    trackSearchQueryExecuted({
      surface: 'full-page',
      durationMs: searchTimeMs,
      queryLength: trimmedQuery.length,
      resultCount: totalMatches,
      categoryFilterCount: categoryFilters.length,
      hasFrameworkFilter: Boolean(frameworkFilter),
      typeFilter: typeFilter ?? 'all',
    });
  }, [
    categoryFilters.length,
    debouncedQuery,
    frameworkFilter,
    totalMatches,
    searchTimeMs,
    typeFilter,
  ]);

  return (
    <div className="flex flex-col lg:flex-row gap-6">
      {/* Filters */}
      <SearchFilters
        typeFilter={typeFilter}
        onTypeChange={(t) => {
          setTypeFilter(t);
          if (t !== null && t !== 'control') {
            setFrameworkFilter('');
          }
          setDisplayPage(1);
        }}
        categoryFilters={categoryFilters}
        onCategoryChange={(c) => { setCategoryFilters(c); setDisplayPage(1); }}
        frameworkFilter={frameworkFilter}
        onFrameworkChange={(f) => { setFrameworkFilter(f); setDisplayPage(1); }}
        frameworkOptions={frameworkOptions}
        typeCounts={typeCounts}
        totalCount={totalFiltered}
      />

      {/* Results area */}
      <div className="flex-1 min-w-0">
        {/* Search input */}
        <div className="relative mb-4">
          <svg
            className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <circle cx="11" cy="11" r="8" />
            <path d="m21 21-4.3-4.3" />
          </svg>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search controls, frameworks, guides, crosswalks..."
            className="w-full pl-10 pr-4 py-2.5 text-sm rounded-lg border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/50 focus:border-primary"
            autoFocus
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                clearTimeout(debounceRef.current);
                prevQueryRef.current = '';
                setQuery('');
                setDebouncedQuery('');
                setDisplayPage(1);
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
            >
              <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          )}
        </div>

        {/* Result stats */}
        <div className="flex items-center gap-3 mb-4 text-xs text-muted-foreground min-h-[1rem]">
          <span>
            {status === 'ready'
              ? `${totalMatches.toLocaleString()} result${totalMatches !== 1 ? 's' : ''}`
              : status === 'error'
                ? 'Search unavailable'
                : 'Loading search index...'}
          </span>
          {searchTimeMs !== null && debouncedQuery.length > 0 && (
            <span className="text-primary font-mono">
              in {searchTimeMs < 1 ? '<1' : Math.round(searchTimeMs)}ms
            </span>
          )}
        </div>

        {/* Results list (min-height prevents footer layout shift when results hydrate) */}
        {status === 'loading' ? (
          <div className="min-h-[65vh] text-center py-12">
            <p className="text-muted-foreground">Preparing search index...</p>
          </div>
        ) : status === 'error' ? (
          <div className="min-h-[40vh] text-center py-12 space-y-3">
            <p className="text-muted-foreground">{errorMessage || 'Search index failed to load.'}</p>
            <button
              type="button"
              onClick={() => setReloadToken((n) => n + 1)}
              className="px-3 py-1.5 text-xs rounded-md border border-border hover:bg-muted text-foreground"
            >
              Retry
            </button>
          </div>
        ) : displayedResults.length === 0 ? (
          <div className="min-h-[40vh] text-center py-12">
            <p className="text-muted-foreground">No results found.</p>
            <p className="text-xs text-muted-foreground mt-2">
              Try adjusting your search term or filters.
            </p>
          </div>
        ) : (
          <div className="space-y-2">
            {displayedResults.map((entry, i) => (
              <SearchResultCard key={`${entry.type}-${entry.href}-${i}`} entry={entry} />
            ))}
          </div>
        )}

        {/* Load more */}
        {hasMore && (
          <div className="mt-6 text-center">
            <button
              onClick={() => setDisplayPage(p => p + 1)}
              className="px-4 py-2 text-sm rounded-md border border-border bg-muted/50 text-foreground hover:bg-muted transition-colors"
            >
              Load more ({totalMatches - displayedResults.length} remaining)
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
