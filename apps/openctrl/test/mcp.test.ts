import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { packages } from '../src/lib/catalog';
import { MCP_TOOLS } from '../src/lib/tool-specs';
import worker, { type Env } from '../worker/index';

const env: Env = { ASSETS: { fetch: async () => new Response('not found', { status: 404 }) } };

/** Route the official MCP client straight into the Worker's fetch handler: no network, real protocol. */
const workerFetch: typeof fetch = (input, init) => worker.fetch(new Request(input as RequestInfo, init), env);

const textOf = (result: unknown) => ((result as { content: { type: string; text: string }[] }).content[0]?.text ?? '');
const resourceText = (result: unknown) => String((result as { contents: { text?: string }[] }).contents[0]?.text ?? '');

describe('MCP server on a preview host', () => {
  const origin = 'https://openctrl-tools.example.workers.dev';
  const client = new Client({ name: 'openctrl-tests', version: '0.0.0' });

  beforeAll(async () => {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${origin}/mcp`), { fetch: workerFetch }));
  });
  afterAll(() => client.close());

  it('reads back the resource URIs it advertises', async () => {
    const { resources } = await client.listResources();
    expect(resources.length).toBe(packages.length + 1);
    for (const resource of resources) expect(resource.uri.startsWith(`${origin}/`), resource.uri).toBe(true);

    const guide = await client.readResource({ uri: `${origin}/start.md` });
    expect(guide.contents[0].uri).toBe(`${origin}/start.md`);
    expect(resourceText(guide)).toContain('# Open Control Tools');
    expect(resourceText(guide)).not.toContain('https://openctrl.tools');

    const { resourceTemplates } = await client.listResourceTemplates();
    expect(resourceTemplates[0].uriTemplate.startsWith(`${origin}/`)).toBe(true);
    const page = await client.readResource({ uri: `${origin}/auditors/duo-audit.md` });
    expect(resourceText(page)).toContain('duo-audit');
  });
});

describe('MCP server at /mcp', () => {
  const client = new Client({ name: 'openctrl-tests', version: '0.0.0' });

  beforeAll(async () => {
    await client.connect(new StreamableHTTPClientTransport(new URL('https://openctrl.tools/mcp'), { fetch: workerFetch }));
  });
  afterAll(() => client.close());

  it('introduces itself', () => {
    expect(client.getServerVersion()).toMatchObject({ name: 'openctrl', title: 'Open Control Tools' });
    expect(client.getInstructions()).toContain('get_started');
    expect(client.getServerCapabilities()).toHaveProperty('tools');
  });

  it('lists the documented tools, all read-only', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(MCP_TOOLS.map((tool) => tool.name));
    for (const tool of tools) {
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.description, tool.name).toBe(MCP_TOOLS.find((spec) => spec.name === tool.name)!.description);
    }
    // The schema an MCP client sees must offer the same arguments the docs and WebMCP tools describe.
    for (const spec of MCP_TOOLS) {
      const live = tools.find((tool) => tool.name === spec.name)!;
      expect(Object.keys(live.inputSchema.properties ?? {}).sort(), spec.name).toEqual(Object.keys(spec.inputSchema.properties).sort());
      expect([...(live.inputSchema.required ?? [])].sort(), spec.name).toEqual([...(spec.inputSchema.required ?? [])].sort());
    }
  });

  it('search_catalog ranks the right package first', async () => {
    const result = await client.callTool({ name: 'search_catalog', arguments: { query: 'audit okta for fedramp', limit: 3 } });
    const text = textOf(result);
    expect(text.indexOf('go-go-okta-inspector')).toBeGreaterThan(-1);
    expect(text.indexOf('go-go-okta-inspector')).toBeLessThan(text.indexOf('okta-inspector-py'));
    expect(text).toContain('Call get_package');
  });

  it('search_catalog admits when the catalog has nothing', async () => {
    const result = await client.callTool({ name: 'search_catalog', arguments: { query: 'zzzzqqq' } });
    expect(textOf(result)).toContain('No package');
    expect(result.isError).toBeFalsy();
  });

  it('list_catalog returns everything, or a filtered slice', async () => {
    const all = textOf(await client.callTool({ name: 'list_catalog', arguments: {} }));
    for (const pkg of packages) expect(all).toContain(`[${pkg.slug}]`);
    const auditors = textOf(await client.callTool({ name: 'list_catalog', arguments: { category: 'auditors' } }));
    expect(auditors).toContain('duo-audit');
    expect(auditors).not.toContain('oscal-cli');
  });

  it('get_package returns the brief and README, or just the brief', async () => {
    const full = textOf(await client.callTool({ name: 'get_package', arguments: { slug: 'oscal-cli' } }));
    expect(full).toContain('git sparse-checkout set tools/oscal-cli');
    expect(full).toContain('The package README follows');
    const brief = textOf(await client.callTool({ name: 'get_package', arguments: { slug: 'oscal-cli', include_readme: false } }));
    expect(brief).toContain('## Quickstart');
    expect(brief).not.toContain('The package README follows');
    expect(brief.length).toBeLessThan(full.length);
  });

  it('get_package suggests slugs for a near miss', async () => {
    const result = await client.callTool({ name: 'get_package', arguments: { slug: 'okta' } });
    expect(result.isError).toBe(true);
    expect(textOf(result)).toContain('go-go-okta-inspector');
  });

  it('rejects arguments outside the schema', async () => {
    const result = await client.callTool({ name: 'search_catalog', arguments: { query: 'okta', category: 'nonsense' } });
    expect(result.isError).toBe(true);
  });

  it('get_started returns the agent guide', async () => {
    const guide = textOf(await client.callTool({ name: 'get_started', arguments: {} }));
    expect(guide.startsWith('# Open Control Tools — agent guide')).toBe(true);
    expect(guide).toContain('## Rules');
  });

  it('exposes the guide and package pages as resources', async () => {
    const { resources } = await client.listResources();
    expect(resources.length).toBe(packages.length + 1);
    const guide = await client.readResource({ uri: 'https://openctrl.tools/start.md' });
    expect((guide.contents[0] as { text: string }).text).toContain('## How to help');
    const page = await client.readResource({ uri: 'https://openctrl.tools/auditors/duo-audit.md' });
    expect((page.contents[0] as { text: string }).text).toContain('# Duo Audit');
    await expect(client.readResource({ uri: 'https://openctrl.tools/tools/duo-audit.md' })).rejects.toThrow();
  });

  it('offers a prompt that starts the workflow', async () => {
    const { prompts } = await client.listPrompts();
    expect(prompts.map((prompt) => prompt.name)).toEqual(['find-a-tool']);
    const prompt = await client.getPrompt({ name: 'find-a-tool', arguments: { task: 'audit our Slack workspace' } });
    expect((prompt.messages[0].content as { text: string }).text).toContain('audit our Slack workspace');
  });
});

describe('MCP transport edges', () => {
  const call = (init: RequestInit) => worker.fetch(new Request('https://openctrl.tools/mcp', init), env);

  it('tells stream-seeking clients this server is POST-only', async () => {
    const response = await call({ method: 'GET', headers: { Accept: 'text/event-stream' } });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toContain('POST');
  });

  it('sends a person who opens the URL in a browser to the docs', async () => {
    const response = await call({ method: 'GET', headers: { Accept: 'text/html' } });
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('https://openctrl.tools/agents/#mcp-server');
  });

  it('answers CORS preflight for browser-based clients', async () => {
    const response = await call({ method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST' } });
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('Access-Control-Allow-Headers')).toContain('Mcp-Protocol-Version');
  });

  it('works for a bare JSON-RPC call with no prior initialize, as stateless clients do', async () => {
    const response = await call({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toContain('application/json');
    const body = (await response.json()) as { result: { tools: unknown[] } };
    expect(body.result.tools).toHaveLength(MCP_TOOLS.length);
  });

  it('returns a JSON-RPC error for malformed input', async () => {
    const response = await call({
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' },
      body: '{not json',
    });
    expect(response.status).toBe(400);
    expect(((await response.json()) as { error: { code: number } }).error.code).toBe(-32700);
  });
});
