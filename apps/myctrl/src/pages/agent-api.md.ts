import type { APIRoute } from 'astro';
import { AGENT_API_MARKDOC_SOURCE } from '@/lib/agent-api-doc';
import { markdocToPlainMarkdown } from '@/lib/markdoc';

export const GET: APIRoute = () => {
  const body = markdocToPlainMarkdown(AGENT_API_MARKDOC_SOURCE);
  return new Response(body, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
