import type { APIRoute } from 'astro';
import { startMarkdown } from '../lib/documents';

export const GET: APIRoute = () =>
  new Response(startMarkdown(), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
