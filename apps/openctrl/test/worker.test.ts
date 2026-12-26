import { describe, expect, it } from 'vitest';
import worker, { wantsMarkdown, type Env } from '../worker/index';

/** A stand-in for the static asset binding: a few known files, 404 for the rest. */
const files: Record<string, { body: string; type: string }> = {
  '/': { body: '<!doctype html><title>home</title>', type: 'text/html; charset=utf-8' },
  '/index.md': { body: '# Open Control Tools\n\nhome twin\n', type: 'text/markdown' },
  '/auditors/duo-audit/': { body: '<!doctype html><title>duo</title>', type: 'text/html; charset=utf-8' },
  '/auditors/duo-audit.md': { body: '# Duo Audit\n', type: 'application/octet-stream' },
  '/start.md': { body: '# guide\n', type: 'application/octet-stream' },
  '/.well-known/api-catalog': { body: '{"linkset":[]}', type: 'application/octet-stream' },
  '/.well-known/agent-skills/mesh-security.tar.gz': { body: 'gz', type: 'application/octet-stream' },
  '/api/v1/catalog.json': { body: '{}', type: 'application/json' },
};

const env: Env = {
  ASSETS: {
    async fetch(input) {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const file = files[url.pathname];
      if (!file) return new Response('<!doctype html><title>404</title>', { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      return new Response(file.body, { headers: { 'Content-Type': file.type } });
    },
  },
};

const get = (path: string, headers: Record<string, string> = {}, method = 'GET') =>
  worker.fetch(new Request(`https://openctrl.tools${path}`, { method, headers }), env);

describe('Markdown negotiation', () => {
  it('understands Accept headers', () => {
    const wants = (accept: string) => wantsMarkdown(new Request('https://openctrl.tools/', { headers: { Accept: accept } }));
    expect(wants('text/markdown')).toBe(true);
    expect(wants('text/markdown, text/html, */*')).toBe(true);
    expect(wants('text/html;q=0.9, text/markdown')).toBe(true);
    expect(wants('text/html, text/markdown;q=0.5')).toBe(false);
    expect(wants('text/markdown;q=0')).toBe(false);
    expect(wants('text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8')).toBe(false);
    expect(wants('*/*')).toBe(false);
    expect(wants('')).toBe(false);
  });

  it('answers a page URL with its Markdown twin when asked', async () => {
    const response = await get('/auditors/duo-audit/', { Accept: 'text/markdown' });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Vary')).toBe('Accept');
    expect(response.headers.get('Content-Location')).toBe('/auditors/duo-audit.md');
    expect(Number(response.headers.get('x-markdown-tokens'))).toBeGreaterThan(0);
    expect(await response.text()).toBe('# Duo Audit\n');
  });

  it('serves the home page as Markdown too', async () => {
    const response = await get('/', { Accept: 'text/markdown, text/html' });
    expect(await response.text()).toContain('home twin');
  });

  it('keeps HTML the default and advertises the twin', async () => {
    const response = await get('/', { Accept: 'text/html,application/xhtml+xml' });
    expect(response.headers.get('Content-Type')).toContain('text/html');
    expect(response.headers.get('Vary')).toContain('Accept');
    const link = response.headers.get('Link') ?? '';
    expect(link).toContain('</index.md>; rel="alternate"; type="text/markdown"');
    expect(link).toContain('</.well-known/api-catalog>; rel="api-catalog"');
    expect(link).toContain('rel="service-desc"');
    expect(link).toContain('rel="service-doc"');
    expect(link).toContain('rel="describedby"');
  });

  it('answers HEAD without a body', async () => {
    const response = await get('/', { Accept: 'text/markdown' }, 'HEAD');
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(await response.text()).toBe('');
  });
});

describe('static files', () => {
  it('fixes content types a static host guesses wrong', async () => {
    expect((await get('/start.md')).headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect((await get('/.well-known/api-catalog')).headers.get('Content-Type')).toContain('application/linkset+json');
    expect((await get('/.well-known/agent-skills/mesh-security.tar.gz')).headers.get('Content-Type')).toBe('application/gzip');
  });

  it('opens agent-facing files to cross-origin readers', async () => {
    for (const path of ['/start.md', '/api/v1/catalog.json', '/.well-known/api-catalog']) {
      expect((await get(path)).headers.get('Access-Control-Allow-Origin'), path).toBe('*');
    }
    const preflight = await get('/api/v1/catalog.json', { Origin: 'https://example.com' }, 'OPTIONS');
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Access-Control-Allow-Origin')).toBe('*');
  });

  it('answers the preflight a browser sends before a POST or QUERY search', async () => {
    for (const path of ['/.well-known/search', '/api/v1/search']) {
      const preflight = await get(
        path,
        { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
        'OPTIONS',
      );
      expect(preflight.status, path).toBe(204);
      expect(preflight.headers.get('Access-Control-Allow-Origin'), path).toBe('*');
      const allowed = preflight.headers.get('Access-Control-Allow-Methods') ?? '';
      for (const method of ['GET', 'POST', 'QUERY']) expect(allowed, path).toContain(method);
      expect(preflight.headers.get('Access-Control-Allow-Headers'), path).toBe('*');

      const posted = await worker.fetch(
        new Request(`https://openctrl.tools${path}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Origin: 'https://example.com' },
          body: JSON.stringify({ query: 'okta' }),
        }),
        env,
      );
      expect(posted.status, path).toBe(200);
      expect(posted.headers.get('Access-Control-Allow-Origin'), path).toBe('*');
    }
  });

  it('gives agents a 404 they can read', async () => {
    const markdown = await get('/tools/nope.md');
    expect(markdown.status).toBe(404);
    expect(markdown.headers.get('Content-Type')).toContain('text/markdown');
    expect(await markdown.text()).toContain('https://openctrl.tools/start.md');

    const negotiated = await get('/nope/', { Accept: 'text/markdown' });
    expect(negotiated.status).toBe(404);
    expect(negotiated.headers.get('Content-Type')).toContain('text/markdown');

    const json = await get('/api/v1/packages/nope.json');
    expect(json.status).toBe(404);
    expect(await json.json()).toMatchObject({ error: 'not_found' });

    const html = await get('/nope/', { Accept: 'text/html' });
    expect(html.status).toBe(404);
    expect(html.headers.get('Content-Type')).toContain('text/html');
    expect(html.headers.get('Link')).toBeNull();
  });

  it('redirects www and well-worn aliases', async () => {
    const www = await worker.fetch(new Request('https://www.openctrl.tools/auditors/?x=1'), env);
    expect(www.status).toBe(301);
    expect(www.headers.get('Location')).toBe('https://openctrl.tools/auditors/?x=1');
    for (const alias of ['/agent-guide.md', '/AGENTS.md', '/start']) {
      const response = await get(alias);
      expect(response.status, alias).toBe(301);
      expect(response.headers.get('Location')).toBe('https://openctrl.tools/start.md');
    }
    expect((await get('/.well-known/mcp.json')).headers.get('Location')).toBe('https://openctrl.tools/.well-known/mcp/server-card.json');
  });

  it('refuses writes', async () => {
    const response = await get('/start.md', {}, 'DELETE');
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toContain('GET');
  });
});

describe('preview hosts', () => {
  const preview = (path: string, init: RequestInit = {}) => worker.fetch(new Request(`https://openctrl-tools.example.workers.dev${path}`, init), env);

  it('point every link at the host being served', async () => {
    const search = await preview('/.well-known/search?q=okta');
    const body = await search.text();
    expect(body).toContain('https://openctrl-tools.example.workers.dev/auditors/go-go-okta-inspector.md');
    expect(body).not.toContain('https://openctrl.tools');
    expect(search.headers.get('X-Robots-Tag')).toBe('noindex');

    const api = (await (await preview('/api/v1/search?q=okta')).json()) as { results: { package: { markdownUrl: string } }[] };
    expect(api.results[0].package.markdownUrl).toMatch(/^https:\/\/openctrl-tools\.example\.workers\.dev\//);

    const mcp = await preview('/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'get_started', arguments: {} } }),
    });
    const guide = await mcp.text();
    expect(guide).toContain('https://openctrl-tools.example.workers.dev/start.md');
    expect(guide).not.toContain('https://openctrl.tools');
  });

  it('leave skill artifacts byte-identical so their digests still verify', async () => {
    const original = files['/.well-known/agent-skills/mesh-security.tar.gz'];
    files['/.well-known/agent-skills/openctrl/SKILL.md'] = { body: 'see https://openctrl.tools/start.md', type: 'text/markdown' };
    expect(await (await preview('/.well-known/agent-skills/openctrl/SKILL.md')).text()).toBe('see https://openctrl.tools/start.md');
    expect(await (await preview('/.well-known/agent-skills/mesh-security.tar.gz')).text()).toBe(original.body);
  });

  it('are the exception: the canonical host is served untouched and indexable', async () => {
    const response = await get('/.well-known/search?q=okta');
    expect(response.headers.get('X-Robots-Tag')).toBeNull();
    expect(await response.text()).toContain('https://openctrl.tools/auditors/go-go-okta-inspector.md');
  });
});

describe('search endpoints', () => {
  it('answers /.well-known/search in Markdown', async () => {
    const response = await get('/.well-known/search?q=okta+fedramp');
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('text/markdown; charset=utf-8');
    expect(response.headers.get('Accept-Query')).toBeTruthy();
    const body = await response.text();
    expect(body.startsWith('# Search results for: "okta fedramp"')).toBe(true);
    expect(body).toContain('https://openctrl.tools/auditors/go-go-okta-inspector.md');
  });

  it('accepts the query as a QUERY or POST body', async () => {
    for (const init of [
      { method: 'QUERY', headers: { 'Content-Type': 'text/plain' }, body: 'validate oscal' },
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ query: 'validate oscal' }) },
    ]) {
      const response = await worker.fetch(new Request('https://openctrl.tools/.well-known/search', init), env);
      expect(await response.text(), init.method).toContain('oscal-cli');
    }
  });

  it('says so when nothing matches or no query is given', async () => {
    expect(await (await get('/.well-known/search?q=zzzzqqq')).text()).toContain('No package in the catalog matches');
    expect(await (await get('/.well-known/search')).text()).toContain('No query given');
  });

  it('answers /api/v1/search in JSON with filters and limits', async () => {
    const response = await get('/api/v1/search?q=audit&category=auditors&limit=2');
    expect(response.headers.get('Content-Type')).toContain('application/json');
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    const body = (await response.json()) as { query: string; count: number; results: { package: { category: string; markdownUrl: string; readme?: string } }[] };
    expect(body.query).toBe('audit');
    expect(body.count).toBe(2);
    expect(body.results.every((result) => result.package.category === 'auditors')).toBe(true);
    expect(body.results[0].package.markdownUrl).toMatch(/^https:\/\/openctrl\.tools\/auditors\/.+\.md$/);
    expect(body.results[0].package.readme).toBeUndefined();
  });

  it('does not reflect line breaks from the query into the heading', async () => {
    const body = await (await get('/.well-known/search?q=okta%0A%23%20injected')).text();
    expect(body.split('\n')[0]).toBe('# Search results for: "okta # injected"');
  });
});
