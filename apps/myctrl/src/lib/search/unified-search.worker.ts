import Fuse from 'fuse.js';
import type { IFuseOptions } from 'fuse.js';
import type { SearchEntryType, UnifiedSearchEntry } from '@/data/types';
import { CATEGORY_PREFIX_MAP, UNIFIED_SEARCH_ENDPOINT } from '@/lib/search-constants';
import { restoreIndex, type CompactPayload } from './compact-index';
import { UNIFIED_SEARCH_FUSE_KEYS, UNIFIED_SEARCH_FUSE_OPTIONS } from './fuse-config';
import { runUnifiedRichSearch } from './rich-query';
import type {
  FrameworkOption,
  SerializedUnifiedSearchEntry,
  UnifiedSearchPayload,
} from './build-artifacts';

const fuseOptions: IFuseOptions<UnifiedSearchEntry> = {
  ...UNIFIED_SEARCH_FUSE_OPTIONS,
  keys: [...UNIFIED_SEARCH_FUSE_KEYS],
};

function inflateEntry(entry: SerializedUnifiedSearchEntry): UnifiedSearchEntry {
  switch (entry[0]) {
    case 'control': {
      const [, id, title, description, family, frameworkId, href, baselines] = entry;
      return {
        type: 'control',
        id,
        title,
        description,
        family,
        frameworkId,
        href,
        baselines,
        tags: [],
      };
    }
    case 'framework': {
      const [, frameworkId, title, description, href, controlCount, version, tags] = entry;
      return {
        type: 'framework',
        frameworkId,
        title,
        description,
        href,
        controlCount,
        version,
        tags,
      };
    }
    case 'guide': {
      const [, title, description, href, category, vendor, tags] = entry;
      return {
        type: 'guide',
        title,
        description,
        href,
        category,
        vendor: vendor ?? undefined,
        tags,
      };
    }
    case 'crosswalk': {
      const [, title, description, href, fromFramework, toFramework, tags] = entry;
      return {
        type: 'crosswalk',
        title,
        description,
        href,
        fromFramework,
        toFramework,
        tags,
      };
    }
    case 'page': {
      const [, title, description, href, tags] = entry;
      return {
        type: 'page',
        title,
        description,
        href,
        tags,
      };
    }
  }
}

let entries: UnifiedSearchEntry[] | null = null;
let rawPayload: CompactPayload<UnifiedSearchPayload> | null = null;
let fuse: Fuse<UnifiedSearchEntry> | null = null;
let frameworkOptions: FrameworkOption[] = [];
let familyOptions: string[] = [];
let tagOptions: string[] = [];
let loadPromise: Promise<void> | null = null;

// Cache last query candidates so toggling filters/pages does not re-run Fuse
let lastQuery = '';
let lastCandidates: UnifiedSearchEntry[] = [];
let lastSearchTimeMs: number | null = null;

function collectFacets(items: readonly UnifiedSearchEntry[]): {
  families: string[];
  tags: string[];
} {
  const familySet = new Set<string>();
  const tagSet = new Set<string>();
  for (const entry of items) {
    if (entry.type === 'control' && entry.family) {
      familySet.add(entry.family);
    }
    for (const tag of entry.tags) {
      if (tag) tagSet.add(tag);
    }
  }
  return {
    families: Array.from(familySet).sort((a, b) => a.localeCompare(b)),
    tags: Array.from(tagSet).sort((a, b) => a.localeCompare(b)),
  };
}

function ensureLoaded(): Promise<void> {
  if (!loadPromise) {
    loadPromise = fetch(UNIFIED_SEARCH_ENDPOINT)
      .then((res) => {
        if (!res.ok) throw new Error(`Failed to load search artifact: ${res.status}`);
        return res.json() as Promise<CompactPayload<UnifiedSearchPayload>>;
      })
      .then((payload) => {
        rawPayload = payload;
        entries = payload.entries.map(inflateEntry);
        frameworkOptions = payload.frameworkOptions;
        const facets = collectFacets(entries);
        familyOptions = facets.families;
        tagOptions = facets.tags;
        lastQuery = '';
        lastCandidates = entries;
        lastSearchTimeMs = null;
      })
      .catch((err) => {
        loadPromise = null;
        throw err;
      });
  }
  return loadPromise;
}

function getFuse(): Fuse<UnifiedSearchEntry> {
  if (!fuse) {
    if (!entries || !rawPayload) throw new Error('Search index not loaded');
    fuse = new Fuse(
      entries,
      fuseOptions,
      Fuse.parseIndex<UnifiedSearchEntry>(restoreIndex(rawPayload.index, rawPayload.entries)),
    );
    rawPayload = null;
  }
  return fuse;
}

export interface SearchWorkerQueryMessage {
  type: 'query';
  requestId: number;
  q: string;
  typeFilter: SearchEntryType | null;
  categoryFilters: string[];
  frameworkFilter: string;
  limit: number;
}

export interface SearchWorkerInitMessage {
  type: 'init';
}

export type SearchWorkerRequest = SearchWorkerInitMessage | SearchWorkerQueryMessage;

export type SearchWorkerResponse =
  | {
      type: 'ready';
      entryCount: number;
      frameworkOptions: FrameworkOption[];
      familyOptions: string[];
      tagOptions: string[];
    }
  | { type: 'error'; message: string; requestId?: number }
  | {
      type: 'results';
      requestId: number;
      items: UnifiedSearchEntry[];
      totalMatches: number;
      totalFiltered: number;
      typeCounts: Record<string, number>;
      searchTimeMs: number | null;
      frameworkOptions: FrameworkOption[];
      familyOptions: string[];
      tagOptions: string[];
    };

function runQuery(msg: SearchWorkerQueryMessage): SearchWorkerResponse {
  if (!entries) {
    return { type: 'error', message: 'Search index not ready', requestId: msg.requestId };
  }

  const trimmed = msg.q.trim();
  if (trimmed !== lastQuery) {
    lastQuery = trimmed;
    const { candidates, searchTimeMs } = runUnifiedRichSearch(
      entries,
      getFuse,
      trimmed,
      frameworkOptions,
    );
    lastCandidates = candidates;
    lastSearchTimeMs = searchTimeMs;
  }

  let filtered = lastCandidates;

  if (msg.categoryFilters.length > 0) {
    const categoryFrameworkIds = new Set<string>();
    for (const cat of msg.categoryFilters) {
      const fws = CATEGORY_PREFIX_MAP[cat];
      if (fws) fws.forEach((f) => categoryFrameworkIds.add(f));
    }
    filtered = filtered.filter((entry) => {
      if (entry.type === 'control') {
        return categoryFrameworkIds.has(entry.frameworkId);
      }
      return entry.tags.some((tag) => {
        for (const cat of msg.categoryFilters) {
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
          if (tag === label) return true;
        }
        return false;
      });
    });
  }

  if (msg.frameworkFilter) {
    filtered = filtered.filter(
      (entry) => entry.type !== 'control' || entry.frameworkId === msg.frameworkFilter,
    );
  }

  const typeCounts: Record<string, number> = {};
  for (const entry of filtered) {
    typeCounts[entry.type] = (typeCounts[entry.type] || 0) + 1;
  }
  const totalFiltered = filtered.length;

  if (msg.typeFilter) {
    filtered = filtered.filter((entry) => entry.type === msg.typeFilter);
  }

  return {
    type: 'results',
    requestId: msg.requestId,
    items: filtered.slice(0, msg.limit),
    totalMatches: filtered.length,
    totalFiltered,
    typeCounts,
    searchTimeMs: lastSearchTimeMs,
    frameworkOptions,
    familyOptions,
    tagOptions,
  };
}

self.addEventListener('message', (event: MessageEvent<SearchWorkerRequest>) => {
  const msg = event.data;
  if (msg.type === 'init') {
    void ensureLoaded()
      .then(() => {
        const res: SearchWorkerResponse = {
          type: 'ready',
          entryCount: entries?.length ?? 0,
          frameworkOptions,
          familyOptions,
          tagOptions,
        };
        self.postMessage(res);
      })
      .catch(() => {
        const res: SearchWorkerResponse = {
          type: 'error',
          message: 'Search index failed to load.',
        };
        self.postMessage(res);
      });
    return;
  }

  if (msg.type === 'query') {
    void ensureLoaded()
      .then(() => {
        self.postMessage(runQuery(msg));
      })
      .catch(() => {
        const res: SearchWorkerResponse = {
          type: 'error',
          message: 'Search index failed to load.',
          requestId: msg.requestId,
        };
        self.postMessage(res);
      });
  }
});
