import Fuse from 'fuse.js';
import type { IFuseOptions } from 'fuse.js';
import type {
  FrameworkSearchEntry,
  SearchEntry,
  UnifiedSearchEntry,
} from '@/data/types';
import {
  CONTROL_SEARCH_FUSE_KEYS,
  CONTROL_SEARCH_FUSE_OPTIONS,
  FRAMEWORK_SEARCH_FUSE_KEYS,
  FRAMEWORK_SEARCH_FUSE_OPTIONS,
  UNIFIED_SEARCH_FUSE_KEYS,
  UNIFIED_SEARCH_FUSE_OPTIONS,
} from './fuse-config';
import {
  trackSearchIndexLoaded,
  trackSearchIndexLoadFailed,
} from './analytics';
import { CONTROL_SEARCH_ENDPOINT, UNIFIED_SEARCH_ENDPOINT } from '@/lib/search-constants';
import { restoreIndex, type CompactPayload } from './compact-index';
import type {
  ControlSearchPayload,
  FrameworkOption,
  SerializedControlSearchEntry,
  SerializedFrameworkSearchEntry,
  SerializedUnifiedSearchEntry,
  UnifiedSearchPayload,
} from './build-artifacts';

export interface ControlSearchResources {
  entries: SearchEntry[];
  fuse: Fuse<SearchEntry>;
  frameworkEntries: FrameworkSearchEntry[];
  frameworkFuse: Fuse<FrameworkSearchEntry>;
}

export interface UnifiedSearchResources {
  entries: UnifiedSearchEntry[];
  fuse: Fuse<UnifiedSearchEntry>;
  frameworkOptions: FrameworkOption[];
}

let controlSearchPromise: Promise<ControlSearchResources> | null = null;
let unifiedSearchPromise: Promise<UnifiedSearchResources> | null = null;
let controlSearchWarm = false;
let unifiedSearchWarm = false;

export function hasControlSearchCache(): boolean {
  return controlSearchWarm;
}

export function hasUnifiedSearchCache(): boolean {
  return unifiedSearchWarm;
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url);
  if (!response.ok) {
    const error = new Error(`Failed to load search artifact: ${response.status}`) as Error & { status?: number };
    error.status = response.status;
    throw error;
  }

  return response.json() as Promise<T>;
}

const controlSearchFuseOptions: IFuseOptions<SearchEntry> = {
  ...CONTROL_SEARCH_FUSE_OPTIONS,
  keys: [...CONTROL_SEARCH_FUSE_KEYS],
};

const frameworkSearchFuseOptions: IFuseOptions<FrameworkSearchEntry> = {
  ...FRAMEWORK_SEARCH_FUSE_OPTIONS,
  keys: [...FRAMEWORK_SEARCH_FUSE_KEYS],
};

const unifiedSearchFuseOptions: IFuseOptions<UnifiedSearchEntry> = {
  ...UNIFIED_SEARCH_FUSE_OPTIONS,
  keys: [...UNIFIED_SEARCH_FUSE_KEYS],
};

function yieldToMain(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, 0));
}

async function inflateInChunks<TIn, TOut>(
  items: readonly TIn[],
  mapper: (item: TIn) => TOut,
  chunkSize = 4000,
): Promise<TOut[]> {
  const result = new Array<TOut>(items.length);
  for (let i = 0; i < items.length; i++) {
    result[i] = mapper(items[i]);
    if (i > 0 && i % chunkSize === 0) {
      await yieldToMain();
    }
  }
  return result;
}

function inflateControlSearchEntry([
  id,
  title,
  family,
  description,
  frameworkId,
  href,
  baselines,
]: SerializedControlSearchEntry): SearchEntry {
  return {
    id,
    title,
    family,
    description,
    frameworkId,
    href,
    baselines,
  };
}

function inflateFrameworkSearchEntries(entries: SerializedFrameworkSearchEntry[]): FrameworkSearchEntry[] {
  return entries.map(([frameworkId, title, description, href, controlCount, version, tags]) => ({
    type: 'framework',
    frameworkId,
    title,
    description,
    href,
    controlCount,
    version,
    tags,
  }));
}

function inflateUnifiedSearchEntry(entry: SerializedUnifiedSearchEntry): UnifiedSearchEntry {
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

export function loadControlSearchResources(): Promise<ControlSearchResources> {
  if (!controlSearchPromise) {
    const startedAt = now();

    controlSearchPromise = fetchJson<CompactPayload<ControlSearchPayload>>(CONTROL_SEARCH_ENDPOINT)
      .then(async (payload) => {
        const entries = await inflateInChunks(payload.entries, inflateControlSearchEntry);
        const frameworkEntries = inflateFrameworkSearchEntries(payload.frameworkEntries);
        let fuseInstance: Fuse<SearchEntry> | null = null;
        let frameworkFuseInstance: Fuse<FrameworkSearchEntry> | null = null;

        const resources: ControlSearchResources = {
          entries,
          get fuse() {
            if (!fuseInstance) {
              fuseInstance = new Fuse(
                entries,
                controlSearchFuseOptions,
                Fuse.parseIndex<SearchEntry>(restoreIndex(payload.index, payload.entries)),
              );
            }
            return fuseInstance;
          },
          frameworkEntries,
          get frameworkFuse() {
            if (!frameworkFuseInstance) {
              frameworkFuseInstance = new Fuse(
                frameworkEntries,
                frameworkSearchFuseOptions,
                Fuse.parseIndex<FrameworkSearchEntry>(payload.frameworkIndex),
              );
            }
            return frameworkFuseInstance;
          },
        };

        controlSearchWarm = true;
        trackSearchIndexLoaded({
          artifact: 'control',
          durationMs: now() - startedAt,
          entryCount: entries.length,
          frameworkEntryCount: frameworkEntries.length,
        });

        return resources;
      })
      .catch((error) => {
        controlSearchPromise = null;
        controlSearchWarm = false;

        trackSearchIndexLoadFailed({
          artifact: 'control',
          reason: error instanceof Error ? error.message : 'Unknown search index error',
          statusCode: typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
            ? error.status
            : undefined,
        });

        throw error;
      });
  }

  return controlSearchPromise;
}

export function loadUnifiedSearchResources(): Promise<UnifiedSearchResources> {
  if (!unifiedSearchPromise) {
    const startedAt = now();

    unifiedSearchPromise = fetchJson<CompactPayload<UnifiedSearchPayload>>(UNIFIED_SEARCH_ENDPOINT)
      .then(async (payload) => {
        const entries = await inflateInChunks(payload.entries, inflateUnifiedSearchEntry);
        let fuseInstance: Fuse<UnifiedSearchEntry> | null = null;

        const resources: UnifiedSearchResources = {
          entries,
          get fuse() {
            if (!fuseInstance) {
              fuseInstance = new Fuse(
                entries,
                unifiedSearchFuseOptions,
                Fuse.parseIndex<UnifiedSearchEntry>(restoreIndex(payload.index, payload.entries)),
              );
            }
            return fuseInstance;
          },
          frameworkOptions: payload.frameworkOptions,
        };

        unifiedSearchWarm = true;
        trackSearchIndexLoaded({
          artifact: 'unified',
          durationMs: now() - startedAt,
          entryCount: entries.length,
          frameworkEntryCount: payload.frameworkOptions.length,
        });

        return resources;
      })
      .catch((error) => {
        unifiedSearchPromise = null;
        unifiedSearchWarm = false;

        trackSearchIndexLoadFailed({
          artifact: 'unified',
          reason: error instanceof Error ? error.message : 'Unknown search index error',
          statusCode: typeof error === 'object' && error !== null && 'status' in error && typeof error.status === 'number'
            ? error.status
            : undefined,
        });

        throw error;
      });
  }

  return unifiedSearchPromise;
}
