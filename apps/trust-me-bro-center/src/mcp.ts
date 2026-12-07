import { McpAgent } from 'agents/mcp';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerTrustCenterTools } from './mcp-server';
import { TRUST_CENTER_GUIDE, type ToolContext } from './mcp-tools';
import { createWorkerServices, type WorkerEnv } from './worker-services';

type McpProps = {
  actor?: string;
  origin?: string;
};

export class TrustCenterMCP extends McpAgent<WorkerEnv, unknown, McpProps> {
  server = new McpServer(
    { name: 'trust-me-bro-center', version: '0.2.0' },
    { instructions: TRUST_CENTER_GUIDE }
  );

  private context(): ToolContext {
    return {
      services: createWorkerServices(this.env),
      actor: this.props?.actor ?? 'admin',
      origin: this.props?.origin ?? this.env.PUBLIC_BASE_URL ?? 'http://127.0.0.1:8787'
    };
  }

  async init() {
    registerTrustCenterTools(this.server, () => this.context());
  }
}
