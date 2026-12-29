import siteData from '../data/site.json';
import type { CategoryId } from './types';

export const SITE = siteData;
export const SITE_URL = siteData.url;
export const REPO = siteData.repo;

/** Absolute URL for a site-relative path. */
export function abs(path: string): string {
  return path.startsWith('http') ? path : `${SITE_URL}${path.startsWith('/') ? '' : '/'}${path}`;
}

export interface CategoryMeta {
  id: CategoryId;
  title: string;
  singular: string;
  description: string;
}

/** Display order: the things an agent most often gets asked to run come first. */
export const CATEGORIES: CategoryMeta[] = [
  {
    id: 'auditors',
    title: 'Auditors',
    singular: 'Auditor',
    description:
      'Scripts and binaries that inspect a live system (an identity provider, a cloud account, a SaaS workspace) and report how its configuration lines up with a compliance framework.',
  },
  {
    id: 'tools',
    title: 'Tools',
    singular: 'Tool',
    description:
      'CLIs, terminal UIs, and libraries for day-to-day GRC engineering: browsing requirements, validating OSCAL, reviewing infrastructure code, and working with compliance data sources.',
  },
  {
    id: 'skills',
    title: 'Skills',
    singular: 'Skill pack',
    description:
      'Agent Skills: folders of instructions an agent loads on demand. Each one teaches a coding agent a specific GRC workflow.',
  },
  {
    id: 'apps',
    title: 'Apps',
    singular: 'App',
    description: 'Deployable web applications and documentation sites, most of them running on Cloudflare Workers.',
  },
  {
    id: 'demos',
    title: 'Demos',
    singular: 'Demo',
    description:
      'Reference implementations, talk material, and tutorials. Read them to learn a pattern; they are not production tooling.',
  },
];

export const CATEGORY_IDS = CATEGORIES.map((category) => category.id);

export function categoryMeta(id: string): CategoryMeta {
  const meta = CATEGORIES.find((category) => category.id === id);
  if (!meta) throw new Error(`Unknown category: ${id}`);
  return meta;
}

/** How an interface tag reads in prose. */
export const INTERFACE_LABELS: Record<string, string> = {
  cli: 'CLI',
  tui: 'Terminal UI',
  'mcp-server': 'MCP server',
  'agent-skill': 'Agent skill',
  'web-app': 'Web app',
  library: 'Library',
  notebook: 'Notebook',
  'github-action': 'GitHub Action',
  'vscode-extension': 'VS Code extension',
  'desktop-app': 'Desktop app',
  scripts: 'Scripts',
  terraform: 'Terraform',
  'http-api': 'HTTP API',
};

export const interfaceLabel = (id: string): string => INTERFACE_LABELS[id] ?? id;

/** The single line a person pastes into any agent. Everything else on the site hangs off this. */
export const START_PROMPT = `Read ${SITE_URL}/start.md, then help me find and run the right Open Control Tools for what I'm working on.`;

export const MCP_URL = `${SITE_URL}/mcp`;
export const MCP_SERVER_NAME = 'openctrl';

export const SEARCH_INSTRUCTIONS =
  'Use this search API to find the right Open Control Tools package with keywords or a natural-language query, instead of crawling individual pages. Results are returned in Markdown.';
export const SEARCH_ENDPOINT_TEMPLATE = `${SITE_URL}/.well-known/search?q={query}`;

/**
 * `npx skills add` finds skills under the repository's top-level `skills/` directory by name.
 * A skill that lives inside another package needs the tree URL of the folder holding its `skills/` directory.
 */
export function skillInstallCommand(skill: { name: string; path: string }): string {
  if (skill.path.startsWith('skills/')) return `npx skills add ${REPO.owner}/${REPO.name} --skill ${skill.name}`;
  const source = skill.path.replace(/\/skills\/[^/]+$/, '');
  return `npx skills add ${REPO.url}/tree/${REPO.branch}/${source} --skill ${skill.name}`;
}

/** Where the catalog's own skill lives in the repository. */
export const OPENCTRL_SKILL = { name: 'openctrl', path: 'apps/openctrl/skills/openctrl' };
