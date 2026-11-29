import type { APIRoute } from 'astro';
import { buildSiteExplorerCatalog } from '@/lib/compliance-explorer/site-catalog-builder';

export const prerender = true;

export const GET: APIRoute = async () => {
  const catalog = buildSiteExplorerCatalog({ includeFlagshipControls: true });
  return new Response(JSON.stringify(catalog), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'public, max-age=31536000, immutable',
    },
  });
};
