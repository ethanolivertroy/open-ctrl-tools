/**
 * HTTP `Accept` content negotiation for control pages and the MCP endpoint.
 */

interface MediaRange {
  type: string;
  q: number;
}

function parseAcceptHeader(acceptHeader: string): MediaRange[] {
  return acceptHeader
    .split(',')
    .map((part) => {
      const segments = part.split(';').map((s) => s.trim());
      const type = segments[0]?.toLowerCase() ?? '';
      let q = 1;
      for (const seg of segments.slice(1)) {
        const match = seg.match(/^q\s*=\s*([0-9.]+)$/i);
        if (match) {
          const parsed = Number.parseFloat(match[1]);
          if (Number.isFinite(parsed)) {
            q = Math.min(Math.max(parsed, 0), 1);
          }
        }
      }
      return { type, q };
    })
    .filter((item) => item.type.length > 0 && item.q > 0);
}

export function requestsEventStream(acceptHeader: string | null): boolean {
  return parseAcceptHeader(acceptHeader ?? '').some(({ type }) => type === 'text/event-stream');
}

/**
 * Determine whether an HTTP `Accept` header explicitly prefers Markdown over HTML.
 * Standard browser `Accept` headers (`text/html,...,*\/*;q=0.8`) never trigger Markdown.
 */
export function prefersMarkdown(acceptHeader: string | null | undefined): boolean {
  if (!acceptHeader) return false;
  const ranges = parseAcceptHeader(acceptHeader);

  let markdownQ = -1;
  let htmlQ = -1;

  for (const { type, q } of ranges) {
    if (type === 'text/markdown' || type === 'text/x-markdown') {
      markdownQ = Math.max(markdownQ, q);
    } else if (type === 'text/html' || type === 'application/xhtml+xml') {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  if (markdownQ <= 0) return false;
  if (htmlQ < 0) return true;
  return markdownQ >= htmlQ;
}

/**
 * Map a 2-segment SSR control URL `/frameworks/<framework>/<control>` to its `.md` twin.
 * Returns null for everything else (including `.md` paths, 3+ segment family/baseline routes, etc.).
 */
export function getControlMarkdownRewritePath(pathname: string): string | null {
  const clean = pathname.replace(/\/+$/, '');
  const match = clean.match(/^\/frameworks\/([^/]+)\/([^/]+)$/);
  if (!match) return null;

  const [, frameworkId, controlSlug] = match;
  if (controlSlug.includes('.')) return null;

  return `/frameworks/${frameworkId}/${controlSlug}.md`;
}
