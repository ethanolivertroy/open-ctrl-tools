import type { APIRoute } from 'astro';
import { SKILL_MD_CONTENT } from '@/lib/agent-api-doc';

export const GET: APIRoute = () => {
  return new Response(SKILL_MD_CONTENT, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
