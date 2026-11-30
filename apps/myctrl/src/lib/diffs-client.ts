import { useSyncExternalStore } from 'react';

export interface PierreDiffsReactModule {
  File: typeof import('@pierre/diffs/react').File;
  MultiFileDiff: typeof import('@pierre/diffs/react').MultiFileDiff;
}

type ModuleLoaderState =
  | { status: 'unloaded' }
  | { status: 'loading'; promise: Promise<PierreDiffsReactModule> }
  | { status: 'loaded'; module: PierreDiffsReactModule };

let loaderState: ModuleLoaderState = { status: 'unloaded' };

/**
 * Lazily load `@pierre/diffs/react` once and share the module across all
 * CodeBlock and GoodBadComparison instances.
 */
export function loadPierreDiffsReact(): Promise<PierreDiffsReactModule> {
  if (loaderState.status === 'loaded') {
    return Promise.resolve(loaderState.module);
  }
  if (loaderState.status === 'loading') {
    return loaderState.promise;
  }

  const promise = import('@pierre/diffs/react')
    .then((mod) => {
      const resolved: PierreDiffsReactModule = {
        File: mod.File,
        MultiFileDiff: mod.MultiFileDiff,
      };
      loaderState = { status: 'loaded', module: resolved };
      return resolved;
    })
    .catch((err) => {
      loaderState = { status: 'unloaded' };
      throw err;
    });

  loaderState = { status: 'loading', promise };
  return promise;
}

export function getCachedPierreDiffsReact(): PierreDiffsReactModule | null {
  return loaderState.status === 'loaded' ? loaderState.module : null;
}

// ── Shared site-theme subscription ──────────────────────────────────────────
// All Pierre client instances share ONE MutationObserver on <html data-theme>.

const themeListeners = new Set<() => void>();
let themeObserver: MutationObserver | null = null;

function subscribeToSiteTheme(listener: () => void): () => void {
  themeListeners.add(listener);
  if (themeObserver === null && typeof document !== 'undefined') {
    themeObserver = new MutationObserver(() => {
      themeListeners.forEach((notify) => notify());
    });
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    });
  }
  return () => {
    themeListeners.delete(listener);
    if (themeListeners.size === 0 && themeObserver !== null) {
      themeObserver.disconnect();
      themeObserver = null;
    }
  };
}

function getSiteTheme(): string | null {
  if (typeof document === 'undefined') return null;
  return document.documentElement.getAttribute('data-theme');
}

function getServerSiteTheme(): string | null {
  return null;
}

export function useSiteTheme(): string | null {
  return useSyncExternalStore(
    subscribeToSiteTheme,
    getSiteTheme,
    getServerSiteTheme,
  );
}
