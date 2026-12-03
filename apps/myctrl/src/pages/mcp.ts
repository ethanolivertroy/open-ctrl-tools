import type { APIRoute } from 'astro';
import {
  getControlSearchPayload,
  getCrosswalkIndexPayload,
  getFrameworkJsonPayload,
  getFrameworkManifestPayload,
} from '@/lib/api-static-data';
import { requestsEventStream } from '@/lib/content-negotiation';
import {
  handleMcpRequest,
  MCP_PROTOCOL_VERSION,
  MCP_TOOLS,
  type JsonRpcRequest,
  type McpDataLoader,
} from '@/lib/mcp-handler';
import { MYCTRL_MCP_URL } from '@/lib/site-links';

export const prerender = false;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Accept, Mcp-Session-Id, MCP-Protocol-Version',
};

function createLoader(context: Parameters<APIRoute>[0]): McpDataLoader {
  return {
    getManifest: () => getFrameworkManifestPayload(context),
    getDataset: (frameworkId: string) => getFrameworkJsonPayload(context, frameworkId),
    getCrosswalk: () => getCrosswalkIndexPayload(context),
    getSearch: () => getControlSearchPayload(context),
  };
}

export const OPTIONS: APIRoute = () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const GET: APIRoute = ({ request }) => {
  const headers = { ...CORS_HEADERS, Vary: 'Accept' };
  // Streamable HTTP clients may open a standalone SSE stream after initialization.
  // This server answers tool calls on POST and has no server-initiated messages.
  if (requestsEventStream(request.headers.get('Accept'))) {
    return new Response(null, {
      status: 405,
      headers: { ...headers, Allow: 'POST, OPTIONS', 'Cache-Control': 'no-store' },
    });
  }

  return new Response(
    JSON.stringify(
      {
        name: 'myctrl-tools',
        version: '1.0.0',
        protocolVersion: MCP_PROTOCOL_VERSION,
        transport: 'streamable-http',
        endpoint: MYCTRL_MCP_URL,
        readOnly: true,
        documentation: 'https://myctrl.tools/agent-api',
        skill: 'https://myctrl.tools/SKILL.md',
        tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description })),
      },
      null,
      2,
    ) + '\n',
    {
      status: 200,
      headers: {
        ...headers,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
      },
    },
  );
};

export const POST: APIRoute = async (context) => {
  let payload: unknown;
  try {
    payload = await context.request.json();
  } catch {
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON body' },
      }),
      {
        status: 400,
        headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
      },
    );
  }

  const loader = createLoader(context);

  if (Array.isArray(payload)) {
    const responses = (
      await Promise.all(
        payload.map((item) => handleMcpRequest(item as JsonRpcRequest, loader)),
      )
    ).filter((item): item is NonNullable<typeof item> => item !== null);

    if (responses.length === 0) {
      return new Response(null, { status: 202, headers: CORS_HEADERS });
    }
    return new Response(JSON.stringify(responses), {
      status: 200,
      headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const response = await handleMcpRequest(payload as JsonRpcRequest, loader);
  if (response === null) {
    return new Response(null, { status: 202, headers: CORS_HEADERS });
  }

  return new Response(JSON.stringify(response), {
    status: 200,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
};
