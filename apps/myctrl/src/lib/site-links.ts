/**
 * Outbound links for the project itself, kept in one place so a repository
 * move or a new domain is a one-line change instead of a hunt.
 */

/** The monorepo that myctrl.tools and its sibling tools live in. */
export const REPO_URL = 'https://github.com/ethanolivertroy/open-ctrl-tools';

/** This site's own source inside the monorepo. */
export const SITE_SOURCE_URL = `${REPO_URL}/tree/main/apps/myctrl`;

export const MYCTRL_MCP_URL = 'https://myctrl.tools/mcp';
export const MYCTRL_MCP_TITLE = 'My Ctrl Tools';
export const GROK_BOT_SETUP_MESSAGE = `Add ${MYCTRL_MCP_URL} as a custom remote MCP connector named "${MYCTRL_MCP_TITLE}". It needs no credentials.`;
// The web link from Grok Bot's deep-link builder opens a draft in the user's primary Bot.
export const GROK_BOT_SETUP_URL = `https://cursor.com/grok-bot/link/v1/prompt?text=${encodeURIComponent(GROK_BOT_SETUP_MESSAGE)}`;
export const T3_CODE_SETUP_MESSAGE = `Add ${MYCTRL_MCP_URL} to T3 Code as an MCP server named myctrl. It needs no credentials.`;
export const T3_CODE_SETUP_URL = `https://app.t3.codes/new?prompt=${encodeURIComponent(T3_CODE_SETUP_MESSAGE)}`;

const installSkill = (skillsDir: string) =>
  `mkdir -p ${skillsDir}/myctrl && curl -fsSL https://myctrl.tools/SKILL.md -o ${skillsDir}/myctrl/SKILL.md`;

/** Terminal setup per agent, shared by the "Connect your agent" dialog and /agent-api. */
export const GROK_BUILD_SETUP = `grok mcp add --transport http myctrl ${MYCTRL_MCP_URL}\n${installSkill('~/.grok/skills')}`;
export const CODEX_SETUP = `codex mcp add myctrl --url ${MYCTRL_MCP_URL}\n${installSkill('~/.codex/skills')}`;
export const ANTIGRAVITY_SETUP = `agy mcp add myctrl ${MYCTRL_MCP_URL}\n${installSkill('~/.gemini/config/skills')}`;
/** The Grok Build desktop app was Cursor until November 2026 and still reads this file. */
export const GROK_BUILD_DESKTOP_CONFIG = `{ "mcpServers": { "myctrl": { "url": "${MYCTRL_MCP_URL}" } } }`;
export const VSCODE_SETUP = [
  'Command Palette  →  MCP: Add Server',
  'Choose           →  HTTP (HTTP or Server-Sent Events)',
  `Endpoint         →  ${MYCTRL_MCP_URL}`,
  'Server ID        →  myctrl',
].join('\n');

/** The umbrella project named in the header byline. */
export const PARENT_PROJECT = {
  name: 'openctrl.tools',
  url: 'https://openctrl.tools',
} as const;

/**
 * selfgap, the sibling app for real gap assessments. /assess here is only a
 * demo; selfgap is what people download and run on their own machine so the
 * assessment data stays with them. There is no hosted instance to link to.
 */
export const SELFGAP = {
  name: 'selfgap',
  sourceUrl: `${REPO_URL}/tree/main/apps/selfgap`,
} as const;
