import { MCP_SERVER_NAME, MCP_URL, SITE } from './site';

const GROK_BOT_MESSAGE = `Add ${MCP_URL} as a custom remote MCP connector named "${SITE.name}". It needs no credentials.`;
const T3_CODE_MESSAGE = `Add ${MCP_URL} to T3 Code as an MCP server named ${MCP_SERVER_NAME}. It needs no credentials.`;
const MCP_JSON = `{ "mcpServers": { "${MCP_SERVER_NAME}": { "url": "${MCP_URL}" } } }`;

export interface McpClient {
  id: string;
  name: string;
  /** One line of context shown above the snippet. */
  hint: string;
  lang: 'bash' | 'json' | 'toml' | 'text';
  code: string;
  /** Opens the client with the snippet filled in. */
  link?: { label: string; url: string };
  /** A second way in, for a client that can be set up in two places. */
  also?: Pick<McpClient, 'hint' | 'lang' | 'code'>;
}

/**
 * How to connect the remote MCP server from each agent. Commands were checked against each
 * vendor's documentation in November 2026 (Grok Build, Grok Bot, T3 Code, and Antigravity CLI in
 * December 2026); when one changes, change it here and every page, Markdown twin, and tool response picks it up.
 */
export const MCP_CLIENTS: McpClient[] = [
  {
    // Cursor became Grok Build in November 2026. The desktop app still reads its servers from .cursor/mcp.json.
    id: 'grok-build',
    name: 'Grok Build',
    hint: 'Run in a terminal. Every project gets it; add --scope project for just this one.',
    lang: 'bash',
    code: `grok mcp add --transport http ${MCP_SERVER_NAME} ${MCP_URL}`,
    also: {
      hint: 'In the desktop app (formerly Cursor), add this to ~/.cursor/mcp.json. The CLI reads that file too.',
      lang: 'json',
      code: MCP_JSON,
    },
  },
  {
    id: 'grok-bot',
    name: 'Grok Bot',
    hint: `Send this in any Bot chat. Once it is added, type @ and pick ${SITE.name} to use it.`,
    lang: 'text',
    code: GROK_BOT_MESSAGE,
    // The web form of Grok Bot's deep link: it opens the app with the message drafted, not sent.
    link: { label: 'Open it in Grok Bot', url: `https://cursor.com/grok-bot/link/v1/prompt?text=${encodeURIComponent(GROK_BOT_MESSAGE)}` },
    also: {
      hint: 'To add it by hand in the desktop app, open Connect apps, choose Add a custom connector, set the type to Remote HTTPS, and use this Server URL.',
      lang: 'text',
      code: MCP_URL,
    },
  },
  {
    id: 't3-code',
    name: 'T3 Code',
    hint: 'Send this to an agent in T3 Code. Every agent you run there gets the server when its next session starts.',
    lang: 'text',
    code: T3_CODE_MESSAGE,
    link: { label: 'Open it in T3 Code', url: `https://app.t3.codes/new?prompt=${encodeURIComponent(T3_CODE_MESSAGE)}` },
    also: {
      hint: 'To add it by hand, use Settings → Tools, or put this in ~/.t3/userdata/settings.json.',
      lang: 'json',
      code: MCP_JSON,
    },
  },
  {
    id: 'codex',
    name: 'Codex',
    hint: 'Run in a terminal, or add the equivalent [mcp_servers.openctrl] table with url = "…" to ~/.codex/config.toml.',
    lang: 'bash',
    code: `codex mcp add ${MCP_SERVER_NAME} --url ${MCP_URL}`,
  },
  {
    // Personal Google accounts moved from Gemini CLI to Antigravity CLI in June 2026; Gemini CLI remains for the rest.
    id: 'antigravity-cli',
    name: 'Antigravity CLI',
    hint: 'Run in a terminal.',
    lang: 'bash',
    code: `agy mcp add ${MCP_SERVER_NAME} ${MCP_URL}`,
    also: {
      hint: 'If you still use Gemini CLI, run this one instead.',
      lang: 'bash',
      code: `gemini mcp add --transport http ${MCP_SERVER_NAME} ${MCP_URL}`,
    },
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
