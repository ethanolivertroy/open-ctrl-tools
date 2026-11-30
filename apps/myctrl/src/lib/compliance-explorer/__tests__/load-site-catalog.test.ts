import { afterEach, expect, it, vi } from 'vitest';
import { loadSiteExplorerCatalog } from '../load-site-catalog';
import { buildExplorerPageCatalog, buildSiteExplorerCatalog } from '../site-catalog-builder';

const { coreCatalog, additionalControlsJson, version } = buildExplorerPageCatalog();
const url = `/data/explorer-controls/${version}.json`;
const fullCatalog = buildSiteExplorerCatalog();

afterEach(() => vi.restoreAllMocks());

it('reconstructs the full catalog in order with one request for the additional controls', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(additionalControlsJson));
  expect(coreCatalog).toEqual(buildSiteExplorerCatalog({ includeFlagshipControls: false }));
  expect(await loadSiteExplorerCatalog(coreCatalog, url)).toEqual(fullCatalog);
  expect(request.mock.calls).toEqual([[url]]);
});

it('falls back to the full catalog if the version referenced by the page is unavailable', async () => {
  const request = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json(fullCatalog));
  expect(await loadSiteExplorerCatalog(coreCatalog, url)).toEqual(fullCatalog);
  expect(request.mock.calls).toEqual([[url], ['/data/explorer-catalog.json']]);
});
