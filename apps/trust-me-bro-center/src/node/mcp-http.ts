import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { resolveAdmin } from '../app';
import { createTrustCenterMcpServer } from '../mcp-server';
import type { AppServices } from '../services';

/**
 * Stateless Streamable HTTP MCP handler for Node.js / container deployments.
 * Authenticates every request with the same admin auth pipeline as the Worker
 * (Bearer `ADMIN_TOKEN`, Cloudflare Access, or trusted proxy header).
 */
export function createNodeMcpHandler(services: AppServices): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const admin = await resolveAdmin(request, services);
    if (!admin) {
      return new Response('Admin authentication required.', {
        status: 401,
        headers: {
          'www-authenticate': 'Bearer realm="mcp"',
          'cache-control': 'no-store'
        }
      });
    }

    const url = new URL(request.url);
    const origin = services.baseUrl ?? url.origin;
    const server = createTrustCenterMcpServer(() => ({
      services,
      actor: admin.actor,
      origin
    }));
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true
    });

    await server.connect(transport);
    try {
      return await transport.handleRequest(request);
    } finally {
      await transport.close().catch(() => {});
      await server.close().catch(() => {});
    }
  };
}
