import Fuse from 'fuse.js';
import {
  generateAllSearchIndex,
  generateFrameworkSearchIndex,
} from '@/data/controls';
import { generateUnifiedSearchIndex } from '@/data/unified-search';
import type {
  FrameworkSearchEntry,
  SearchEntry,
  UnifiedSearchEntry,
} from '@/data/types';
import { FRAMEWORK_LABELS } from '@/lib/search-constants';
import {
  CONTROL_SEARCH_FUSE_KEYS,
  FRAMEWORK_SEARCH_FUSE_KEYS,
  UNIFIED_SEARCH_FUSE_KEYS,
} from './fuse-config';

export interface SerializedFuseIndex {
  keys: ReadonlyArray<string>;
  records: unknown[];
}

export interface FrameworkOption {
  id: string;
  label: string;
}

export type SerializedControlSearchEntry = [
  id: string,
  title: string,
  family: string,
  description: string,
  frameworkId: string,
  href: string,
  baselines: string[],
];

export type SerializedFrameworkSearchEntry = [
  frameworkId: string,
  title: string,
  description: string,
  href: string,
  controlCount: number,
  version: string,
  tags: string[],
];

export type SerializedUnifiedSearchEntry =
  | [
      type: 'control',
      id: string,
      title: string,
      description: string,
      family: string,
      frameworkId: string,
      href: string,
      baselines: string[],
    ]
  | [
      type: 'framework',
      frameworkId: string,
      title: string,
      description: string,
      href: string,
      controlCount: number,
      version: string,
      tags: string[],
    ]
  | [
      type: 'guide',
      title: string,
      description: string,
      href: string,
      category: string,
      vendor: string | null,
      tags: string[],
    ]
  | [
      type: 'crosswalk',
      title: string,
      description: string,
      href: string,
      fromFramework: string,
      toFramework: string,
      tags: string[],
    ]
  | [
      type: 'page',
      title: string,
      description: string,
      href: string,
      tags: string[],
    ];

export interface ControlSearchPayload {
  entries: SerializedControlSearchEntry[];
  index: SerializedFuseIndex;
  frameworkEntries: SerializedFrameworkSearchEntry[];
  frameworkIndex: SerializedFuseIndex;
}

export interface UnifiedSearchPayload {
  entries: SerializedUnifiedSearchEntry[];
  index: SerializedFuseIndex;
  frameworkOptions: FrameworkOption[];
}

function stripControlTitlePrefix(id: string, title: string): string {
  const prefix = `${id}: `;
  return title.startsWith(prefix) ? title.slice(prefix.length) : title;
}

function normalizeControlSearchEntry(entry: SearchEntry): SearchEntry {
  return {
    ...entry,
    title: stripControlTitlePrefix(entry.id, entry.title),
  };
}

function normalizeUnifiedSearchEntry(entry: UnifiedSearchEntry): UnifiedSearchEntry {
  if (entry.type !== 'control') return entry;

  return {
    ...entry,
    title: stripControlTitlePrefix(entry.id, entry.title),
  };
}

function serializeControlSearchEntry(entry: SearchEntry): SerializedControlSearchEntry {
  return [
    entry.id,
    entry.title,
    entry.family,
    entry.description,
    entry.frameworkId,
    entry.href,
    entry.baselines,
  ];
}

function serializeFrameworkSearchEntry(entry: FrameworkSearchEntry): SerializedFrameworkSearchEntry {
  return [
    entry.frameworkId,
    entry.title,
    entry.description,
    entry.href,
    entry.controlCount,
    entry.version,
    entry.tags,
  ];
}

function serializeUnifiedSearchEntry(entry: UnifiedSearchEntry): SerializedUnifiedSearchEntry {
  switch (entry.type) {
    case 'control':
      return [
        'control',
        entry.id,
        entry.title,
        entry.description,
        entry.family,
        entry.frameworkId,
        entry.href,
        entry.baselines,
      ];
    case 'framework':
      return [
        'framework',
        entry.frameworkId,
        entry.title,
        entry.description,
        entry.href,
        entry.controlCount,
        entry.version,
        entry.tags,
      ];
    case 'guide':
      return [
        'guide',
        entry.title,
        entry.description,
        entry.href,
        entry.category,
        entry.vendor ?? null,
        entry.tags,
      ];
    case 'crosswalk':
      return [
        'crosswalk',
        entry.title,
        entry.description,
        entry.href,
        entry.fromFramework,
        entry.toFramework,
        entry.tags,
      ];
    case 'page':
      return [
        'page',
        entry.title,
        entry.description,
        entry.href,
        entry.tags,
      ];
  }
}

export function buildControlSearchPayload(): ControlSearchPayload {
  const entries = generateAllSearchIndex().map(normalizeControlSearchEntry);
  const frameworkEntries = generateFrameworkSearchIndex();

  return {
    entries: entries.map(serializeControlSearchEntry),
    index: Fuse.createIndex<SearchEntry>(
      [...CONTROL_SEARCH_FUSE_KEYS],
      entries,
    ).toJSON() as SerializedFuseIndex,
    frameworkEntries: frameworkEntries.map(serializeFrameworkSearchEntry),
    frameworkIndex: Fuse.createIndex<FrameworkSearchEntry>(
      [...FRAMEWORK_SEARCH_FUSE_KEYS],
      frameworkEntries,
    ).toJSON() as SerializedFuseIndex,
  };
}

export function buildUnifiedSearchPayload(): UnifiedSearchPayload {
  const entries = generateUnifiedSearchIndex().map(normalizeUnifiedSearchEntry);
  const frameworkOptionsMap = new Map<string, string>();

  for (const entry of entries) {
    if (entry.type === 'control' && entry.frameworkId) {
      if (!frameworkOptionsMap.has(entry.frameworkId)) {
        frameworkOptionsMap.set(
          entry.frameworkId,
          FRAMEWORK_LABELS[entry.frameworkId] || entry.frameworkId,
        );
      }
    }
  }

  return {
    entries: entries.map(serializeUnifiedSearchEntry),
    index: Fuse.createIndex<UnifiedSearchEntry>(
      [...UNIFIED_SEARCH_FUSE_KEYS],
      entries,
    ).toJSON() as SerializedFuseIndex,
    frameworkOptions: Array.from(frameworkOptionsMap.entries())
      .map(([id, label]) => ({ id, label }))
      .sort((a, b) => a.label.localeCompare(b.label)),
  };
}
