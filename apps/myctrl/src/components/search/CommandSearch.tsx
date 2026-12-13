import * as React from 'react';
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandRichInput,
  CommandItem,
  CommandList,
} from '@/components/ui/command';
import type { RichSearchInputHandle } from './RichSearchInput';
import { Badge } from '@/components/ui/badge';
import { applyTheme, THEMES, type Theme } from '@/lib/theme';
import { requestOpenAIChat } from '@/lib/ai-chat-events';
import { FRAMEWORK_COMPARISON_URL } from '@/lib/compliance-explorer/framework-comparison';
import { Mic, Palette, ArrowRight } from 'lucide-react';
import type { FilterPreset } from '@/lib/db';
import type { SearchEntry } from '@/data/types';
import { getPresets, savePreset, deletePreset } from '@/lib/storage/filter-preset-store';
import { getFavorites } from '@/lib/storage/favorites-store';
import { downloadFile } from '@/lib/export';
import type { SearchCacheStatus } from '@/lib/search/analytics';
import {
  trackSearchQueryExecuted,
  trackSearchSurfaceReady,
} from '@/lib/search/analytics';
import { normalizeControlId } from '@/lib/search/control-id';
import {
  hasControlSearchCache,
  loadControlSearchResources,
  type ControlSearchResources,
} from '@/lib/search/precomputed-search';
import {
  matchesFrameworkEntry,
  parseRichSearchQuery,
  runControlRichSearch,
} from '@/lib/search/rich-query';
import {
  CATEGORY_PREFIX_MAP,
  FRAMEWORK_LABELS,
  CATEGORY_FILTERS,
} from '@/lib/search-constants';

// Dedup grouping type
interface GroupedResult {
  primaryEntry: SearchEntry;
  allEntries: SearchEntry[];
  normalizedId: string;
}

// Normalize control ID for matching (removes dashes, parens, dots, lowercases)
function normalizeId(id: string): string {
  return id.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Check if query looks like a control ID
function looksLikeControlId(query: string): boolean {
  // Matches patterns like: AC-2, AC2, ac-2(1), SC-7-3, 1.1.1, etc.
  return /^[a-z]{2,3}[-\s]?\d+/i.test(query.trim()) || /^\d+\.\d+/i.test(query.trim());
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

// Helper to determine if a control ID is a base control (no enhancement number in parentheses)
function isBaseControl(controlId: string): boolean {
  return !controlId.includes('(');
}

// Find direct match for control ID
function findDirectMatch(query: string, entries: SearchEntry[]): SearchEntry | undefined {
  const normalized = normalizeId(query);
  return entries.find(e => normalizeId(e.id) === normalized);
}

interface CommandSearchProps {
  contextFrameworkId?: string;
  defaultOpen?: boolean;
}

export function CommandSearch({ contextFrameworkId, defaultOpen = false }: CommandSearchProps) {
  const [open, setOpen] = React.useState(defaultOpen);
  const [query, setQuery] = React.useState('');
  const [selectedCategories, setSelectedCategories] = React.useState<string[]>([]);
  const [presets, setPresets] = React.useState<FilterPreset[]>([]);
  const [favorites, setFavorites] = React.useState<string[]>([]);
  const [showSaveDialog, setShowSaveDialog] = React.useState(false);
  const [presetName, setPresetName] = React.useState('');
  const [savingPreset, setSavingPreset] = React.useState(false);
  const [contextScope, setContextScope] = React.useState<string | null>(contextFrameworkId || null);
  const [expandedGroups, setExpandedGroups] = React.useState<Set<string>>(new Set());
  const [resourceState, setResourceState] = React.useState<
    | { status: 'idle' }
    | { status: 'loading' }
    | { status: 'ready'; resources: ControlSearchResources }
    | { status: 'error'; message: string }
  >({ status: 'idle' });
  const resourceStatusRef = React.useRef<'idle' | 'loading' | 'ready' | 'error'>('idle');
  resourceStatusRef.current = resourceState.status;
  const searchResources = resourceState.status === 'ready' ? resourceState.resources : null;
  const isLoadingSearch = resourceState.status === 'loading';
  const searchError = resourceState.status === 'error' ? resourceState.message : null;

  const isMountedRef = React.useRef(false);
  const richInputRef = React.useRef<RichSearchInputHandle | null>(null);
  const firstOpenStartedAtRef = React.useRef<number | null>(defaultOpen ? now() : null);
  const firstOpenCacheStatusRef = React.useRef<SearchCacheStatus | undefined>(
    defaultOpen ? (hasControlSearchCache() ? 'warm' : 'cold') : undefined,
  );
  const hasTrackedSurfaceReadyRef = React.useRef(false);
  const hasTrackedFirstQueryRef = React.useRef(false);

  React.useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const ensureSearchResources = React.useCallback((forceRetry = false) => {
    const status = resourceStatusRef.current;
    if (status === 'ready' || status === 'loading') return;
    if (status === 'error' && !forceRetry) return;

    resourceStatusRef.current = 'loading';
    setResourceState({ status: 'loading' });

    void loadControlSearchResources()
      .then((resources) => {
        if (isMountedRef.current) {
          resourceStatusRef.current = 'ready';
          setResourceState({ status: 'ready', resources });
        }
      })
      .catch(() => {
        if (isMountedRef.current) {
          resourceStatusRef.current = 'error';
          setResourceState({ status: 'error', message: 'Search index failed to load.' });
        }
      });
  }, []);

  const closeSearch = React.useCallback(() => {
    richInputRef.current?.hideSuggestions();
    setOpen(false);
    setShowSaveDialog(false);
    setPresetName('');
  }, []);

  const openSearch = React.useCallback(() => {
    if (firstOpenStartedAtRef.current === null) {
      firstOpenStartedAtRef.current = now();
      firstOpenCacheStatusRef.current = hasControlSearchCache() ? 'warm' : 'cold';
    }

    ensureSearchResources();
    setOpen(true);
  }, [ensureSearchResources]);

  // Reset expanded groups when query changes
  React.useEffect(() => {
    setExpandedGroups(new Set());
  }, [query]);

  const toggleExpand = (normalizedId: string) => {
    setExpandedGroups(prev => {
      const next = new Set(prev);
      if (next.has(normalizedId)) next.delete(normalizedId);
      else next.add(normalizedId);
      return next;
    });
  };

  // Load presets and favorites on mount
  React.useEffect(() => {
    getPresets().then(setPresets);
    getFavorites().then(setFavorites);
  }, []);

  // Toggle category filter
  const toggleCategory = (categoryId: string) => {
    setSelectedCategories(prev =>
      prev.includes(categoryId)
        ? prev.filter(c => c !== categoryId)
        : [...prev, categoryId]
    );
  };

  // Clear all filters
  const clearFilters = () => setSelectedCategories([]);

  // Apply preset
  const applyPreset = (preset: FilterPreset) => {
    setSelectedCategories(preset.categories);
    setQuery(preset.searchTerm);
  };

  // Save current as preset
  const saveCurrentAsPreset = async () => {
    if (!presetName.trim() || savingPreset) return;
    setSavingPreset(true);
    try {
      const newPreset = await savePreset({
        name: presetName.trim(),
        categories: selectedCategories,
        searchTerm: query,
      });
      if (isMountedRef.current) {
        setPresets((prev) => [...prev, newPreset]);
        setPresetName('');
        setShowSaveDialog(false);
      }
    } finally {
      if (isMountedRef.current) {
        setSavingPreset(false);
      }
    }
  };

  // Delete preset
  const handleDeletePreset = async (id: string) => {
    await deletePreset(id);
    if (isMountedRef.current) {
      setPresets((prev) => prev.filter(p => p.id !== id));
    }
  };

  // Get all framework IDs from selected categories
  const selectedFrameworks = React.useMemo(() => {
    if (selectedCategories.length === 0) return [];
    const frameworks = new Set<string>();
    for (const categoryId of selectedCategories) {
      const categoryFrameworks = CATEGORY_PREFIX_MAP[categoryId];
      if (categoryFrameworks) {
        categoryFrameworks.forEach(f => frameworks.add(f));
      }
    }
    return Array.from(frameworks);
  }, [selectedCategories]);

  // Listen for custom open-search / open-command-search events
  React.useEffect(() => {
    const handleOpenSearch = () => {
      openSearch();
    };
    document.addEventListener('open-search', handleOpenSearch);
    window.addEventListener('open-command-search', handleOpenSearch);
    return () => {
      document.removeEventListener('open-search', handleOpenSearch);
      window.removeEventListener('open-command-search', handleOpenSearch);
    };
  }, [openSearch]);

  React.useEffect(() => {
    if (open) {
      ensureSearchResources();
    }
  }, [ensureSearchResources, open]);

  // Listen for Cmd+K / Ctrl+K and "/" (open popup)
  React.useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (e.key === 'k' && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        if (open) {
          closeSearch();
        } else {
          openSearch();
        }
      }
      // "/" key (when not in an editable target) - but not "?" (Shift+/)
      const target = e.target as HTMLElement | null;
      const isEditable = Boolean(
        target &&
        (target.isContentEditable ||
          target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.tagName === 'RICH-INPUT'),
      );
      if (e.key === '/' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey && !isEditable) {
        e.preventDefault();
        openSearch();
      }
      // Close on Escape (unless <rich-input> popover just consumed it)
      if (e.key === 'Escape' && open && !e.defaultPrevented && !richInputRef.current?.isPopoverOpen()) {
        closeSearch();
      }
    };

    document.addEventListener('keydown', down);
    return () => document.removeEventListener('keydown', down);
  }, [closeSearch, open, openSearch]);

  React.useEffect(() => {
    if (hasTrackedSurfaceReadyRef.current || !searchResources || firstOpenStartedAtRef.current === null) {
      return;
    }

    hasTrackedSurfaceReadyRef.current = true;
    trackSearchSurfaceReady({
      surface: 'command',
      durationMs: now() - firstOpenStartedAtRef.current,
      cacheStatus: firstOpenCacheStatusRef.current,
    });
  }, [open, searchResources]);

  const isCommandMode = query.trimStart().startsWith('>');

  const frameworkOptions = React.useMemo(
    () =>
      (searchResources?.frameworkEntries || [])
        .map((entry) => ({ id: entry.frameworkId, label: entry.title }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [searchResources],
  );

  const familyOptions = React.useMemo(() => {
    if (!searchResources) return [];
    const seen = new Set<string>();
    for (const entry of searchResources.entries) {
      if (entry.family) seen.add(entry.family);
    }
    return Array.from(seen)
      .sort((a, b) => a.localeCompare(b))
      .map((value) => ({ value }));
  }, [searchResources]);

  const { candidates, searchTimeMs, parsed: parsedQuery } = React.useMemo(() => {
    if (!searchResources || isCommandMode) {
      return {
        candidates: searchResources?.entries ?? [],
        searchTimeMs: null,
        parsed: parseRichSearchQuery(isCommandMode ? '' : query),
      };
    }
    return runControlRichSearch(
      searchResources.entries,
      searchResources.fuse,
      query,
      frameworkOptions,
    );
  }, [searchResources, isCommandMode, query, frameworkOptions]);

  const activePrefixFramework = parsedQuery.singleFrameworkId;
  const activeCategoryFrameworks = parsedQuery.singleCategoryFrameworks;
  const activeCategoryLabel = parsedQuery.singleCategoryLabel;
  const searchTerm = parsedQuery.fuseQuery || parsedQuery.textTerms.join(' ');
  const hasExplicitFrameworkOrCategoryFilter =
    parsedQuery.activeFrameworks.length > 0 ||
    parsedQuery.activeCategories.length > 0 ||
    parsedQuery.hasBooleanLogic ||
    parsedQuery.hasNegation;

  const filteredResults = React.useMemo(() => {
    const sortByRelevance = (
      entries: SearchEntry[],
      searchQuery: string
    ): SearchEntry[] => {
      if (!searchQuery.trim()) return entries;

      const normalizedQuery = normalizeId(searchQuery);
      if (!normalizedQuery) return entries;

      return [...entries].sort((a, b) => {
        const aId = normalizeId(a.id);
        const bId = normalizeId(b.id);

        const aExact = aId === normalizedQuery;
        const bExact = bId === normalizedQuery;
        if (aExact && !bExact) return -1;
        if (!aExact && bExact) return 1;

        const aPrefix = aId.startsWith(normalizedQuery);
        const bPrefix = bId.startsWith(normalizedQuery);
        if (aPrefix && !bPrefix) return -1;
        if (!aPrefix && bPrefix) return 1;

        if (aPrefix && bPrefix) {
          const aIsBase = isBaseControl(a.id);
          const bIsBase = isBaseControl(b.id);
          if (aIsBase && !bIsBase) return -1;
          if (!aIsBase && bIsBase) return 1;
          return aId.length - bId.length;
        }

        return 0;
      });
    };

    let scoped = candidates;
    if (!hasExplicitFrameworkOrCategoryFilter) {
      if (selectedFrameworks.length > 0) {
        scoped = scoped.filter((e) => selectedFrameworks.includes(e.frameworkId));
      } else if (contextScope) {
        scoped = scoped.filter((e) => e.frameworkId === contextScope);
      }
    } else if (selectedFrameworks.length > 0) {
      scoped = scoped.filter((e) => selectedFrameworks.includes(e.frameworkId));
    }

    return sortByRelevance(scoped, searchTerm).slice(0, 25);
  }, [
    candidates,
    searchTerm,
    hasExplicitFrameworkOrCategoryFilter,
    contextScope,
    selectedFrameworks,
  ]);

  // Framework search results
  const frameworkResults = React.useMemo(() => {
    if (!searchResources || isCommandMode || !query.trim() || !parsedQuery.ast) return [];
    if (parsedQuery.fuseQuery) {
      const hits = searchResources.frameworkFuse.search(parsedQuery.fuseQuery).map((r) => r.item);
      if (parsedQuery.hasStructuredFilters) {
        return hits
          .filter((fw) =>
            matchesFrameworkEntry(parsedQuery.ast!, fw, {
              frameworkOptions,
              skipPositiveTextMatch: true,
            }),
          )
          .slice(0, 3);
      }
      return hits.slice(0, 3);
    }
    if (parsedQuery.hasStructuredFilters || parsedQuery.hasOrText) {
      return searchResources.frameworkEntries
        .filter((fw) => matchesFrameworkEntry(parsedQuery.ast!, fw, { frameworkOptions }))
        .slice(0, 3);
    }
    return [];
  }, [searchResources, isCommandMode, query, parsedQuery, frameworkOptions]);

  // Deduplicate controls by normalized ID with expandable grouping
  const dedupedResults = React.useMemo((): GroupedResult[] => {
    // Skip dedup when scoped to one framework (no duplicates possible)
    if (contextScope || activePrefixFramework) {
      return filteredResults.map(entry => ({
        primaryEntry: entry,
        allEntries: [entry],
        normalizedId: normalizeControlId(entry.id),
      }));
    }

    const groups = new Map<string, SearchEntry[]>();
    for (const entry of filteredResults) {
      const key = normalizeControlId(entry.id);
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key)!.push(entry);
    }

    return [...groups.entries()].map(([normalizedId, entries]) => {
      // Pick primary: NIST 800-53 > first entry
      const primary =
        entries.find(e => e.frameworkId === 'nist-800-53-r5') ||
        entries[0];

      return { primaryEntry: primary, allEntries: entries, normalizedId };
    });
  }, [filteredResults, contextScope, activePrefixFramework]);

  React.useEffect(() => {
    const trimmedTerm = searchTerm.trim();

    if (
      hasTrackedFirstQueryRef.current ||
      !searchResources ||
      searchTimeMs === null ||
      (!trimmedTerm && !parsedQuery.hasStructuredFilters)
    ) {
      return;
    }

    hasTrackedFirstQueryRef.current = true;
    trackSearchQueryExecuted({
      surface: 'command',
      durationMs: searchTimeMs,
      queryLength: query.trim().length,
      resultCount: dedupedResults.length,
      categoryFilterCount: selectedCategories.length,
      hasFrameworkFilter: Boolean(
        contextScope ||
        parsedQuery.hasStructuredFilters ||
        selectedFrameworks.length > 0
      ),
    });
  }, [
    contextScope,
    dedupedResults.length,
    parsedQuery.hasStructuredFilters,
    query,
    searchResources,
    searchTerm,
    searchTimeMs,
    selectedCategories.length,
    selectedFrameworks.length,
  ]);

  const handleSelect = (href: string) => {
    setOpen(false);
    setQuery('');
    window.location.href = href;
  };

  const handleExportResults = React.useCallback(() => {
    const exportData = {
      metadata: {
        exportDate: new Date().toISOString(),
        query: query,
        categories: selectedCategories,
        totalResults: dedupedResults.length,
      },
      results: dedupedResults.map(group => ({
        control_id: group.primaryEntry.id,
        title: group.primaryEntry.title,
        description: group.primaryEntry.description,
        family: group.primaryEntry.family,
        framework: group.primaryEntry.frameworkId,
        baselines: group.primaryEntry.baselines,
        url: group.primaryEntry.href,
        ...(group.allEntries.length > 1 ? {
          also_in: group.allEntries
            .filter(e => e !== group.primaryEntry)
            .map(e => ({
              framework: e.frameworkId,
              control_id: e.id,
              url: e.href,
            }))
        } : {}),
      })),
    };

    const date = new Date().toISOString().split('T')[0];
    const sanitizedQuery = query.trim().replace(/[^a-z0-9]/gi, '-').slice(0, 30);
    const filename = `search-${sanitizedQuery || 'results'}-${date}.json`;
    downloadFile(exportData, filename, 'application/json');
  }, [query, selectedCategories, dedupedResults]);

  const commandQuery = isCommandMode ? query.trimStart().slice(1).trim().toLowerCase() : '';

  const paletteCommands = React.useMemo(() => {
    const base = [
      {
        id: 'open-voice',
        label: 'Talk to GRCLanker (⌘⇧V)',
        group: 'AI & Voice',
        kind: 'voice' as const,
        run: () => {
          setOpen(false);
          setQuery('');
          requestOpenAIChat({ tab: 'voice' });
        },
      },
      {
        id: 'open-chat',
        label: 'Open GRCLanker Chat (⌘J)',
        group: 'AI & Voice',
        kind: 'voice' as const,
        run: () => {
          setOpen(false);
          setQuery('');
          requestOpenAIChat({ tab: 'chat' });
        },
      },
      ...THEMES.map((t) => ({
        id: `theme-${t.value}`,
        label: `Theme: ${t.label}`,
        group: 'Appearance',
        kind: 'theme' as const,
        run: () => {
          applyTheme(t.value as Theme);
          try {
            localStorage.setItem('theme', t.value);
          } catch {
            // Ignore storage errors
          }
          setOpen(false);
          setQuery('');
        },
      })),
      {
        id: 'nav-assess',
        label: 'Open Gap Analysis Demo',
        group: 'Navigation',
        kind: 'nav' as const,
        run: () => handleSelect('/assess'),
      },
      {
        id: 'nav-crosswalk',
        label: 'Browse crosswalk mappings in Explore',
        group: 'Navigation',
        kind: 'nav' as const,
        run: () => handleSelect('/explore/#mappings'),
      },
      {
        id: 'nav-compare',
        label: 'Compare frameworks in Explore',
        group: 'Navigation',
        kind: 'nav' as const,
        run: () => handleSelect(FRAMEWORK_COMPARISON_URL),
      },
      {
        id: 'nav-search',
        label: 'Full Search Page',
        group: 'Navigation',
        kind: 'nav' as const,
        run: () => handleSelect('/search'),
      },
      {
        id: 'nav-preferences',
        label: 'Preferences & Backup',
        group: 'Navigation',
        kind: 'nav' as const,
        run: () => handleSelect('/preferences'),
      },
    ];
    if (!commandQuery) return base;
    return base.filter(
      (cmd) =>
        cmd.label.toLowerCase().includes(commandQuery) ||
        cmd.group.toLowerCase().includes(commandQuery),
    );
  }, [commandQuery]);

  // Check if current query has a direct match (for UI feedback)
  const directMatch = React.useMemo(() => {
    if (isCommandMode || !searchResources) return undefined;
    const directTerm = searchTerm.trim();
    if (!directTerm || !looksLikeControlId(directTerm)) return undefined;
    return (
      findDirectMatch(directTerm, filteredResults) ||
      (!parsedQuery.hasStructuredFilters ? findDirectMatch(directTerm, searchResources.entries) : undefined)
    );
  }, [isCommandMode, searchResources, searchTerm, filteredResults, parsedQuery.hasStructuredFilters]);
  const hasDirectMatch = !!directMatch;

  // Handle Enter key for direct navigation (skip when editing preset name or picking autocomplete)
  React.useEffect(() => {
    const handleEnter = (e: KeyboardEvent) => {
      if (!open || showSaveDialog || e.key !== 'Enter') return;
      if (e.defaultPrevented || richInputRef.current?.isPopoverOpen()) return;
      if (directMatch) {
        e.preventDefault();
        handleSelect(directMatch.href);
      }
    };

    document.addEventListener('keydown', handleEnter);
    return () => document.removeEventListener('keydown', handleEnter);
  }, [open, showSaveDialog, directMatch]);
  const frameworkLabelMap = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of searchResources?.frameworkEntries || []) {
      map.set(entry.frameworkId, entry.title);
    }
    return map;
  }, [searchResources]);

  const getFrameworkLabel = React.useCallback((frameworkId: string) => {
    return frameworkLabelMap.get(frameworkId)
      || FRAMEWORK_LABELS[frameworkId]
      || frameworkId;
  }, [frameworkLabelMap]);

  return (
    <CommandDialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          richInputRef.current?.hideSuggestions();
        }
        setOpen(nextOpen);
      }}
    >
      {/* Rich Search input first - always visible on mobile */}
      <CommandRichInput
        ref={richInputRef}
        placeholder="Search... (try framework:nist-800-53-r5 baseline:HIGH or >command)"
        ariaLabel="Search controls, frameworks, or run a command"
        value={query}
        onValueChange={setQuery}
        onSearch={() => {
          if (directMatch) {
            handleSelect(directMatch.href);
          }
        }}
        frameworkOptions={frameworkOptions}
        familyOptions={familyOptions}
        autoFocus
      />

      {/* Active structured filter indicator */}
      {(activePrefixFramework || activeCategoryLabel || parsedQuery.hasStructuredFilters) && (
        <div className="px-3 py-1 bg-primary/10 border-b border-border flex items-center gap-2">
          <Badge variant="default" className="text-xs">
            {activeCategoryLabel ||
              (activePrefixFramework
                ? getFrameworkLabel(activePrefixFramework)
                : 'Structured filter')}
          </Badge>
          <span className="text-xs text-muted-foreground">
            {activeCategoryLabel
              ? `${activeCategoryFrameworks?.length} frameworks`
              : activePrefixFramework
                ? 'filter active'
                : 'rich query active'}
          </span>
        </div>
      )}

      {/* Context scope indicator - when opened from a framework page */}
      {contextScope && !hasExplicitFrameworkOrCategoryFilter && selectedCategories.length === 0 && (
        <div className="px-3 py-1 bg-primary/10 border-b border-border flex items-center gap-2">
          <Badge variant="default" className="text-xs">
            {FRAMEWORK_LABELS[contextScope] || contextScope}
          </Badge>
          <span className="text-xs text-muted-foreground">scoped to this framework</span>
          <button
            type="button"
            onClick={() => setContextScope(null)}
            className="ml-auto text-xs text-muted-foreground hover:text-foreground"
          >
            ✕ Search all
          </button>
        </div>
      )}

      {/* Category filter pills - 6 smart categories instead of 80+ framework pills */}
      <div className="flex flex-wrap gap-2 px-3 py-2.5 border-b border-border">
        {CATEGORY_FILTERS.map(({ id, label, frameworks, colorClass }) => {
          const isSelected = selectedCategories.includes(id);
          return (
            <button
              type="button"
              key={id}
              onClick={() => toggleCategory(id)}
              className={`px-2.5 py-1 text-xs font-medium rounded-md border transition-colors ${
                isSelected
                  ? `${colorClass} shadow-sm ring-1 ring-current/20`
                  : 'bg-muted/50 text-muted-foreground border-border hover:bg-muted hover:text-foreground'
              }`}
            >
              {label}
              <span className="ml-1 opacity-60">({frameworks.length})</span>
            </button>
          );
        })}
        {selectedCategories.length > 0 && (
          <button
            type="button"
            onClick={clearFilters}
            className="px-2.5 py-1 text-xs rounded-md text-muted-foreground hover:text-foreground transition-colors"
          >
            ✕ Clear
          </button>
        )}
      </div>

      {/* Favorite Frameworks Row - hidden on mobile (available in Sheet drawer) */}
      {favorites.length > 0 && (
        <div className="hidden sm:flex flex-wrap gap-2 px-3 py-2 border-b border-border bg-yellow-500/5">
          <span className="text-xs text-muted-foreground self-center">★ Favorites:</span>
          {favorites.map(frameworkId => (
            <button
              type="button"
              key={frameworkId}
              onClick={() => { window.location.href = `/frameworks/${frameworkId}`; }}
              className="px-2 py-1 text-xs rounded-md bg-yellow-500/10 text-yellow-600
                         dark:text-yellow-400 border border-yellow-500/30 hover:bg-yellow-500/20"
            >
              {FRAMEWORK_LABELS[frameworkId] || frameworkId}
            </button>
          ))}
        </div>
      )}

      {/* Saved Presets Row - hidden on mobile */}
      {presets.length > 0 && (
        <div className="hidden sm:flex flex-wrap gap-2 px-3 py-2 border-b border-border bg-muted/30">
          <span className="text-xs text-muted-foreground self-center">Saved:</span>
          {presets.map(preset => (
            <button
              type="button"
              key={preset.id}
              onClick={() => applyPreset(preset)}
              className="group px-2 py-1 text-xs rounded-md bg-muted text-foreground
                         hover:bg-muted/80 border border-border flex items-center gap-1.5"
            >
              <span>{preset.name}</span>
              <span
                onClick={(e) => { e.stopPropagation(); handleDeletePreset(preset.id); }}
                className="opacity-0 group-hover:opacity-100 hover:text-destructive transition-opacity cursor-pointer"
              >
                ×
              </span>
            </button>
          ))}
        </div>
      )}

      {/* Save Preset Button (when filters/search active) */}
      {(selectedCategories.length > 0 || query.trim()) && (
        <div className="px-3 py-1.5 border-b border-border">
          {showSaveDialog ? (
            <div className="flex gap-2">
              <input
                type="text"
                value={presetName}
                onChange={(e) => setPresetName(e.target.value)}
                placeholder="Preset name..."
                className="flex-1 px-2 py-1 text-xs rounded bg-muted border border-border focus:outline-none focus:ring-1 focus:ring-primary"
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    e.stopPropagation();
                    void saveCurrentAsPreset();
                  }
                }}
                autoFocus
              />
              <button
                type="button"
                disabled={savingPreset || !presetName.trim()}
                onClick={() => void saveCurrentAsPreset()}
                className="px-2 py-1 text-xs rounded bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
              >
                {savingPreset ? 'Saving...' : 'Save'}
              </button>
              <button
                type="button"
                onClick={() => { setShowSaveDialog(false); setPresetName(''); }}
                className="px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowSaveDialog(true)}
              className="text-xs text-muted-foreground hover:text-foreground"
            >
              + Save as preset
            </button>
          )}
        </div>
      )}

      <CommandList>
        <CommandEmpty>
          <div className="text-center py-4">
            <p className="text-muted-foreground">
              {searchError || (isLoadingSearch ? 'Loading search index...' : 'No controls found.')}
            </p>
            {searchError ? (
              <button
                type="button"
                onClick={() => ensureSearchResources(true)}
                className="mt-2 px-2.5 py-1 text-xs rounded border border-border hover:bg-muted text-foreground"
              >
                Retry
              </button>
            ) : (
              <p className="text-xs text-muted-foreground mt-1">
                {isLoadingSearch
                  ? 'Search results will appear as soon as the precomputed index is ready.'
                  : selectedCategories.length > 0
                    ? 'Try clearing category filters or adjusting your search'
                    : 'Try searching by control ID (AC-2, 1.1.1) or keyword (authentication)'}
              </p>
            )}
          </div>
        </CommandEmpty>

        {hasDirectMatch && (
          <div className="px-3 py-1.5 text-xs text-primary border-b border-border bg-primary/5">
            Press Enter to go directly to {directMatch?.id}
          </div>
        )}

        {isCommandMode ? (
          paletteCommands.length > 0 && (
            <CommandGroup heading="Commands">
              {paletteCommands.map((cmd) => (
                <CommandItem
                  key={cmd.id}
                  value={`cmd-${cmd.id} ${cmd.label}`}
                  onSelect={() => cmd.run()}
                  className="flex items-center gap-3 py-2"
                >
                  {cmd.kind === 'voice' ? (
                    <Mic className="w-4 h-4 text-primary shrink-0" />
                  ) : cmd.kind === 'theme' ? (
                    <Palette className="w-4 h-4 text-primary shrink-0" />
                  ) : (
                    <ArrowRight className="w-4 h-4 text-muted-foreground shrink-0" />
                  )}
                  <span className="flex-1 text-sm">{cmd.label}</span>
                  <span className="text-[11px] font-mono text-muted-foreground">{cmd.group}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )
        ) : (
          <>
            {/* Framework search results */}
            {frameworkResults.length > 0 && (
          <CommandGroup heading="Frameworks">
            {frameworkResults.map((fw) => (
              <CommandItem
                key={fw.frameworkId}
                value={`framework-${fw.frameworkId} ${fw.title}`}
                onSelect={() => handleSelect(fw.href)}
                className="flex items-center gap-3 py-2"
              >
                <span className="w-8 h-8 rounded-md bg-muted flex items-center justify-center text-xs font-bold text-muted-foreground shrink-0">
                  {fw.frameworkId.slice(0, 3).toUpperCase()}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium">{fw.title} {fw.version}</div>
                  <div className="text-xs text-muted-foreground">
                    {fw.controlCount} controls
                    {fw.tags.length > 0 && ` · ${fw.tags[0]}`}
                  </div>
                </div>
              </CommandItem>
            ))}
          </CommandGroup>
        )}

        {/* Deduplicated control results with expandable framework rows */}
        {dedupedResults.length > 0 && (
          <CommandGroup heading="Controls">
            {dedupedResults.map((group) => (
              <React.Fragment key={group.normalizedId}>
                <CommandItem
                  value={`${group.primaryEntry.id} ${group.primaryEntry.title}`}
                  onSelect={() => handleSelect(group.primaryEntry.href)}
                  className="flex items-start gap-3 py-2"
                >
                  <span className="font-mono control-id font-semibold shrink-0 text-sm">
                    {group.primaryEntry.id}
                  </span>
                  <div className="flex-1 min-w-0">
                    <div className="truncate text-sm">{group.primaryEntry.title}</div>
                    <div className="flex gap-1 mt-1">
                      <Badge variant="outline" className="text-[11px] px-1 py-0">
                        {getFrameworkLabel(group.primaryEntry.frameworkId)}
                      </Badge>
                      {group.primaryEntry.baselines.map((baseline) => (
                        <Badge
                          key={baseline}
                          variant={baseline.toLowerCase() as 'low' | 'moderate' | 'high' | 'privacy'}
                          className="text-[11px] px-1 py-0"
                        >
                          {baseline}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </CommandItem>

                {group.allEntries.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={(e) => { e.stopPropagation(); toggleExpand(group.normalizedId); }}
                      className="w-full flex items-center gap-2 px-4 py-1.5 text-xs text-muted-foreground hover:text-foreground hover:bg-muted/50 transition-colors"
                      style={{ paddingLeft: '96px' }}
                    >
                      <svg
                        className={`w-3 h-3 transition-transform ${expandedGroups.has(group.normalizedId) ? 'rotate-90' : ''}`}
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                      >
                        <path d="m9 18 6-6-6-6" />
                      </svg>
                      Also in {group.allEntries.length - 1} other framework{group.allEntries.length > 2 ? 's' : ''}
                    </button>

                    {expandedGroups.has(group.normalizedId) && (
                      <div className="bg-muted/20">
                        {group.allEntries
                          .filter(e => e !== group.primaryEntry)
                          .map(entry => (
                            <CommandItem
                              key={`${entry.frameworkId}-${entry.id}`}
                              value={`${entry.frameworkId} ${entry.id}`}
                              onSelect={() => handleSelect(entry.href)}
                              className="flex items-center gap-2 py-1.5 opacity-85 hover:opacity-100"
                              style={{ paddingLeft: '96px' }}
                            >
                              <Badge variant="outline" className="text-[11px] px-1.5 py-0">
                                {getFrameworkLabel(entry.frameworkId)}
                              </Badge>
                              <span className="text-xs text-muted-foreground font-mono">{entry.id}</span>
                              <span className="text-xs text-muted-foreground">·</span>
                              <span className="text-xs text-muted-foreground">
                                {entry.baselines.join(', ') || 'No baseline'}
                              </span>
                            </CommandItem>
                          ))}
                      </div>
                    )}
                  </>
                )}
              </React.Fragment>
            ))}
          </CommandGroup>
        )}
          </>
        )}
      </CommandList>

      <div className="border-t border-border px-3 py-2 text-xs text-muted-foreground flex items-center justify-between">
        <div className="flex items-center gap-2">
          {query.length > 0 && (
            <span className="text-primary font-mono">
              {dedupedResults.length} controls
              {frameworkResults.length > 0 && ` · ${frameworkResults.length} frameworks`}
              {searchTimeMs !== null && ` · ${searchTimeMs < 1 ? '<1' : Math.round(searchTimeMs)}ms`}
            </span>
          )}
          <a
            href={`/search${query.trim() ? `?q=${encodeURIComponent(query.trim())}` : ''}${selectedCategories.length > 0 ? `${query.trim() ? '&' : '?'}category=${selectedCategories.join(',')}` : ''}`}
            className="text-primary hover:underline"
            onClick={() => setOpen(false)}
          >
            See all results &rarr;
          </a>
          {dedupedResults.length > 0 && (
            <button
              type="button"
              onClick={handleExportResults}
              className="text-muted-foreground hover:text-foreground transition-colors flex items-center gap-1"
              title="Export search results as JSON"
            >
              <svg className="w-3 h-3" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
              </svg>
              Export
            </button>
          )}
        </div>
        <div className="hidden sm:flex items-center gap-4">
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-muted rounded border">↑↓</kbd>
            <span>Navigate</span>
          </div>
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-muted rounded border">Enter</kbd>
            <span>Select</span>
          </div>
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-muted rounded border">Esc</kbd>
            <span>Close</span>
          </div>
          <div className="flex items-center gap-1">
            <kbd className="px-1.5 py-0.5 bg-muted rounded border">?</kbd>
            <span>All shortcuts</span>
          </div>
        </div>
      </div>
    </CommandDialog>
  );
}
