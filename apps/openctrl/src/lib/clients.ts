import { MCP_SERVER_NAME, MCP_URL } from './site';

export interface McpClient {
  id: string;
  name: string;
  /** One line of context shown above the snippet. */
  hint: string;
  lang: 'bash' | 'json' | 'toml' | 'text';
  code: string;
}

/**
 * How to connect the remote MCP server from each agent. Commands were checked against each
 * vendor's documentation in November 2026; when one changes, change it here and every page,
 * Markdown twin, and MCP response picks it up.
 */
export const MCP_CLIENTS: McpClient[] = [
  {
    id: 'claude-code',
    name: 'Claude Code',
    hint: 'Run in a terminal. Add --scope user to make it available in every project.',
    lang: 'bash',
    code: `claude mcp add --transport http ${MCP_SERVER_NAME} ${MCP_URL}`,
  },
  {
    id: 'codex',
    name: 'Codex',
    hint: 'Run in a terminal, or add the equivalent [mcp_servers.openctrl] table with url = "…" to ~/.codex/config.toml.',
    lang: 'bash',
    code: `codex mcp add ${MCP_SERVER_NAME} --url ${MCP_URL}`,
  },
  {
    id: 'cursor',
    name: 'Cursor',
    hint: 'Add to ~/.cursor/mcp.json (every project) or .cursor/mcp.json (this project).',
    lang: 'json',
    code: JSON.stringify({ mcpServers: { [MCP_SERVER_NAME]: { url: MCP_URL } } }, null, 2),
  },
  {
    id: 'gemini-cli',
    name: 'Gemini CLI',
    hint: 'Run in a terminal.',
    lang: 'bash',
    code: `gemini mcp add --transport http ${MCP_SERVER_NAME} ${MCP_URL}`,
  },
  {
    id: 'vscode',
    name: 'VS Code',
    hint: 'GitHub Copilot in VS Code adds servers through a guided flow.',
    lang: 'text',
    code: [
      'Command Palette  →  MCP: Add Server',
      'Choose           →  HTTP (HTTP or Server-Sent Events)',
      `Endpoint         →  ${MCP_URL}`,
      `Server ID        →  ${MCP_SERVER_NAME}`,
    ].join('\n'),
  },
  {
    id: 'other',
    name: 'Anything else',
    hint: 'Any client that speaks MCP over Streamable HTTP: add a remote server with this URL. It needs no API key or OAuth.',
    lang: 'text',
    code: MCP_URL,
  },
];
