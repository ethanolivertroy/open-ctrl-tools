// Names and descriptions of the tools the site exposes, kept in one place so the MCP server, the
// in-page WebMCP tools, the server card, and the docs can never drift apart.

import { MCP_CLIENTS } from './clients';
import { CATEGORY_IDS } from './site';

export interface ToolSpec {
  name: string;
  title: string;
  /** One line for tables and lists. */
  summary: string;
  /** Full description handed to the model. */
  description: string;
  inputSchema: {
    type: 'object';
    properties: Record<string, Record<string, unknown>>;
    required?: string[];
    additionalProperties?: boolean;
  };
}

const filterProperties = {
  category: {
    type: 'string',
    enum: CATEGORY_IDS,
    description: 'Only return packages in this category.',
  },
  framework: {
    type: 'string',
    description: 'Only return packages tagged with this framework, e.g. "FedRAMP", "NIST 800-53", "SOC 2", "PCI DSS".',
  },
  target: {
    type: 'string',
    description: 'Only return packages that work on this system, e.g. "Okta", "GitHub", "Google Cloud", "AWS".',
  },
  interface: {
    type: 'string',
    description: 'Only return packages with this interface: cli, tui, mcp-server, agent-skill, web-app, library, notebook, scripts.',
  },
} as const;

export const SEARCH_CATALOG: ToolSpec = {
  name: 'search_catalog',
  title: 'Search Open Control Tools',
  summary: 'Find packages for a task, system, or framework.',
  description:
    'Search the Open Control Tools catalog of open-source GRC engineering packages (cloud and identity auditors, compliance CLIs, agent skills, demos). ' +
    'Give keywords or a plain-language task such as "audit okta for fedramp" or "validate oscal". ' +
    'Returns ranked packages, each with a "use when" line and its slug. Call get_package with a slug before proposing any commands.',
  inputSchema: {
    type: 'object',
    properties: {
      query: { type: 'string', description: 'Keywords or a short task description.' },
      ...filterProperties,
      limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Maximum number of results. Default 8.' },
    },
    required: ['query'],
    additionalProperties: false,
  },
};

export const LIST_CATALOG: ToolSpec = {
  name: 'list_catalog',
  title: 'List Open Control Tools packages',
  summary: 'List every package, optionally filtered by category, framework, target, or interface.',
  description:
    'List the packages in the Open Control Tools catalog. With no arguments, returns all of them grouped by category. ' +
    'Use the filters to narrow by category, compliance framework, target system, or interface. ' +
    'Prefer search_catalog when you have a specific task in mind.',
  inputSchema: {
    type: 'object',
    properties: { ...filterProperties },
    additionalProperties: false,
  },
};

export const GET_PACKAGE: ToolSpec = {
  name: 'get_package',
  title: 'Get an Open Control Tools package',
  summary: 'Everything needed to run one package: prerequisites, checkout, quickstart, caveats, README.',
  description:
    'Get everything needed to use one Open Control Tools package: what it is for, prerequisites, credentials, a sparse-checkout command, ' +
    'a quickstart copied from its README, caveats, bundled agent skills, and the full README. ' +
    'Always call this before suggesting commands for a package, and do not invent flags it does not document.',
  inputSchema: {
    type: 'object',
    properties: {
      slug: { type: 'string', description: 'Package slug from search_catalog or list_catalog, e.g. "go-go-okta-inspector".' },
      include_readme: {
        type: 'boolean',
        description: 'Include the full README after the summary. Default true; set false for a shorter answer.',
      },
    },
    required: ['slug'],
    additionalProperties: false,
  },
};

export const GET_STARTED: ToolSpec = {
  name: 'get_started',
  title: 'Read the Open Control Tools agent guide',
  summary: 'The agent guide: how to choose, check out, and safely run a package, plus the full catalog.',
  description:
    'Read the Open Control Tools agent guide: the workflow for helping a user choose a package, check out only that package, and run it safely, ' +
    'the rules to follow (credentials, read-only vs. state-changing tools, what the output does and does not prove), and the full catalog. ' +
    'Call this first if you have not used Open Control Tools in this conversation.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

/** Tools served by the remote MCP server at /mcp. */
export const MCP_TOOLS: ToolSpec[] = [SEARCH_CATALOG, LIST_CATALOG, GET_PACKAGE, GET_STARTED];

// --- In-page (WebMCP) tools ------------------------------------------------------------------------

export const OPEN_PAGE: ToolSpec = {
  name: 'open_page',
  title: 'Open a page on openctrl.tools',
  summary: 'Navigate the browser to a package, a category, the catalog, or the agent docs.',
  description:
    'Navigate this browser tab to a page on openctrl.tools so the user can see it: a package page (give its slug), a category listing, the catalog on the home page, or the "For agents" page.',
  inputSchema: {
    type: 'object',
    properties: {
      page: {
        type: 'string',
        description: `A package slug (e.g. "duo-audit"), a category (${CATEGORY_IDS.join(', ')}), "home", "catalog", or "agents".`,
      },
    },
    required: ['page'],
    additionalProperties: false,
  },
};

export const GET_AGENT_SETUP: ToolSpec = {
  name: 'get_agent_setup',
  title: 'Get agent setup instructions',
  summary: 'The copy-paste prompt, MCP install command for a given agent, and skill install command.',
  description:
    'Get the instructions for connecting an AI agent to Open Control Tools: the prompt to paste into any agent, the command or config that adds the remote MCP server to a specific client, and the skill install command.',
  inputSchema: {
    type: 'object',
    properties: {
      client: {
        type: 'string',
        enum: MCP_CLIENTS.map((client) => client.id),
        description: 'Which agent to return MCP setup for. Omit to get all of them.',
      },
    },
    additionalProperties: false,
  },
};

export const GET_CURRENT_VIEW: ToolSpec = {
  name: 'get_current_view',
  title: 'Describe the current page',
  summary: 'What the user is looking at: page, package, active search and filters, theme.',
  description:
    'Describe what the user currently sees on openctrl.tools: which page or package is open, the active catalog search text and filters with the number of matching packages, the view mode (human or agent), and the color theme.',
  inputSchema: { type: 'object', properties: {}, additionalProperties: false },
};

export const SET_THEME: ToolSpec = {
  name: 'set_theme',
  title: 'Set the color theme',
  summary: 'Switch the site between light, dark, and system themes.',
  description: 'Switch the openctrl.tools color theme for this browser. The choice is remembered on this device.',
  inputSchema: {
    type: 'object',
    properties: { theme: { type: 'string', enum: ['light', 'dark', 'system'], description: 'Theme to apply.' } },
    required: ['theme'],
    additionalProperties: false,
  },
};

const WEB_SEARCH_CATALOG: ToolSpec = {
  ...SEARCH_CATALOG,
  description: `${SEARCH_CATALOG.description} On the home page this also filters the visible catalog so the user sees the same results.`,
};

/** Tools registered in the browser with document.modelContext on every page. */
export const WEBMCP_TOOLS: ToolSpec[] = [WEB_SEARCH_CATALOG, GET_PACKAGE, OPEN_PAGE, GET_AGENT_SETUP, GET_CURRENT_VIEW, SET_THEME];
