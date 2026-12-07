import { readFileSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, resolve } from 'node:path';

interface HeaderRule {
  pattern: string;
  regex: RegExp;
  headers: Array<[string, string]>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.pdf': 'application/pdf',
  '.xml': 'application/xml; charset=utf-8'
};

function compileHeaderPattern(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}

export function parseHeadersFile(content: string): HeaderRule[] {
  const rules: HeaderRule[] = [];
  let current: HeaderRule | null = null;

  for (const rawLine of content.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!/^\s/.test(rawLine)) {
      current = {
        pattern: trimmed,
        regex: compileHeaderPattern(trimmed),
        headers: []
      };
      rules.push(current);
      continue;
    }
    if (!current) continue;
    const colon = trimmed.indexOf(':');
    if (colon <= 0) continue;
    const name = trimmed.slice(0, colon).trim();
    const value = trimmed.slice(colon + 1).trim();
    if (name && value) current.headers.push([name, value]);
  }

  return rules;
}

function applyHeaders(rules: HeaderRule[], pathname: string, headers: Headers): void {
  for (const rule of rules) {
    if (!rule.regex.test(pathname)) continue;
    for (const [name, value] of rule.headers) {
      headers.set(name, value);
    }
  }
}

async function isFile(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

async function isDirectory(filePath: string): Promise<boolean> {
  try {
    return (await stat(filePath)).isDirectory();
  } catch {
    return false;
  }
}

function safeJoin(root: string, pathname: string): string | null {
  if (pathname.includes('\0') || pathname.includes('\\')) return null;
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) return null;
  const segments = decoded.split('/').filter(Boolean);
  for (const segment of segments) {
    if (segment === '.' || segment === '..') return null;
  }
  const fullPath = resolve(root, ...segments);
  const rel = relative(root, fullPath);
  if (rel.startsWith('..') || isAbsolute(rel)) return null;
  return fullPath;
}

/**
 * Serves static files from `public/` with clean URLs, custom `404.html`, and
 * full header parity with Cloudflare Workers Static Assets (`public/_headers`).
 */
export function createStaticAssetHandler(publicDir: string): (request: Request) => Promise<Response> {
  const root = resolve(publicDir);
  let headerRules: HeaderRule[] = [];
  try {
    headerRules = parseHeadersFile(readFileSync(join(root, '_headers'), 'utf8'));
  } catch {
    headerRules = [];
  }

  const notFoundPath = join(root, '404.html');

  async function serveFile(filePath: string, pathname: string, status: number, headOnly: boolean): Promise<Response> {
    const bytes = await readFile(filePath);
    const ext = extname(filePath).toLowerCase();
    const headers = new Headers();
    headers.set('content-type', MIME_TYPES[ext] ?? 'application/octet-stream');
    headers.set('content-length', String(bytes.byteLength));
    applyHeaders(headerRules, pathname, headers);
    return new Response(headOnly ? null : bytes, { status, headers });
  }

  async function serveNotFound(pathname: string, headOnly: boolean): Promise<Response> {
    if (await isFile(notFoundPath)) {
      return serveFile(notFoundPath, pathname, 404, headOnly);
    }
    const headers = new Headers({ 'content-type': 'text/plain; charset=utf-8' });
    applyHeaders(headerRules, pathname, headers);
    return new Response(headOnly ? null : 'Not found.', { status: 404, headers });
  }

  return async (request: Request): Promise<Response> => {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('Method not allowed.', {
        status: 405,
        headers: { allow: 'GET, HEAD', 'cache-control': 'no-store' }
      });
    }

    const headOnly = request.method === 'HEAD';
    const url = new URL(request.url);
    const pathname = url.pathname;

    // Never expose Cloudflare metadata files like /_headers or /_redirects.
    if (pathname === '/_headers' || pathname === '/_redirects' || pathname.includes('/_headers')) {
      return serveNotFound(pathname, headOnly);
    }

    const target = safeJoin(root, pathname);
    if (!target) return serveNotFound(pathname, headOnly);

    // Directory redirect (e.g. /admin -> /admin/) so /admin/* headers apply cleanly.
    if (!pathname.endsWith('/') && await isDirectory(target)) {
      const indexFile = join(target, 'index.html');
      if (await isFile(indexFile)) {
        const location = `${pathname}/${url.search}`;
        return new Response(null, { status: 308, headers: { location, 'cache-control': 'no-store' } });
      }
    }

    // Exact file match or directory index.html.
    if (pathname.endsWith('/')) {
      const indexFile = join(target, 'index.html');
      if (await isFile(indexFile)) {
        return serveFile(indexFile, pathname, 200, headOnly);
      }
      return serveNotFound(pathname, headOnly);
    }

    if (await isFile(target)) {
      return serveFile(target, pathname, 200, headOnly);
    }

    // Clean HTML URLs: /access -> /access.html, /confirm -> /confirm.html, etc.
    const htmlCandidate = `${target}.html`;
    if (await isFile(htmlCandidate)) {
      return serveFile(htmlCandidate, pathname, 200, headOnly);
    }

    return serveNotFound(pathname, headOnly);
  };
}
