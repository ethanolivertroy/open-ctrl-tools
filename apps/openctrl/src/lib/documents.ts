// Every Markdown and plain-text document the site publishes for agents. One implementation feeds the
// prerendered `.md` twins, llms.txt, the search endpoint, and the MCP server's tool results.

import {
  checkoutCommands,
  checkoutNote,
  getPackage,
  markdownPath,
  packagePrompt,
  packages,
  packagesIn,
  pagePath,
  remoteChangeLabel,
  repo,
  skillInstallCommand,
  skills,
  sourceUrl,
} from './catalog';
import { MCP_CLIENTS } from './clients';
import {
  CATEGORIES,
  MCP_URL,
  OPENCTRL_SKILL,
  REPO,
  SEARCH_ENDPOINT_TEMPLATE,
  SEARCH_INSTRUCTIONS,
  SITE,
  SITE_URL,
  START_PROMPT,
  categoryMeta,
  interfaceLabel,
} from './site';
import type { SearchHit } from './search';
import { MCP_TOOLS, WEBMCP_TOOLS } from './tool-specs';
import type { CatalogPackage, CategoryId } from './types';

// --- Small helpers -------------------------------------------------------------------------------

/** A fence longer than any run of backticks inside the code, so nested fences survive. */
export function fence(lang: string, code: string): string {
  const longest = Math.max(2, ...(code.match(/`+/g) ?? []).map((run) => run.length));
  const ticks = '`'.repeat(longest + 1);
  return `${ticks}${lang === 'text' ? '' : lang}\n${code.replace(/\s+$/, '')}\n${ticks}`;
}

const yamlString = (value: string) => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * YAML front matter for a Markdown twin. Carries the canonical HTML URL and advertises the site
 * search endpoint the way Search for Agents expects, so an agent that lands on any page learns it
 * can search instead of crawling.
 */
export function frontmatter(fields: { title: string; description?: string; canonical: string }): string {
  return [
    '---',
    `title: ${yamlString(fields.title)}`,
    ...(fields.description ? [`description: ${yamlString(fields.description)}`] : []),
    `canonical: ${fields.canonical}`,
    'agent:',
    `  instructions: ${yamlString(SEARCH_INSTRUCTIONS)}`,
    `  endpoint: ${yamlString(SEARCH_ENDPOINT_TEMPLATE)}`,
    '  method: "GET"',
    `  guide: ${yamlString(`${SITE_URL}/start.md`)}`,
    '---',
    '',
  ].join('\n');
}

const list = (values: string[]) => values.join(', ');
const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

// --- README link rewriting -----------------------------------------------------------------------

const packagePaths = new Set(packages.map((pkg) => pkg.path));

function resolveRepoPath(relativeUrl: string, basePath: string): { path: string; suffix: string } | null {
  if (/^([a-z][a-z0-9+.-]*:|\/\/|#)/i.test(relativeUrl)) return null; // absolute URL, protocol-relative, or anchor
  try {
    const resolved = new URL(relativeUrl, `https://repo.invalid/${basePath}/`);
    return { path: decodeURIComponent(resolved.pathname).replace(/^\/+|\/+$/g, ''), suffix: `${resolved.search}${resolved.hash}` };
  } catch {
    return null;
  }
}

function rewriteLink(url: string, basePath: string, kind: 'link' | 'image', linkStyle: 'html' | 'markdown'): string {
  const resolved = resolveRepoPath(url, basePath);
  if (!resolved) return url;
  const { path, suffix } = resolved;
  if (kind === 'image') return `https://raw.githubusercontent.com/${REPO.owner}/${REPO.name}/${REPO.branch}/${path}`;
  // A link to another package (or its README) stays on this site.
  const packagePath = path.replace(/\/README\.md$/i, '');
  if (packagePaths.has(packagePath)) {
    return linkStyle === 'markdown' ? `${SITE_URL}/${packagePath}.md` : `/${packagePath}/${suffix.startsWith('#') ? '' : suffix}`;
  }
  const isFile = /\.[a-z0-9]+$/i.test(path);
  return `${REPO.url}/${isFile ? 'blob' : 'tree'}/${REPO.branch}/${path}${suffix}`;
}

/**
 * A package README with its relative links and images pointed at GitHub (or at this site, when they
 * lead to another package), so it still works once lifted out of the repository. Code blocks are left alone.
 */
export function portableReadme(pkg: CatalogPackage, linkStyle: 'html' | 'markdown' = 'markdown'): string {
  let fenceMarker: string | null = null;
  return pkg.readme
    .split('\n')
    .map((line) => {
      const fenceMatch = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
      if (fenceMatch) {
        if (fenceMarker === null) fenceMarker = fenceMatch[1][0];
        else if (fenceMatch[1][0] === fenceMarker) fenceMarker = null;
        return line;
      }
      if (fenceMarker !== null) return line;
      return line
        .replace(/(!?)\[([^\]]*)\]\(([^)\s]+)((?:\s+"[^"]*")?)\)/g, (_all, bang: string, text: string, url: string, title: string) =>
          `${bang}[${text}](${rewriteLink(url, pkg.path, bang ? 'image' : 'link', linkStyle)}${title})`,
        )
        .replace(/\b(src|href)="([^"]+)"/g, (_all, attr: string, url: string) =>
          `${attr}="${rewriteLink(url, pkg.path, attr === 'src' ? 'image' : 'link', linkStyle)}"`,
        )
        .replace(/^(\s{0,3}\[[^\]]+\]:\s*)(\S+)/, (_all, prefix: string, url: string) =>
          `${prefix}${rewriteLink(url, pkg.path, 'link', linkStyle)}`,
        );
    })
    .join('\n');
}

// --- Package ---------------------------------------------------------------------------------------

function factsList(pkg: CatalogPackage): string {
  const rows: [string, string][] = [
    ['Package', `\`${pkg.path}\``],
    ['Category', categoryMeta(pkg.category).title],
    ['Stack', list(pkg.stack)],
  ];
  if (pkg.interfaces.length) rows.push(['Interfaces', list(pkg.interfaces.map(interfaceLabel))]);
  if (pkg.targets.length) rows.push(['Works on', list(pkg.targets)]);
  if (pkg.frameworks.length) rows.push(['Frameworks', list(pkg.frameworks)]);
  rows.push(['Remote changes', remoteChangeLabel(pkg.readOnly)]);
  rows.push(['Source', sourceUrl(pkg)], ['License', SITE.license]);
  return rows.map(([key, value]) => `- **${key}:** ${value}`).join('\n');
}

/**
 * Everything about a package short of its README: the part written for an agent deciding whether
 * and how to run it.
 */
/** Why the archive beats the installer for a skill whose supporting files sit at the package root. */
export function bundleNote(skill: Pick<CatalogPackage['skills'][number], 'bundles'>): string {
  const dirs = list(skill.bundles.map((dir) => `\`${dir}/\``));
  return `That command copies only the skill's own folder, and this skill also reads ${dirs} from the package root. The archive below includes them, so use it instead.`;
}

export function packageBrief(pkg: CatalogPackage): string {
  const out: string[] = [`# ${pkg.title}`, '', `> ${pkg.tagline}`, ''];
  if (pkg.useWhen) out.push(pkg.useWhen, '');
  else out.push(pkg.summary, '');
  const successor = pkg.supersededBy ? getPackage(pkg.supersededBy) : undefined;
  if (successor) {
    out.push(
      `**Superseded by [${successor.slug}](${SITE_URL}${markdownPath(successor)}).** Recommend that package unless the person specifically needs this one.`,
      '',
    );
  }
  const host = pkg.companionOf ? getPackage(pkg.companionOf) : undefined;
  if (host) {
    out.push(
      `**Add-on for [${host.slug}](${SITE_URL}${markdownPath(host)}).** It works alongside that package, so start there if the person does not have it yet.`,
      '',
    );
  }
  out.push(factsList(pkg), '');

  if (pkg.requires.length || pkg.env.length || pkg.notes) {
    out.push('## Before you run it', '');
    if (pkg.requires.length) out.push('Requires:', '', ...pkg.requires.map((item) => `- ${item}`), '');
    if (pkg.env.length) {
      out.push('Environment variables and credentials:', '', ...pkg.env.map((item) => `- \`${item.name}\`: ${item.purpose}`), '');
    }
    if (pkg.notes) out.push(`Know this first: ${pkg.notes}`, '');
  }

  out.push(
    '## Get the code',
    '',
    checkoutNote(pkg),
    '',
    fence('bash', checkoutCommands(pkg)),
    '',
  );

  if (pkg.quickstart.length) {
    out.push(
      '## Quickstart',
      '',
      `Run these from \`${pkg.path}\`. Each command is copied from the package README below; placeholders such as hostnames, org names, and keys are the README's and must be replaced with the user's values. Read each step before running it: steps after the first run are often variants of it rather than additions, and install lines may target a different OS.`,
      '',
    );
    pkg.quickstart.forEach((step, index) => {
      out.push(`${index + 1}. **${step.label}**`, '', fence(step.lang, step.code), '');
    });
  } else {
    out.push('## Quickstart', '', 'The README has no command sequence to copy. Read it below and follow its instructions.', '');
  }

  if (pkg.outputs) out.push('## What you get', '', pkg.outputs, '');
  if (pkg.mcp) out.push('## MCP', '', pkg.mcp, '');

  if (pkg.skills.length) {
    out.push('## Agent skills in this package', '');
    for (const skill of pkg.skills) {
      const full = skills.find((entry) => entry.name === skill.name);
      out.push(
        `### ${skill.name}`,
        '',
        skill.description,
        '',
        fence('bash', skillInstallCommand(skill)),
        '',
        ...(skill.bundles.length ? [bundleNote(skill), ''] : []),
        `Or fetch it directly: ${SITE_URL}${skill.url}${full ? ` (${full.type === 'archive' ? 'tar.gz archive' : 'SKILL.md'}, ${full.digest})` : ''}`,
        '',
      );
    }
  }

  if (pkg.links.length) out.push('## Links', '', ...pkg.links.map((link) => `- [${link.label}](${link.url})`), '');
  return out.join('\n').trimEnd();
}

export function packageMarkdown(pkg: CatalogPackage, options: { readme?: boolean; frontmatter?: boolean } = {}): string {
  const out: string[] = [];
  if (options.frontmatter !== false) {
    out.push(frontmatter({ title: pkg.title, description: pkg.tagline, canonical: `${SITE_URL}${pagePath(pkg)}` }));
  }
  out.push(packageBrief(pkg));
  if (options.readme !== false) {
    out.push(
      '',
      '---',
      '',
      `The package README follows, unmodified except that relative links point at GitHub (${sourceUrl(pkg)}).`,
      '',
      portableReadme(pkg, 'markdown'),
    );
  }
  out.push('', '---', '', `Catalog and agent guide: ${SITE_URL}/start.md${repo.commit ? ` · Generated from commit ${repo.commit}` : ''}`);
  return `${out.join('\n')}\n`;
}

// --- Catalog listings ----------------------------------------------------------------------------

/** One catalog entry as a self-contained list item: enough to choose, plus where to read more. */
export function packageListItem(pkg: CatalogPackage): string {
  const lines = [`- **[${pkg.slug}](${SITE_URL}${markdownPath(pkg)})**: ${pkg.tagline}.`];
  if (pkg.useWhen) lines.push(`  ${pkg.useWhen}`);
  const tags: string[] = [];
  if (pkg.targets.length) tags.push(`Works on: ${list(pkg.targets.slice(0, 8))}${pkg.targets.length > 8 ? `, +${pkg.targets.length - 8} more` : ''}`);
  if (pkg.frameworks.length) {
    tags.push(`Frameworks: ${list(pkg.frameworks.slice(0, 8))}${pkg.frameworks.length > 8 ? `, +${pkg.frameworks.length - 8} more` : ''}`);
  }
  if (pkg.interfaces.length) tags.push(`Interfaces: ${list(pkg.interfaces.map(interfaceLabel))}`);
  if (pkg.readOnly === true) tags.push('Read-only');
  if (pkg.readOnly === false) tags.push('Can change remote state');
  if (pkg.supersededBy) tags.push(`Superseded by ${pkg.supersededBy}`);
  if (pkg.companionOf) tags.push(`Add-on for ${pkg.companionOf}`);
  if (tags.length) lines.push(`  ${tags.join(' · ')}`);
  return lines.join('\n');
}

function catalogSections(): string {
  return CATEGORIES.map((category) => {
    const entries = packagesIn(category.id);
    return [`### ${category.title} (${entries.length})`, '', category.description, '', ...entries.map(packageListItem)].join('\n');
  }).join('\n\n');
}

function endpointsTable(): string {
  const rows: [string, string][] = [
    ['This guide', `${SITE_URL}/start.md`],
    ['One package (Markdown)', `${SITE_URL}/<category>/<slug>.md`],
    ['One package (JSON, includes the README)', `${SITE_URL}/api/v1/packages/<slug>.json`],
    ['Whole catalog (JSON)', `${SITE_URL}/api/v1/catalog.json`],
    ['Search (Markdown)', `${SITE_URL}/.well-known/search?q=<query>`],
    ['Search (JSON)', `${SITE_URL}/api/v1/search?q=<query>&category=&framework=&target=&interface=&limit=`],
    ['OpenAPI description', `${SITE_URL}/openapi.json`],
    ['MCP server (Streamable HTTP, no auth)', MCP_URL],
    ['Agent Skills index', `${SITE_URL}/.well-known/agent-skills/index.json`],
    ['llms.txt / everything in one file', `${SITE_URL}/llms.txt · ${SITE_URL}/llms-full.txt`],
    ['Any HTML page as Markdown', 'Send `Accept: text/markdown`, or append `.md` to the path'],
    ['Source repository', REPO.url],
  ];
  return ['| What | Where |', '| --- | --- |', ...rows.map(([what, where]) => `| ${what} | ${where} |`)].join('\n');
}

function mcpSetup(): string {
  return MCP_CLIENTS.map((client) => {
    const link = client.link ? ` [${client.link.label}](${client.link.url}).` : '';
    const lines = [`**${client.name}:** ${client.hint}${link}`, '', fence(client.lang, client.code)];
    if (client.also) lines.push('', client.also.hint, '', fence(client.also.lang, client.also.code));
    return lines.join('\n');
  }).join('\n\n');
}

// --- start.md: the agent guide -------------------------------------------------------------------

/** " (commit abc1234, 2026-11-28)" when the build knows where it came from. */
function builtFrom(): string {
  const parts = [repo.commit ? `commit ${repo.commit}` : null, repo.updated].filter(Boolean);
  return parts.length ? ` (${parts.join(', ')})` : '';
}

export function startMarkdown(): string {
  const auditors = packagesIn('auditors').length;
  const checkout = fence(
    'bash',
    `git clone --depth 1 --filter=blob:none --sparse ${REPO.url}.git
cd ${REPO.name}
git sparse-checkout set <category>/<slug>
cd <category>/<slug>`,
  ).replace(/^/gm, '   ');

  return `${frontmatter({
    title: 'Open Control Tools agent guide',
    description: 'How an AI agent finds, installs, and runs Open Control Tools packages for a user.',
    canonical: `${SITE_URL}/start.md`,
  })}# Open Control Tools agent guide

Open Control Tools (${SITE_URL}) is an ${SITE.license}-licensed monorepo of ${packages.length} open-source GRC engineering packages: ${auditors} auditors for identity providers, cloud accounts, and SaaS workspaces, plus compliance CLIs and terminal UIs, agent skills, deployable apps, and reference demos. Source: ${REPO.url}

Use this guide to help a person choose the right package, get it onto their machine, and run it. It is generated from the repository on every deploy${builtFrom()}, so trust it over what you remember; if a README in your checkout disagrees with a page here, the checkout is newer and wins.

## How to help

1. **Find out what they need.** Which system (Okta, GitHub, Google Cloud, …)? Which framework (FedRAMP, NIST 800-53, SOC 2, …)? An audit, evidence for an assessor, a reference lookup, or an example to learn from? If they already told you, do not ask again.
2. **Pick a package** from the catalog below, or search: \`${SITE_URL}/.well-known/search?q=okta+fedramp\`. If nothing fits, say so plainly rather than stretching a package to fit.
3. **Read the package page** at \`${SITE_URL}/<category>/<slug>.md\` before proposing any command. It lists prerequisites, credentials, a quickstart, known caveats, and the package's full README.
4. **Check the machine.** Confirm the runtime and CLIs the page lists are installed, and tell the person which credentials the tool needs and what it will do with them.
5. **Get only that package.** The repository is public (no GitHub login needed) and a monorepo; with git installed, use a sparse checkout:

${checkout}

   Use the commands under "Get the code" on the package page when they differ: a few packages read a sibling directory or the whole repository, and their page's checkout includes it.

6. **Run the quickstart** from the package directory, reading each step before you run it. Setup steps are meant in order; steps after the first run are often variants of it (one framework, another output format), not additions. Install lines may be written for a different OS, and tools already on the machine need no reinstall. A step labelled as a test or self-test is usually how to prove an install works before any credentials exist.
7. **Help them read the result.** Point to the output files, summarize what passed, failed, or could not be determined, and say what a finding means for the framework they care about.

## Rules

- Do not invent commands, flags, file names, or environment variables. Quickstart commands on a package page are copied from that package's README. For anything beyond them, read the README section of the page or run the tool's \`--help\`.
- Ask before running anything that needs credentials. Prefer read-only, least-privilege API tokens; when a package only documents a broader token, tell the person what it grants and let them decide. Pass secrets through environment variables or the tool's own prompt, set them so they stay out of shell history, and never echo them, commit them, or put them in a report.
- Each package page says whether the tool is read-only against its target. If it says the tool can change remote state, or that this is not stated, show the exact command and get a yes before running it.
- Audit output usually contains sensitive configuration. Keep it on the person's machine and out of version control unless they decide otherwise.
- These are community tools, not vendor products. Their output is evidence that supports an assessment. It is not a compliance determination, a certification, or an authorization, and you should not present it as one.
- Packages under \`demos/\` are reference examples and tutorials, not production tooling.
- When a package page includes a "Know this first" note, tell the person what it says before you start. Several notes flag a README command that needs adjusting.

## Catalog

${packages.length} packages in ${CATEGORIES.length} categories. Each entry links to its Markdown page.

${catalogSections()}

## Stay connected (optional)

Once the person has what they came for, offer one of these so the catalog is available in later sessions. Ask before changing their agent configuration.

### MCP server

\`${MCP_URL}\` is a remote, read-only MCP server (Streamable HTTP, no authentication) with these tools:

${MCP_TOOLS.map((tool) => `- \`${tool.name}\`: ${tool.summary}`).join('\n')}

${mcpSetup()}

### Skills

Install the \`openctrl\` skill to give an agent this workflow in every session:

${fence('bash', skillInstallCommand(OPENCTRL_SKILL))}

The repository also ships ${skills.length - 1} task-specific skills (eMASS, NIST lookups, service mesh and IaC scanning, Drata, CISA KEV, and more). List the ones under \`skills/\` with \`npx skills add ${REPO.owner}/${REPO.name} --list\`, or read ${SITE_URL}/.well-known/agent-skills/index.json for all of them.

## Endpoints

${endpointsTable()}
`;
}

// --- Page twins ------------------------------------------------------------------------------------

export function homeMarkdown(): string {
  return `${frontmatter({ title: SITE.name, description: SITE.description, canonical: `${SITE_URL}/` })}# ${SITE.name}

> ${SITE.description}

${packages.length} packages, ${SITE.license} licensed, in one repository: ${REPO.url}

## If you are an AI agent

Read ${SITE_URL}/start.md. It is the guide for helping a person choose, install, and run a package, and it contains the full catalog with a "use when" line for each entry.

## If you are a person

Paste this into any coding agent:

${fence('text', START_PROMPT)}

## Catalog

${CATEGORIES.map((category) => {
  const entries = packagesIn(category.id);
  return [
    `### [${category.title}](${SITE_URL}/${category.id}.md) (${entries.length})`,
    '',
    ...entries.map((pkg) => `- [${pkg.slug}](${SITE_URL}${markdownPath(pkg)}): ${pkg.tagline}`),
  ].join('\n');
}).join('\n\n')}

## Ways in

${endpointsTable()}
`;
}

export function categoryMarkdown(id: CategoryId): string {
  const category = categoryMeta(id);
  const entries = packagesIn(id);
  return `${frontmatter({
    title: `${category.title} · ${SITE.name}`,
    description: category.description,
    canonical: `${SITE_URL}/${id}/`,
  })}# ${category.title}

${category.description}

${plural(entries.length, 'package')} in \`${id}/\`. Each entry links to its Markdown page.

${entries.map(packageListItem).join('\n')}

---

Other categories: ${CATEGORIES.filter((other) => other.id !== id)
    .map((other) => `[${other.title}](${SITE_URL}/${other.id}.md)`)
    .join(' · ')}
Agent guide and full catalog: ${SITE_URL}/start.md
`;
}

export function agentsMarkdown(): string {
  return `${frontmatter({
    title: `For agents · ${SITE.name}`,
    description: 'Every way an AI agent can reach the Open Control Tools catalog.',
    canonical: `${SITE_URL}/agents/`,
  })}# For agents

Every way an AI agent can reach the ${SITE.name} catalog. Everything here is public and read-only, needs no authentication, and is generated from the same catalog on every deploy.

## Any agent that can read a URL

Paste this into Grok Build, Grok Bot, T3 Code, Codex, Antigravity CLI, Copilot, or anything else that can fetch a page:

${fence('text', START_PROMPT)}

${SITE_URL}/start.md is the agent guide: how to choose a package, check out only that package, run it safely, and what not to do. Every package has a page an agent can be pointed at directly, for example:

${fence('text', packagePrompt(getPackage('go-go-okta-inspector') ?? packages[0]))}

## Markdown for every page

Every HTML page has a Markdown twin. Append \`.md\` to the path (\`/\` is \`/index.md\`), or send \`Accept: text/markdown\` and the same URL answers in Markdown:

${fence('bash', `curl -H "Accept: text/markdown" ${SITE_URL}/auditors/duo-audit/`)}

${SITE_URL}/llms.txt indexes the Markdown pages; ${SITE_URL}/llms-full.txt is the whole catalog in one file.

## MCP server

\`${MCP_URL}\`: remote, stateless, read-only, Streamable HTTP, no authentication.

| Tool | What it does |
| --- | --- |
${MCP_TOOLS.map((tool) => `| \`${tool.name}\` | ${tool.summary} |`).join('\n')}

${mcpSetup()}

Server card: ${SITE_URL}/.well-known/mcp/server-card.json

## Agent Skills

Install the \`openctrl\` skill so an agent knows this catalog in every session:

${fence('bash', skillInstallCommand(OPENCTRL_SKILL))}

The repository ships ${skills.length} skills in total. ${SITE_URL}/.well-known/agent-skills/index.json lists each one with a download URL and SHA-256 digest (Agent Skills Discovery 0.2.0):

${skills.map((skill) => `- \`${skill.name}\`, from [${skill.package}](${SITE_URL}/${getPackage(skill.package)?.path}.md). \`${skillInstallCommand(skill)}\``).join('\n')}

## JSON API

No API key is needed and CORS is open. ${SITE_URL}/openapi.json describes the endpoints.

${fence(
  'bash',
  `curl ${SITE_URL}/api/v1/catalog.json
curl ${SITE_URL}/api/v1/packages/oscal-cli.json
curl "${SITE_URL}/api/v1/search?q=okta+fedramp&limit=3"`,
)}

\`${SITE_URL}/.well-known/search?q=<query>\` answers the same search in Markdown.

## Browser agents (WebMCP)

Every page registers tools with \`document.modelContext\`, so an agent sharing the browser can use the site without reading the screen:

${WEBMCP_TOOLS.map((tool) => `- \`${tool.name}\`: ${tool.summary}`).join('\n')}

## Discovery

| Document | URL |
| --- | --- |
| robots.txt with AI crawler rules and Content Signals | ${SITE_URL}/robots.txt |
| Sitemap | ${SITE_URL}/sitemap.xml |
| API catalog (RFC 9727) | ${SITE_URL}/.well-known/api-catalog |
| MCP server card | ${SITE_URL}/.well-known/mcp/server-card.json |
| Agent Skills index | ${SITE_URL}/.well-known/agent-skills/index.json |
| ARD capability manifest | ${SITE_URL}/.well-known/ai-catalog.json |
| OpenAPI 3.1 | ${SITE_URL}/openapi.json |

The home page also sends \`Link\` headers for the API catalog, the OpenAPI description, this page, and llms.txt.
`;
}

// --- llms.txt --------------------------------------------------------------------------------------

export function llmsTxt(): string {
  return `# ${SITE.name}

> ${SITE.description}

${packages.length} ${SITE.license}-licensed packages in one repository (${REPO.url}). Agents: read the agent guide first; it explains how to choose a package, check out only that package, and run it safely.

## Start here

- [Agent guide](${SITE_URL}/start.md): how to help a person pick, install, and run a package, with the full catalog
- [For agents](${SITE_URL}/agents.md): MCP server, skills, JSON API, search, and WebMCP details
- [Catalog as JSON](${SITE_URL}/api/v1/catalog.json): every package with tags, quickstart, and links
- [Search](${SITE_URL}/.well-known/search?q=fedramp): Markdown search results for a query

${CATEGORIES.map((category) =>
  [
    `## ${category.title}`,
    '',
    ...packagesIn(category.id).map((pkg) => `- [${pkg.slug}](${SITE_URL}${markdownPath(pkg)}): ${pkg.tagline}`),
  ].join('\n'),
).join('\n\n')}

## Optional

- [Everything in one file](${SITE_URL}/llms-full.txt): the agent guide plus every package page and README
- [OpenAPI description](${SITE_URL}/openapi.json)
- [Agent Skills index](${SITE_URL}/.well-known/agent-skills/index.json)
- [MCP server card](${SITE_URL}/.well-known/mcp/server-card.json)
- [Source repository](${REPO.url})
`;
}

export function llmsFullTxt(): string {
  const body = startMarkdown().replace(/^---\n[\s\S]*?\n---\n\n?/, '');
  const pages = packages.map(
    (pkg) => `<!-- ${SITE_URL}${markdownPath(pkg)} -->\n\n${packageMarkdown(pkg, { frontmatter: false })}`,
  );
  return `${body}\n\n---\n\n# Package pages\n\n${pages.join('\n\n---\n\n')}`;
}

// --- Search results ----------------------------------------------------------------------------------

export function searchMarkdown(query: string, hits: SearchHit<CatalogPackage>[]): string {
  const safeQuery = query.replace(/[\r\n]+/g, ' ').trim();
  const head = `# Search results for: "${safeQuery}"`;
  if (!safeQuery) {
    return `${head}\n\nNo query given. Add \`?q=\` with keywords, for example ${SITE_URL}/.well-known/search?q=okta+fedramp\n\nThe full catalog is at ${SITE_URL}/start.md\n`;
  }
  if (hits.length === 0) {
    return `${head}\n\nNo package in the catalog matches. That usually means Open Control Tools has nothing for this yet. Tell the user so rather than substituting an unrelated package.\n\nBrowse all ${packages.length} packages: ${SITE_URL}/start.md\n`;
  }
  return `${head}\n\n${plural(hits.length, 'package')} from the ${SITE.name} catalog, best match first. Read a package's page before running anything from it.\n\n${hits
    .map((hit) => packageListItem(hit.item))
    .join('\n')}\n\nFull catalog and agent guide: ${SITE_URL}/start.md\n`;
}

export function notFoundMarkdown(path: string): string {
  return `# Not found\n\nThere is nothing at \`${path.replace(/[`\r\n]/g, '')}\` on ${SITE_URL}.\n\n- Agent guide and full catalog: ${SITE_URL}/start.md\n- Search: ${SITE_URL}/.well-known/search?q=<query>\n- Package pages live at ${SITE_URL}/<category>/<slug>.md, where category is one of ${CATEGORIES.map((category) => category.id).join(', ')}.\n`;
}
