// Remote MCP server for the catalog. Stateless and read-only: every POST builds a fresh server,
// answers with plain JSON, and holds nothing between requests, so it needs no Durable Object, no
// session store, and no authentication.

import { McpServer, ResourceTemplate } from '@modelcontextprotocol/sdk/server/mcp.js';
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { z } from 'zod';
import { runSearch } from '../src/lib/api';
import { getPackage, markdownPath, packages } from '../src/lib/catalog';
import { SERVER_VERSION } from '../src/lib/discovery';
import { packageListItem, packageMarkdown, startMarkdown } from '../src/lib/documents';
import { matchesFilters } from '../src/lib/search';
import { CATEGORIES, CATEGORY_IDS, MCP_SERVER_NAME, SITE, SITE_URL } from '../src/lib/site';
import { GET_PACKAGE, GET_STARTED, LIST_CATALOG, SEARCH_CATALOG } from '../src/lib/tool-specs';

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const INSTRUCTIONS =
  `${SITE.name} is a catalog of open-source GRC engineering packages: cloud and identity auditors, compliance CLIs, agent skills, and demos. ` +
  'Call get_started once for the workflow and safety rules, search_catalog to find a package for a task, and get_package before proposing any command. ' +
  'Never invent flags or commands; this server only reads the catalog and runs nothing.';

const filterShape = {
  category: z.enum(CATEGORY_IDS as [string, ...string[]]).optional().describe(SEARCH_CATALOG.inputSchema.properties.category.description as string),
  framework: z.string().optional().describe(SEARCH_CATALOG.inputSchema.properties.framework.description as string),
  target: z.string().optional().describe(SEARCH_CATALOG.inputSchema.properties.target.description as string),
  interface: z.string().optional().describe(SEARCH_CATALOG.inputSchema.properties.interface.description as string),
};

const text = (value: string) => ({ content: [{ type: 'text' as const, text: value }] });
const stripFrontmatter = (markdown: string) => markdown.replace(/^---\n[\s\S]*?\n---\n\n?/, '');

function describeFilters(filters: Record<string, string | undefined>): string {
  const active = Object.entries(filters).filter(([, value]) => value);
  return active.length ? ` (${active.map(([key, value]) => `${key}: ${value}`).join(', ')})` : '';
}

function createServer(): McpServer {
  const server = new McpServer(
    { name: MCP_SERVER_NAME, title: SITE.name, version: SERVER_VERSION, websiteUrl: SITE_URL },
    { instructions: INSTRUCTIONS },
  );

  server.registerTool(
    SEARCH_CATALOG.name,
    {
      title: SEARCH_CATALOG.title,
      description: SEARCH_CATALOG.description,
      inputSchema: {
        query: z.string().describe(SEARCH_CATALOG.inputSchema.properties.query.description as string),
        ...filterShape,
        limit: z.number().int().min(1).max(50).optional().describe(SEARCH_CATALOG.inputSchema.properties.limit.description as string),
      },
      annotations: READ_ONLY,
    },
    async ({ query, limit, ...filters }) => {
      const hits = runSearch(query, { ...filters, limit: limit ?? 8 });
      if (hits.length === 0) {
        return text(
          `No package in the ${SITE.name} catalog matches "${query}"${describeFilters(filters)}. ` +
            'Open Control Tools may have nothing for this yet; say so rather than substituting an unrelated package. ' +
            'Call list_catalog to see everything.',
        );
      }
      return text(
        `${hits.length} match${hits.length === 1 ? '' : 'es'} for "${query}"${describeFilters(filters)}, best first. ` +
          'Call get_package with a slug before proposing commands.\n\n' +
          hits.map((hit) => packageListItem(hit.item)).join('\n'),
      );
    },
  );

  server.registerTool(
    LIST_CATALOG.name,
    {
      title: LIST_CATALOG.title,
      description: LIST_CATALOG.description,
      inputSchema: filterShape,
      annotations: READ_ONLY,
    },
    async (filters) => {
      const matching = packages.filter((pkg) => matchesFilters(pkg, filters));
      if (matching.length === 0) return text(`No packages match${describeFilters(filters)}. Call list_catalog with no arguments to see all ${packages.length}.`);
      const sections = CATEGORIES.map((category) => {
        const entries = matching.filter((pkg) => pkg.category === category.id);
        return entries.length ? `## ${category.title} (${entries.length})\n\n${entries.map(packageListItem).join('\n')}` : null;
      }).filter(Boolean);
      return text(`${matching.length} of ${packages.length} packages${describeFilters(filters)}.\n\n${sections.join('\n\n')}`);
    },
  );

  server.registerTool(
    GET_PACKAGE.name,
    {
      title: GET_PACKAGE.title,
      description: GET_PACKAGE.description,
      inputSchema: {
        slug: z.string().describe(GET_PACKAGE.inputSchema.properties.slug.description as string),
        include_readme: z.boolean().optional().describe(GET_PACKAGE.inputSchema.properties.include_readme.description as string),
      },
      annotations: READ_ONLY,
    },
    async ({ slug, include_readme }) => {
      const pkg = getPackage(slug);
      if (!pkg) {
        const suggestions = runSearch(slug, { limit: 5 }).map((hit) => hit.item.slug);
        return {
          ...text(
            `No package named "${slug}".` +
              (suggestions.length ? ` Did you mean: ${suggestions.join(', ')}?` : '') +
              ' Call search_catalog or list_catalog to find the right slug.',
          ),
          isError: true,
        };
      }
      return text(packageMarkdown(pkg, { frontmatter: false, readme: include_readme !== false }));
    },
  );

  server.registerTool(
    GET_STARTED.name,
    { title: GET_STARTED.title, description: GET_STARTED.description, inputSchema: {}, annotations: READ_ONLY },
    async () => text(stripFrontmatter(startMarkdown())),
  );

  server.registerResource(
    'agent-guide',
    `${SITE_URL}/start.md`,
    {
      title: `${SITE.name} agent guide`,
      description: 'How to choose, check out, and safely run a package, with the full catalog.',
      mimeType: 'text/markdown',
    },
    async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'text/markdown', text: stripFrontmatter(startMarkdown()) }] }),
  );

  server.registerResource(
    'package',
    new ResourceTemplate(`${SITE_URL}/{category}/{slug}.md`, {
      list: async () => ({
        resources: packages.map((pkg) => ({
          uri: `${SITE_URL}${markdownPath(pkg)}`,
          name: pkg.slug,
          title: pkg.title,
          description: pkg.tagline,
          mimeType: 'text/markdown',
        })),
      }),
      complete: {
        category: (value) => CATEGORY_IDS.filter((id) => id.startsWith(value)),
        slug: (value) => packages.map((pkg) => pkg.slug).filter((slug) => slug.startsWith(value)),
      },
    }),
    {
      title: 'Package page',
      description: 'One package: prerequisites, checkout, quickstart, caveats, and README.',
      mimeType: 'text/markdown',
    },
    async (uri, variables) => {
      const pkg = getPackage(String(variables.slug));
      if (!pkg || pkg.category !== String(variables.category)) throw new Error(`No package at ${uri.href}`);
      return { contents: [{ uri: uri.href, mimeType: 'text/markdown', text: packageMarkdown(pkg, { frontmatter: false }) }] };
    },
  );

  server.registerPrompt(
    'find-a-tool',
    {
      title: 'Find and run an Open Control Tools package',
      description: 'Pick the right package for a GRC task and walk through setting it up.',
      argsSchema: { task: z.string().describe('What you want to do, e.g. "audit our Okta org for FedRAMP".') },
    },
    ({ task }) => ({
      messages: [
        {
          role: 'user',
          content: {
            type: 'text',
            text:
              `I want to: ${task}\n\n` +
              `Use the ${MCP_SERVER_NAME} tools. Call get_started for the workflow and rules, then search_catalog for packages that fit, ` +
              'then get_package for the best match. Tell me which package you chose and why, what it needs from me (runtime, credentials), ' +
              'and then walk me through its quickstart one step at a time. Ask before running anything that needs credentials or changes remote state.',
          },
        },
      ],
    }),
  );

  return server;
}

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Authorization, Mcp-Session-Id, Mcp-Protocol-Version, Last-Event-ID',
  'Access-Control-Expose-Headers': 'Mcp-Session-Id, Mcp-Protocol-Version',
  'Access-Control-Max-Age': '86400',
};

function withCors(response: Response): Response {
  const headers = new Headers(response.headers);
  for (const [key, value] of Object.entries(CORS_HEADERS)) headers.set(key, value);
  headers.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function handleMcp(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  if (request.method === 'GET' || request.method === 'HEAD') {
    // A person following a link lands on the docs; an MCP client asking for a server-initiated
    // stream is told, per the spec, that this server does not offer one.
    if ((request.headers.get('Accept') ?? '').includes('text/html')) {
      return Response.redirect(`${new URL(request.url).origin}/agents/#mcp-server`, 302);
    }
  }

  if (request.method !== 'POST') {
    return withCors(
      Response.json(
        {
          jsonrpc: '2.0',
          error: { code: -32000, message: `Method not allowed. This is a stateless MCP server: POST JSON-RPC to ${SITE_URL}/mcp. Docs: ${SITE_URL}/agents/` },
          id: null,
        },
        { status: 405, headers: { Allow: 'POST, OPTIONS' } },
      ),
    );
  }

  const server = createServer();
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  try {
    await server.connect(transport);
    return withCors(await transport.handleRequest(request));
  } catch (error) {
    console.error('mcp request failed', error);
    return withCors(
      Response.json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null }, { status: 500 }),
    );
  }
}
