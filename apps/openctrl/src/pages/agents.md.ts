import type { APIRoute } from 'astro';
import { agentsMarkdown } from '../lib/documents';

export const GET: APIRoute = () =>
  new Response(agentsMarkdown(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
