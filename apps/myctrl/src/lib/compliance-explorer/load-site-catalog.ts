import type { SiteExplorerCatalog } from './types';

export async function loadSiteExplorerCatalog(
  core?: SiteExplorerCatalog,
  additionalControlsUrl?: string,
): Promise<SiteExplorerCatalog | null> {
  if (core && additionalControlsUrl) {
    try {
      const response = await fetch(additionalControlsUrl);
      if (response.ok) {
        const controls: SiteExplorerCatalog['controls'] = await response.json();
        return { ...core, controls: [...core.controls, ...controls] };
      }
    } catch {
      // A previously cached full catalog can still be available offline.
    }
  }

  const response = await fetch('/data/explorer-catalog.json');
  return response.ok ? response.json() : null;
}
