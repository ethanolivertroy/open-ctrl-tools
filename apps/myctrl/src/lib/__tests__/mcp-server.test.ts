import { describe, expect, it } from 'vitest';
import { GET, OPTIONS } from '@/pages/mcp';
import {
  handleMcpRequest,
  MCP_PROTOCOL_VERSION,
  type McpDataLoader,
} from '../mcp-handler';

const stubLoader: McpDataLoader = {
  getManifest: async () => ({
    generatedAt: '2026-11-29T00:00:00Z',
    loadedCount: 1,
    totalLoadedControls: 1,
    loadedIds: ['nist-800-53-r5'],
    frameworks: [
      {
        id: 'nist-800-53-r5',
        name: 'NIST SP 800-53 Rev. 5',
        version: '5.1.1',
        description: 'Security and Privacy Controls',
        type: 'framework',
        basePath: '/frameworks',
        loaded: true,
        controlCount: 1,
        familyLabel: 'Family',
        itemLabel: 'controls',
        tags: ['US Federal', 'Public Domain'],
        license: 'public-domain',
        officialUrl: 'https://csrc.nist.gov',
        families: [{ code: 'AC', name: 'Access Control', count: 1 }],
        crosswalkTargets: ['fedramp-rev5'],
      },
      {
        id: 'iso-27001-2022',
        name: 'ISO/IEC 27001:2022',
        version: '2022',
        description: 'Information Security Management',
        type: 'framework',
        basePath: '/frameworks',
        loaded: false,
        controlCount: 0,
        familyLabel: 'Clause',
        itemLabel: 'controls',
        tags: ['International'],
        license: 'proprietary',
        officialUrl: 'https://www.iso.org/standard/27001',
        families: [],
        crosswalkTargets: ['nist-csf-v2'],
      },
    ],
  }),
  getDataset: async () => ({
    id: 'nist-800-53-r5',
    basePath: '/frameworks',
    families: { AC: 'Access Control' },
    config: {
      id: 'nist-800-53-r5',
      name: 'NIST SP 800-53 Rev. 5',
      version: '5.1.1',
      description: 'Security and Privacy Controls',
      type: 'framework',
      license: 'public-domain',
      familyLabel: 'Family',
      itemLabel: 'controls',
      dataFile: 'nist-800-53-r5.json',
      urlPrefix: '/frameworks/nist-800-53-r5',
    } as never,
    controls: [
      {
        control_id: 'AC-2',
        title: 'Account Management',
        family: 'AC',
        description: 'Manage system accounts.',
        baseline_low: true,
        baseline_moderate: true,
        baseline_high: true,
        url: '/frameworks/nist-800-53-r5/ac-2',
      } as never,
    ],
  }),
  getCrosswalk: async () => ({
    pairs: [['nist-800-53-r5', 'fedramp-rev5', { 'AC-2': ['AC-2'] }, { 'AC-2': ['AC-2'] }]],
    bridge: [],
  }),
  getSearch: async () => ({
    entries: [
      [
        'AC-2',
        'Account Management',
        'AC',
        'Manage system accounts.',
        'nist-800-53-r5',
        '/frameworks/nist-800-53-r5/ac-2',
        ['Low', 'Moderate', 'High'],
      ],
    ],
    frameworkEntries: [],
  }),
};

describe('mcp-handler', () => {
  it('handles initialize and tools/list', async () => {
    const init = await handleMcpRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, stubLoader);
    expect(init?.error).toBeUndefined();
    expect(init?.result).toMatchObject({
      protocolVersion: MCP_PROTOCOL_VERSION,
      serverInfo: { name: 'myctrl-tools', title: 'My Ctrl Tools' },
    });

    const list = await handleMcpRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, stubLoader);
    const tools = (list?.result as { tools: Array<{ name: string }> }).tools;
    expect(tools.map((t) => t.name)).toEqual([
      'list_frameworks',
      'get_control',
      'get_crosswalk',
      'search_controls',
    ]);
  });

  it('executes get_control, get_crosswalk, search_controls, and external-only safe response', async () => {
    const res = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'get_control', arguments: { framework_id: 'nist-800-53-r5', control_id: 'ac-2' } },
      },
      stubLoader,
    );
    const text = ((res?.result as { content: Array<{ text: string }> }).content[0] ?? {}).text;
    expect(text).toContain('# AC-2 — Account Management');
    expect(text).toContain('FedRAMP Rev 5');

    const ext = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: { name: 'get_control', arguments: { framework_id: 'iso-27001-2022', control_id: 'A.5.1' } },
      },
      stubLoader,
    );
    const extText = ((ext?.result as { content: Array<{ text: string }> }).content[0] ?? {}).text;
    expect(extText).toContain('external-only standard');
    expect(extText).toContain('https://www.iso.org/standard/82875.html');

    const search = await handleMcpRequest(
      {
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'search_controls', arguments: { query: 'Account' } },
      },
      stubLoader,
    );
    const searchText = ((search?.result as { content: Array<{ text: string }> }).content[0] ?? {}).text;
    expect(searchText).toContain('AC-2');
    expect(searchText).toContain('/frameworks/nist-800-53-r5/ac-2.md');
  });

  it('returns null for notifications/initialized without id', async () => {
    const res = await handleMcpRequest(
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      stubLoader,
    );
    expect(res).toBeNull();
  });
});

describe('/mcp HTTP transport', () => {
  function context(init: RequestInit) {
    return { request: new Request('https://myctrl.tools/mcp', init) } as Parameters<typeof GET>[0];
  }

  it('declines the optional event stream that remote clients open after initialization', async () => {
    const response = await GET(context({ headers: { Accept: 'text/event-stream' } }));
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toContain('POST');
    expect(response.headers.get('Vary')).toContain('Accept');
  });

  it.each(['*/*', 'application/json', 'application/json, text/event-stream;q=0'])(
    'serves the discovery document for Accept: %s',
    async (accept) => {
      const response = await GET(context({ headers: { Accept: accept } }));
      expect(response.status).toBe(200);
      expect(response.headers.get('Vary')).toContain('Accept');
      expect(await response.json()).toMatchObject({
        title: 'My Ctrl Tools',
        transport: 'streamable-http',
        readOnly: true,
      });
    },
  );

  it('allows browser clients to send the negotiated MCP protocol version', async () => {
    const response = await OPTIONS(context({
      method: 'OPTIONS',
      headers: { 'Access-Control-Request-Headers': 'content-type, mcp-protocol-version' },
    }));
    expect(response.status).toBe(204);
    expect(response.headers.get('Access-Control-Allow-Headers')?.toLowerCase()).toContain('mcp-protocol-version');
  });
});
