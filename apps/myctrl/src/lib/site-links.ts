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

/**
 * The umbrella project named in the header byline.
 *
 * openctrl.tools is registered but not serving a site yet, so the byline
 * points at the repository until it is. Switch `url` to https://openctrl.tools
 * once the domain is live.
 */
export const PARENT_PROJECT = {
  name: 'openctrl.tools',
  url: REPO_URL,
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
