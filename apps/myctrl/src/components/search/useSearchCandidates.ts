import { useMemo } from 'react';
import type Fuse from 'fuse.js';

interface SearchIndex<T> {
  entries: T[];
  fuse: Fuse<T>;
}

// Filters operate on the ranked matches. Only a new query or index needs a Fuse search.
export function useSearchCandidates<T>(resources: SearchIndex<T> | null, query: string) {
  return useMemo(() => {
    if (!resources || !query.trim()) {
      return { candidates: resources?.entries ?? [], searchTimeMs: null };
    }

    const start = performance.now();
    const matches = resources.fuse.search(query);
    const searchTimeMs = performance.now() - start;
    return { candidates: matches.map(match => match.item), searchTimeMs };
  }, [resources, query]);
}
