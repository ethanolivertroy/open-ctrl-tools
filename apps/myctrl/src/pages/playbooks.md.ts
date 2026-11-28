import type { APIRoute } from 'astro';
import { renderPlaybooksMarkdown } from '@/lib/markdown-renderer';

export const GET: APIRoute = () => {
  const body = renderPlaybooksMarkdown();
  return new Response(body, {
    headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
  });
};
