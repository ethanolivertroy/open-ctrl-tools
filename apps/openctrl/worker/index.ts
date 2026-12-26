// The Worker in front of the static site. Astro prerenders every page and every agent-facing file;
// this adds the few things a static host cannot do:
//
//   /mcp                      remote MCP server (see ./mcp.ts)
//   /.well-known/search       Search for Agents, answered in Markdown
//   /api/v1/search            the same search as JSON
//   Accept: text/markdown     any HTML page answers with its Markdown twin
//   headers                   Link relations for discovery, CORS, and correct content types

import { runSearch, searchResponse } from '../src/lib/api';
import { markdownTwin } from '../src/lib/discovery';
import { notFoundMarkdown, searchMarkdown } from '../src/lib/documents';
import { SITE_URL } from '../src/lib/site';
import { handleMcp } from './mcp';

export interface Env {
  ASSETS: { fetch(input: Request | string | URL, init?: RequestInit): Promise<Response> };
}

const CANONICAL_HOST = new URL(SITE_URL).host;

/** Old habits and other projects' conventions: land them all on the agent guide. */
const START_ALIASES = new Set(['/start', '/start/', '/agent-guide.md', '/agents.txt', '/AGENTS.md', '/skill.md', '/SKILL.md']);

const CORS = { 'Access-Control-Allow-Origin': '*' };

const DISCOVERY_LINKS = [
  '</.well-known/api-catalog>; rel="api-catalog"',
  '</openapi.json>; rel="service-desc"; type="application/json"',
  '</agents/>; rel="service-doc"; type="text/html"',
  '</llms.txt>; rel="describedby"; type="text/plain"',
  '</start.md>; rel="help"; type="text/markdown"; title="Agent guide"',
];

function acceptQuality(accept: string, type: string): number {
  for (const part of accept.split(',')) {
    const [mediaType, ...params] = part.trim().split(';');
    if (mediaType.trim().toLowerCase() !== type) continue;
    const q = params.map((param) => param.trim()).find((param) => param.startsWith('q='));
    const value = q ? Number.parseFloat(q.slice(2)) : 1;
    return Number.isFinite(value) ? value : 1;
  }
  return 0;
}

/** True when the client asked for Markdown and does not prefer HTML over it. Browsers never do. */
export function wantsMarkdown(request: Request): boolean {
  const accept = request.headers.get('Accept') ?? '';
  const markdown = acceptQuality(accept, 'text/markdown');
  return markdown > 0 && markdown >= acceptQuality(accept, 'text/html');
}

/** Rough token count for the `x-markdown-tokens` hint: about four characters per token. */
const estimateTokens = (text: string) => String(Math.ceil(text.length / 4));

function markdownResponse(body: string, init: { status?: number; headers?: Record<string, string>; head?: boolean } = {}): Response {
  return new Response(init.head ? null : body, {
    status: init.status ?? 200,
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'x-markdown-tokens': estimateTokens(body),
      'X-Content-Type-Options': 'nosniff',
      ...CORS,
      ...init.headers,
    },
  });
}

function limitParam(value: string | null, fallback: number): number {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isFinite(parsed) ? Math.min(Math.max(parsed, 1), 50) : fallback;
}

/** GET ?q=…, or QUERY/POST with the query as a text/plain or JSON body. */
async function readQuery(request: Request, url: URL): Promise<string> {
  const fromUrl = url.searchParams.get('q') ?? url.searchParams.get('query');
  if (fromUrl !== null || request.method === 'GET' || request.method === 'HEAD') return (fromUrl ?? '').slice(0, 500);
  const body = (await request.text()).slice(0, 2000);
  if ((request.headers.get('Content-Type') ?? '').includes('json')) {
    try {
      const parsed = JSON.parse(body) as { q?: unknown; query?: unknown };
      return String(parsed.q ?? parsed.query ?? '').slice(0, 500);
    } catch {
      return '';
    }
  }
  return body.trim().slice(0, 500);
}

const SEARCH_METHODS = new Set(['GET', 'HEAD', 'POST', 'QUERY']);

const SEARCH_ALLOW = 'GET, HEAD, POST, QUERY, OPTIONS';

async function handleSearch(request: Request, url: URL, format: 'markdown' | 'json'): Promise<Response> {
  // POST with a JSON body and QUERY are not "simple" requests, so a browser on another origin asks first.
  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        ...CORS,
        Allow: SEARCH_ALLOW,
        'Access-Control-Allow-Methods': SEARCH_ALLOW,
        'Access-Control-Allow-Headers': '*',
        'Access-Control-Max-Age': '86400',
      },
    });
  }
  if (!SEARCH_METHODS.has(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { Allow: SEARCH_ALLOW, ...CORS } });
  }
  const query = await readQuery(request, url);
  const filters = {
    category: url.searchParams.get('category') ?? undefined,
    framework: url.searchParams.get('framework') ?? undefined,
    target: url.searchParams.get('target') ?? undefined,
    interface: url.searchParams.get('interface') ?? undefined,
  };
  const hits = query.trim() ? runSearch(query, { ...filters, limit: limitParam(url.searchParams.get('limit'), 10) }) : [];
  const shared = { 'Cache-Control': 'public, max-age=300', 'Accept-Query': 'text/plain, application/json' };
  if (format === 'markdown') return markdownResponse(searchMarkdown(query, hits), { headers: shared, head: request.method === 'HEAD' });
  return new Response(request.method === 'HEAD' ? null : JSON.stringify(searchResponse(query, hits), null, 2), {
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...CORS, ...shared },
  });
}

/** Content types and CORS for the agent-facing static files, which a static host would guess at. */
function decorateAsset(response: Response, pathname: string, htmlTwin: string | null): Response {
  const headers = new Headers(response.headers);
  headers.set('X-Content-Type-Options', 'nosniff');

  const open =
    pathname.endsWith('.md') ||
    pathname.endsWith('.txt') ||
    pathname.endsWith('.json') ||
    pathname.endsWith('.xml') ||
    pathname.startsWith('/.well-known/') ||
    pathname.startsWith('/api/');
  if (open) headers.set('Access-Control-Allow-Origin', '*');

  if (response.ok) {
    if (pathname.endsWith('.md')) headers.set('Content-Type', 'text/markdown; charset=utf-8');
    else if (pathname === '/.well-known/api-catalog') {
      headers.set('Content-Type', 'application/linkset+json; profile="https://www.rfc-editor.org/info/rfc9727"');
    } else if (pathname.endsWith('.tar.gz')) headers.set('Content-Type', 'application/gzip');
  }

  if (htmlTwin) {
    headers.append('Vary', 'Accept');
    headers.set('Link', [`<${htmlTwin}>; rel="alternate"; type="text/markdown"`, ...DISCOVERY_LINKS].join(', '));
    headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    headers.set('X-Frame-Options', 'DENY');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

/**
 * On any host other than the canonical one — `wrangler dev`, a workers.dev preview, a branch
 * deploy — every document would otherwise send agents to the production site. Point the links at
 * the host actually being served so a preview can be tested end to end, and keep it out of search.
 */
async function localize(response: Response, origin: string, pathname: string): Promise<Response> {
  const headers = new Headers(response.headers);
  headers.set('X-Robots-Tag', 'noindex');
  const type = headers.get('Content-Type') ?? '';
  const textual = /^(text\/|application\/([a-z.+-]*json|xml))/i.test(type);
  // Skill artifacts are published with a digest of their exact bytes; never touch them.
  if (!textual || !response.body || pathname.startsWith('/.well-known/agent-skills/')) {
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
  headers.delete('Content-Length');
  return new Response((await response.text()).replaceAll(SITE_URL, origin), { status: response.status, statusText: response.statusText, headers });
}

const isMcpPath = (pathname: string): boolean => pathname === '/mcp' || pathname === '/mcp/';

/** The inverse of `localize`, for a request body that quotes links this host handed out. */
async function canonicalize(request: Request, origin: string): Promise<Request> {
  const body = (await request.text()).replaceAll(origin, SITE_URL);
  return new Request(request.url, { method: request.method, headers: request.headers, body });
}

async function route(request: Request, env: Env, url: URL): Promise<Response> {
  const { pathname } = url;

  if (isMcpPath(pathname)) return handleMcp(request);
  if (pathname === '/.well-known/search') return handleSearch(request, url, 'markdown');
  if (pathname === '/api/v1/search') return handleSearch(request, url, 'json');

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: { ...CORS, 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': '*', 'Access-Control-Max-Age': '86400' },
    });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response('Method not allowed', { status: 405, headers: { Allow: 'GET, HEAD, OPTIONS' } });
  }

  if (START_ALIASES.has(pathname)) return Response.redirect(`${url.origin}/start.md`, 301);
  if (pathname === '/.well-known/mcp.json' || pathname === '/.well-known/mcp') {
    return Response.redirect(`${url.origin}/.well-known/mcp/server-card.json`, 302);
  }

  const head = request.method === 'HEAD';
  const twin = markdownTwin(pathname);
  const asMarkdown = wantsMarkdown(request);

  if (twin && asMarkdown) {
    const asset = await env.ASSETS.fetch(new URL(twin, url.origin));
    if (asset.ok) {
      return markdownResponse(await asset.text(), {
        head,
        headers: {
          Vary: 'Accept',
          'Content-Location': twin,
          Link: [`<${pathname}>; rel="canonical"`, ...DISCOVERY_LINKS].join(', '),
          'Cache-Control': 'public, max-age=300',
        },
      });
    }
  }

  const response = await env.ASSETS.fetch(request);

  // An agent that asked for Markdown, or for a Markdown file, should not get an HTML error page.
  if (response.status === 404 && (asMarkdown || pathname.endsWith('.md') || pathname.endsWith('.txt'))) {
    return markdownResponse(notFoundMarkdown(pathname), { status: 404, head });
  }
  if (response.status === 404 && (pathname.startsWith('/api/') || pathname.endsWith('.json'))) {
    return Response.json(
      { error: 'not_found', message: `Nothing at ${pathname}.`, guide: `${SITE_URL}/start.md`, catalog: `${SITE_URL}/api/v1/catalog.json` },
      { status: 404, headers: CORS },
    );
  }

  return decorateAsset(response, pathname, response.ok ? twin : null);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.host === `www.${CANONICAL_HOST}`) {
      url.host = CANONICAL_HOST;
      return Response.redirect(url.toString(), 301);
    }
    if (url.host === CANONICAL_HOST) return route(request, env, url);
    // A preview host shows its own origin in every link, including the URIs of MCP resources. A client
    // sends those URIs back, so turn them into the canonical ones the server registered.
    const inbound = isMcpPath(url.pathname) && request.method === 'POST' ? await canonicalize(request, url.origin) : request;
    return localize(await route(inbound, env, url), url.origin, url.pathname);
  },
};
