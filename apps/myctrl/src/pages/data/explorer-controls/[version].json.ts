import type { APIRoute } from 'astro';
import { buildExplorerPageCatalog } from '@/lib/compliance-explorer/site-catalog-builder';

export const prerender = true;

export function getStaticPaths() {
  const { version, additionalControlsJson } = buildExplorerPageCatalog();
  return [{ params: { version }, props: { additionalControlsJson } }];
}

export const GET: APIRoute<{ additionalControlsJson: string }> = ({ props }) =>
  new Response(props.additionalControlsJson, {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
