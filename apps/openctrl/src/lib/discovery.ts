// Machine-readable discovery documents: the files crawlers, registries, and agent runtimes look for
// before they ever read a page.

import { LATEST_PROTOCOL_VERSION } from '@modelcontextprotocol/sdk/types.js';
import packageJson from '../../package.json';
import { packages, pagePath, repo } from './catalog';
import { CATEGORIES, MCP_SERVER_NAME, MCP_URL, REPO, SITE, SITE_URL } from './site';
import { MCP_TOOLS } from './tool-specs';

export const SERVER_VERSION: string = packageJson.version;

/** Paths of every HTML page, in sitemap order. */
export function htmlPaths(): string[] {
  return ['/', '/agents/', ...CATEGORIES.map((category) => `/${category.id}/`), ...packages.map(pagePath)];
}

/** Path of the Markdown twin for an HTML page path, or null when the path is not a page. */
export function markdownTwin(pathname: string): string | null {
  const clean = pathname.replace(/index\.html$/, '').replace(/\/+$/, '');
  if (clean === '') return '/index.md';
  if (clean === '/agents') return '/agents.md';
  const parts = clean.slice(1).split('/');
  if (!CATEGORIES.some((category) => category.id === parts[0])) return null;
  if (parts.length === 1) return `/${parts[0]}.md`;
  if (parts.length === 2 && packages.some((pkg) => pkg.path === `${parts[0]}/${parts[1]}`)) return `/${parts[0]}/${parts[1]}.md`;
  return null;
}

// AI crawlers named explicitly so the policy for each is unambiguous. Search and user-triggered
// fetchers decide whether these tools show up in an assistant's answer; training crawlers decide
// whether future models know them. An open-source catalog wants both.
const AI_USER_AGENTS = [
  'OAI-SearchBot',
  'ChatGPT-User',
  'GPTBot',
  'Claude-SearchBot',
  'Claude-User',
  'ClaudeBot',
  'PerplexityBot',
  'Perplexity-User',
  'Google-Extended',
  'Applebot-Extended',
  'Amazonbot',
  'CCBot',
  'Bytespider',
  'meta-externalagent',
];

export function robotsTxt(): string {
  const signal = 'Content-Signal: search=yes, ai-input=yes, ai-train=yes';
  return `# ${SITE.name} (${SITE_URL})
# Everything here is open source (${SITE.license}) and meant to be read by agents.
# Agents: start at ${SITE_URL}/start.md

User-agent: *
${signal}
Allow: /

${AI_USER_AGENTS.map((agent) => `User-agent: ${agent}`).join('\n')}
${signal}
Allow: /

Sitemap: ${SITE_URL}/sitemap.xml
Agentmap: ${SITE_URL}/.well-known/ai-catalog.json
`;
}

export function sitemapXml(): string {
  const lastmod = repo.updated ? `<lastmod>${repo.updated}</lastmod>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${htmlPaths()
  .map((path) => `  <url><loc>${SITE_URL}${path}</loc>${lastmod}</url>`)
  .join('\n')}
</urlset>
`;
}

/** MCP Server Card (SEP-1649), served at /.well-known/mcp/server-card.json. */
export function mcpServerCard() {
  return {
    protocolVersion: LATEST_PROTOCOL_VERSION,
    serverInfo: {
      name: MCP_SERVER_NAME,
      title: SITE.name,
      version: SERVER_VERSION,
    },
    description:
      'Read-only catalog of Open Control Tools: open-source GRC engineering packages (auditors, compliance CLIs, agent skills, demos) with how-to-run details for each.',
    iconUrl: `${SITE_URL}/favicon.svg`,
    documentationUrl: `${SITE_URL}/agents/`,
    transport: { type: 'streamable-http', endpoint: MCP_URL },
    endpoint: MCP_URL,
    authentication: { required: false, schemes: [] },
    capabilities: { tools: {}, resources: {}, prompts: {} },
    instructions:
      'Call get_started once for the workflow and rules, search_catalog to find a package, and get_package before proposing any command.',
    tools: MCP_TOOLS.map((tool) => ({
      name: tool.name,
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema,
    })),
    resources: ['dynamic'],
    prompts: ['dynamic'],
  };
}

/** API catalog (RFC 9727) as a linkset, served at /.well-known/api-catalog. */
export function apiCatalog() {
  return {
    linkset: [
      {
        anchor: `${SITE_URL}/api/v1/`,
        'service-desc': [{ href: `${SITE_URL}/openapi.json`, type: 'application/vnd.oai.openapi+json;version=3.1' }],
        'service-doc': [{ href: `${SITE_URL}/agents/`, type: 'text/html' }, { href: `${SITE_URL}/agents.md`, type: 'text/markdown' }],
        'service-meta': [{ href: `${SITE_URL}/.well-known/ai-catalog.json`, type: 'application/json' }],
      },
      {
        anchor: MCP_URL,
        'service-desc': [{ href: `${SITE_URL}/.well-known/mcp/server-card.json`, type: 'application/json' }],
        'service-doc': [{ href: `${SITE_URL}/agents/`, type: 'text/html' }],
      },
    ],
  };
}

/** ARD capability manifest (ai-catalog data model), served at /.well-known/ai-catalog.json. */
export function aiCatalog() {
  const urn = (namespace: string, name: string) => `urn:air:${new URL(SITE_URL).host}:${namespace}:${name}`;
  return {
    specVersion: '1.0',
    host: { displayName: SITE.name, identifier: `did:web:${new URL(SITE_URL).host}`, documentationUrl: `${SITE_URL}/agents/` },
    entries: [
      {
        identifier: urn('server', MCP_SERVER_NAME),
        displayName: `${SITE.name} MCP server`,
        description: 'Remote, read-only MCP server for searching the catalog and getting how-to-run details for a package.',
        type: 'application/mcp-server-card+json',
        url: `${SITE_URL}/.well-known/mcp/server-card.json`,
        representativeQueries: [
          'audit my Okta tenant against FedRAMP',
          'which open source tool checks GitHub org settings for SOC 2',
          'validate and convert an OSCAL document',
          'look up a NIST CMVP validated cryptographic module',
        ],
      },
      {
        identifier: urn('skills', 'index'),
        displayName: `${SITE.name} agent skills`,
        description: 'Agent Skills for eMASS, NIST lookups, service mesh and IaC scanning, Drata, CISA KEV, and the openctrl catalog skill.',
        type: 'application/agent-skills+json',
        url: `${SITE_URL}/.well-known/agent-skills/index.json`,
        representativeQueries: [
          'install a skill for querying eMASS with emasser',
          'scan terraform for misconfigurations mapped to NIST 800-53',
          'analyze an Istio mesh config for security issues',
        ],
      },
      {
        identifier: urn('api', 'catalog'),
        displayName: `${SITE.name} catalog API`,
        description: 'Static JSON catalog plus a search endpoint. No authentication.',
        type: 'application/vnd.oai.openapi+json;version=3.1',
        url: `${SITE_URL}/openapi.json`,
        representativeQueries: ['list open source compliance auditors', 'search GRC tools by framework and target system'],
      },
      {
        identifier: urn('guide', 'start'),
        displayName: `${SITE.name} agent guide`,
        description: 'Markdown guide an agent reads to help a person choose, install, and run a package.',
        type: 'text/markdown',
        url: `${SITE_URL}/start.md`,
        representativeQueries: ['how do I use open control tools', 'run a compliance audit tool with my coding agent'],
      },
    ],
  };
}

// --- OpenAPI -----------------------------------------------------------------------------------------

const stringArray = { type: 'array', items: { type: 'string' } };

export function openApi() {
  const packageSummary = {
    type: 'object',
    required: ['slug', 'category', 'path', 'title', 'tagline', 'summary', 'url', 'markdownUrl', 'jsonUrl', 'sourceUrl'],
    properties: {
      slug: { type: 'string', examples: ['go-go-okta-inspector'] },
      category: { type: 'string', enum: CATEGORIES.map((category) => category.id) },
      path: { type: 'string', description: 'Repository-relative path, `<category>/<slug>`.' },
      title: { type: 'string' },
      tagline: { type: 'string' },
      summary: { type: 'string' },
      stack: stringArray,
      useWhen: { type: ['string', 'null'], description: 'One sentence saying when this package is the right choice.' },
      frameworks: stringArray,
      targets: { ...stringArray, description: 'Systems the package inspects or operates on.' },
      interfaces: stringArray,
      requires: stringArray,
      env: {
        type: 'array',
        items: { type: 'object', properties: { name: { type: 'string' }, purpose: { type: 'string' } } },
      },
      readOnly: {
        type: ['boolean', 'null'],
        description: 'true: only reads from its target system. false: can change remote state. null: not applicable or not stated.',
      },
      quickstart: {
        type: 'array',
        description: 'Steps copied verbatim from the package README, run from the package directory.',
        items: {
          type: 'object',
          properties: { label: { type: 'string' }, lang: { type: 'string' }, code: { type: 'string' } },
        },
      },
      outputs: { type: ['string', 'null'] },
      mcp: { type: ['string', 'null'], description: 'How the package exposes an MCP server, if it does.' },
      links: { type: 'array', items: { type: 'object', properties: { label: { type: 'string' }, url: { type: 'string' } } } },
      notes: { type: ['string', 'null'], description: 'Caveats to read before running the package.' },
      supersededBy: { type: ['string', 'null'], description: 'Slug of the package that replaces this one, if any.' },
      companionOf: { type: ['string', 'null'], description: 'Slug of the package this one is an add-on for, if any.' },
      checkoutWith: { type: 'array', items: { type: 'string' }, description: 'Other repository directories the package needs checked out beside it; "*" means the whole repository. Already reflected in `checkout`.' },
      skills: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: 'string' },
            description: { type: 'string' },
            path: { type: 'string' },
            type: { type: 'string', enum: ['skill-md', 'archive'] },
            url: { type: 'string' },
          },
        },
      },
      url: { type: 'string', format: 'uri' },
      markdownUrl: { type: 'string', format: 'uri' },
      jsonUrl: { type: 'string', format: 'uri' },
      sourceUrl: { type: 'string', format: 'uri' },
    },
  };

  const filterParameters = [
    { name: 'category', in: 'query', schema: { type: 'string', enum: CATEGORIES.map((category) => category.id) } },
    { name: 'framework', in: 'query', schema: { type: 'string' }, example: 'FedRAMP' },
    { name: 'target', in: 'query', schema: { type: 'string' }, example: 'Okta' },
    { name: 'interface', in: 'query', schema: { type: 'string' }, example: 'cli' },
    { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 10 } },
  ];

  return {
    openapi: '3.1.0',
    info: {
      title: `${SITE.name} catalog API`,
      version: SERVER_VERSION,
      summary: 'Read-only catalog of open-source GRC engineering packages.',
      description: `Public, unauthenticated, CORS-enabled. The catalog and package documents are static files regenerated on every deploy; search is computed at the edge. Agent guide: ${SITE_URL}/start.md`,
      license: { name: SITE.license, identifier: SITE.license },
      contact: { name: SITE.name, url: REPO.url },
    },
    servers: [{ url: SITE_URL }],
    externalDocs: { description: 'For agents', url: `${SITE_URL}/agents/` },
    paths: {
      '/api/v1/catalog.json': {
        get: {
          operationId: 'getCatalog',
          summary: 'The whole catalog',
          description: 'Every package without its README, plus categories, facets, and skills.',
          responses: {
            '200': { description: 'Catalog', content: { 'application/json': { schema: { $ref: '#/components/schemas/Catalog' } } } },
          },
        },
      },
      '/api/v1/packages/{slug}.json': {
        get: {
          operationId: 'getPackage',
          summary: 'One package, including its README',
          parameters: [{ name: 'slug', in: 'path', required: true, schema: { type: 'string' }, example: 'oscal-cli' }],
          responses: {
            '200': { description: 'Package', content: { 'application/json': { schema: { $ref: '#/components/schemas/Package' } } } },
            '404': { description: 'No such package' },
          },
        },
      },
      '/api/v1/search': {
        get: {
          operationId: 'searchCatalog',
          summary: 'Search the catalog',
          parameters: [
            { name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'okta fedramp' },
            ...filterParameters,
          ],
          responses: {
            '200': {
              description: 'Ranked matches',
              content: { 'application/json': { schema: { $ref: '#/components/schemas/SearchResponse' } } },
            },
          },
        },
      },
      '/.well-known/search': {
        get: {
          operationId: 'searchCatalogMarkdown',
          summary: 'Search the catalog, answered in Markdown',
          parameters: [{ name: 'q', in: 'query', required: true, schema: { type: 'string' }, example: 'github soc 2' }],
          responses: { '200': { description: 'Markdown list of matches', content: { 'text/markdown': { schema: { type: 'string' } } } } },
        },
      },
    },
    components: {
      schemas: {
        PackageSummary: packageSummary,
        Package: {
          allOf: [
            { $ref: '#/components/schemas/PackageSummary' },
            {
              type: 'object',
              required: ['readme', 'checkout', 'prompt'],
              properties: {
                readme: { type: 'string', description: 'The package README as Markdown, with relative links made absolute.' },
                checkout: { type: 'string', description: 'Shell commands for a sparse checkout of just this package.' },
                prompt: { type: 'string', description: 'A prompt a person can paste into an agent to set this package up.' },
              },
            },
          ],
        },
        Catalog: {
          type: 'object',
          required: ['name', 'url', 'count', 'packages'],
          properties: {
            name: { type: 'string' },
            url: { type: 'string', format: 'uri' },
            guide: { type: 'string', format: 'uri', description: 'The agent guide.' },
            repository: { type: 'object' },
            count: { type: 'integer' },
            categories: { type: 'array', items: { type: 'object' } },
            facets: { type: 'object', description: 'Framework, target, and interface tags with package counts.' },
            packages: { type: 'array', items: { $ref: '#/components/schemas/PackageSummary' } },
            skills: { type: 'array', items: { type: 'object' } },
          },
        },
        SearchResponse: {
          type: 'object',
          required: ['query', 'count', 'results'],
          properties: {
            query: { type: 'string' },
            count: { type: 'integer' },
            results: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  score: { type: 'number' },
                  matched: stringArray,
                  package: { $ref: '#/components/schemas/PackageSummary' },
                },
              },
            },
          },
        },
      },
    },
  };
}
