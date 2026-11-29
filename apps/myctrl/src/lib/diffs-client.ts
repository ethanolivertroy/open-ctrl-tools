import { useSyncExternalStore } from 'react';

export interface PierreDiffsReactModule {
  File: typeof import('@pierre/diffs/react').File;
  MultiFileDiff: typeof import('@pierre/diffs/react').MultiFileDiff;
}

let cachedModule: PierreDiffsReactModule | null = null;
let loadModulePromise: Promise<PierreDiffsReactModule> | null = null;

/**
 * Lazily load `@pierre/diffs/react` once and share the module across all
 * CodeBlock and GoodBadComparison instances.
 */
export function loadPierreDiffsReact(): Promise<PierreDiffsReactModule> {
  if (cachedModule) {
    return Promise.resolve(cachedModule);
  }
  loadModulePromise ??= import('@pierre/diffs/react')
    .then((mod) => {
      cachedModule = {
        File: mod.File,
        MultiFileDiff: mod.MultiFileDiff,
      };
      return cachedModule;
    })
    .catch((err) => {
      loadModulePromise = null;
      throw err;
    });
  return loadModulePromise;
}

export function getCachedPierreDiffsReact(): PierreDiffsReactModule | null {
  return cachedModule;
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
