import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getPackage, packages, skillInstallCommand, skills } from '../src/lib/catalog';
import { agentsMarkdown, categoryMarkdown, homeMarkdown, llmsFullTxt, llmsTxt, packageBrief, packageMarkdown, portableReadme, startMarkdown } from '../src/lib/documents';
import { aiCatalog, apiCatalog, htmlPaths, markdownTwin, mcpServerCard, openApi, robotsTxt, sitemapXml } from '../src/lib/discovery';
import { codeBlockHtml, inlineHtml, renderMarkdown } from '../src/lib/render';
import { CATEGORIES, SITE_URL } from '../src/lib/site';
import { MCP_TOOLS } from '../src/lib/tool-specs';
import type { CatalogPackage } from '../src/lib/types';

const APP = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const documents: [string, string][] = [
  ['start.md', startMarkdown()],
  ['index.md', homeMarkdown()],
  ['agents.md', agentsMarkdown()],
  ['llms.txt', llmsTxt()],
  ...CATEGORIES.map((category) => [`${category.id}.md`, categoryMarkdown(category.id)] as [string, string]),
  ...packages.map((pkg) => [`${pkg.path}.md`, packageMarkdown(pkg, { readme: false })] as [string, string]),
];

describe('agent documents', () => {
  it.each(documents)('%s has no template leaks', (_name, body) => {
    expect(body).not.toMatch(/undefined|\[object Object\]|NaN/);
    expect(body.endsWith('\n')).toBe(true);
  });

  it('the agent guide links every package page and names every MCP tool', () => {
    const guide = startMarkdown();
    for (const pkg of packages) expect(guide).toContain(`${SITE_URL}/${pkg.path}.md`);
    for (const tool of MCP_TOOLS) expect(guide).toContain(`\`${tool.name}\``);
    expect(guide).toContain('git sparse-checkout set <category>/<slug>');
  });

  it('llms.txt follows the llmstxt.org shape and links every package', () => {
    const body = llmsTxt();
    expect(body).toMatch(/^# Open Control Tools\n\n> /);
    for (const pkg of packages) expect(body).toContain(`](${SITE_URL}/${pkg.path}.md)`);
    expect(llmsFullTxt()).toContain('# Package pages');
  });

  it('checkout instructions include what a package reads outside its own directory', () => {
    // The site builds from every package's README, so a sparse checkout of apps/openctrl alone cannot build.
    const site = packageMarkdown(getPackage('openctrl')!);
    expect(site).toContain('git clone --depth 1 https://github.com/ethanolivertroy/open-ctrl-tools.git\ncd open-ctrl-tools/apps/openctrl');
    expect(site).not.toContain('sparse-checkout');

    // The video demos copy fonts from apps/myctrl.
    for (const slug of ['cmvp-mirror-demo', 'myctrl-new-ui-demo']) {
      const pkg = getPackage(slug)!;
      expect(packageMarkdown(pkg), slug).toContain(`git sparse-checkout set ${pkg.path} apps/myctrl\ncd ${pkg.path}`);
    }

    // Everything else stays a single-directory sparse checkout.
    const plain = getPackage('oscal-cli')!;
    expect(packageMarkdown(plain)).toContain(`git sparse-checkout set ${plain.path}\ncd ${plain.path}`);
  });

  it('package pages carry the quickstart, the caveats, and the README', () => {
    const pkg = getPackage('go-go-okta-inspector')!;
    const page = packageMarkdown(pkg);
    expect(page).toMatch(/^---\ntitle: /);
    expect(page).toContain('agent:\n  instructions:');
    expect(page).toContain(`git sparse-checkout set ${pkg.path}`);
    expect(page).toContain('Know this first:');
    for (const step of pkg.quickstart) expect(page).toContain(step.code);
    expect(page).toContain('The package README follows');
    expect(packageMarkdown(pkg, { readme: false })).not.toContain('The package README follows');
  });

  it('gives every skill an install command the skills CLI can resolve', () => {
    for (const skill of skills) {
      const command = skillInstallCommand(skill);
      expect(command).toContain(`--skill ${skill.name}`);
      if (!skill.path.startsWith('skills/')) expect(command).toContain(`/tree/main/${skill.path.replace(/\/skills\/[^/]+$/, '')} `);
    }
  });
});

describe('README links', () => {
  const sample = (readme: string): CatalogPackage => ({ ...getPackage('duo-audit')!, readme });

  it('points relative links at GitHub and leaves absolute ones alone', () => {
    const out = portableReadme(sample('[guide](docs/guide.md) [dir](./scripts) [abs](https://example.com/x) [anchor](#usage)\n![shot](./shot.png)'));
    expect(out).toContain('(https://github.com/ethanolivertroy/open-ctrl-tools/blob/main/auditors/duo-audit/docs/guide.md)');
    expect(out).toContain('(https://github.com/ethanolivertroy/open-ctrl-tools/tree/main/auditors/duo-audit/scripts)');
    expect(out).toContain('(https://example.com/x)');
    expect(out).toContain('(#usage)');
    expect(out).toContain('(https://raw.githubusercontent.com/ethanolivertroy/open-ctrl-tools/main/auditors/duo-audit/shot.png)');
  });

  it('keeps links to sibling packages on this site', () => {
    const readme = '[successor](../go-go-okta-inspector) and [root](../../README.md)';
    expect(portableReadme(sample(readme), 'markdown')).toContain(`(${SITE_URL}/auditors/go-go-okta-inspector.md)`);
    expect(portableReadme(sample(readme), 'html')).toContain('(/auditors/go-go-okta-inspector/)');
    expect(portableReadme(sample(readme))).toContain('/blob/main/README.md)');
  });

  it('never rewrites inside code fences', () => {
    const readme = 'text [a](a.md)\n```bash\necho "[b](b.md)" src="c.png"\n```\n<img src="d.png">';
    const out = portableReadme(sample(readme));
    expect(out).toContain('echo "[b](b.md)" src="c.png"');
    expect(out).toContain('<img src="https://raw.githubusercontent.com/');
  });

  it('renders to HTML with copyable code blocks and no scripts', () => {
    const html = renderMarkdown('# Title\n\n```bash\nnpm test\n```\n\n<script>alert(1)</script>\n\n| a | b |\n| - | - |\n| 1 | 2 |');
    expect(html).toContain('<h1 id="title">Title</h1>');
    expect(html).toContain('data-copy');
    expect(html).toContain('<div class="table-scroll"><table>');
    expect(html).not.toContain('<script');
  });
});

describe('discovery documents', () => {
  it('maps every HTML page to a Markdown twin', () => {
    expect(markdownTwin('/')).toBe('/index.md');
    expect(markdownTwin('/agents/')).toBe('/agents.md');
    expect(markdownTwin('/auditors')).toBe('/auditors.md');
    expect(markdownTwin('/auditors/duo-audit/')).toBe('/auditors/duo-audit.md');
    expect(markdownTwin('/auditors/nope/')).toBeNull();
    expect(markdownTwin('/start.md')).toBeNull();
    expect(markdownTwin('/api/v1/catalog.json')).toBeNull();
    for (const path of htmlPaths()) expect(markdownTwin(path), path).not.toBeNull();
  });

  it('robots.txt welcomes AI crawlers and declares content signals', () => {
    const robots = robotsTxt();
    expect(robots).toContain('User-agent: *');
    for (const agent of ['GPTBot', 'OAI-SearchBot', 'ClaudeBot', 'Claude-SearchBot', 'PerplexityBot', 'Google-Extended']) {
      expect(robots).toContain(`User-agent: ${agent}`);
    }
    expect(robots).toMatch(/Content-Signal: .*search=yes/);
    expect(robots).toContain(`Sitemap: ${SITE_URL}/sitemap.xml`);
    expect(robots).not.toContain('Disallow');
  });

  it('sitemap lists every page', () => {
    const xml = sitemapXml();
    for (const path of htmlPaths()) expect(xml).toContain(`<loc>${SITE_URL}${path}</loc>`);
  });

  it('MCP server card names the endpoint and tools', () => {
    const card = mcpServerCard();
    expect(card.serverInfo).toMatchObject({ name: 'openctrl' });
    expect(card.serverInfo.version).toMatch(/^\d+\.\d+\.\d+$/);
    expect(card.transport).toEqual({ type: 'streamable-http', endpoint: `${SITE_URL}/mcp` });
    expect(card.capabilities).toHaveProperty('tools');
    expect(card.tools.map((tool) => tool.name)).toEqual(MCP_TOOLS.map((tool) => tool.name));
  });

  it('API catalog is an RFC 9727 linkset', () => {
    const { linkset } = apiCatalog();
    expect(linkset.length).toBeGreaterThan(0);
    for (const entry of linkset) {
      expect(entry.anchor).toMatch(/^https:\/\//);
      expect(entry['service-desc'][0].href).toMatch(/^https:\/\//);
      expect(entry['service-doc'][0].href).toMatch(/^https:\/\//);
    }
  });

  it('ARD manifest entries each carry exactly one of url or data', () => {
    const manifest = aiCatalog();
    expect(manifest.specVersion).toBeTruthy();
    expect(manifest.host.identifier).toBe('did:web:openctrl.tools');
    for (const entry of manifest.entries as Record<string, unknown>[]) {
      expect(entry.identifier).toMatch(/^urn:air:openctrl\.tools:[a-z]+:[a-z]+$/);
      expect(Boolean(entry.url) !== Boolean(entry.data)).toBe(true);
      expect((entry.representativeQueries as string[]).length).toBeGreaterThanOrEqual(2);
    }
  });

  it('OpenAPI describes every API path', () => {
    const spec = openApi();
    expect(spec.openapi).toBe('3.1.0');
    expect(Object.keys(spec.paths)).toEqual(['/api/v1/catalog.json', '/api/v1/packages/{slug}.json', '/api/v1/search', '/.well-known/search']);
  });
});

describe('browser bundle', () => {
  it('never pulls in the full catalog', () => {
    // src/scripts/site.ts and everything it imports must stay free of README text.
    for (const file of ['src/scripts/site.ts', 'src/lib/search.ts', 'src/lib/clients.ts', 'src/lib/site.ts', 'src/lib/tool-specs.ts']) {
      const source = readFileSync(resolve(APP, file), 'utf8');
      expect(source, file).not.toMatch(/from ['"][^'"]*(\/catalog|\/documents|\/api|\/discovery|generated\/)[^'"]*['"]/);
    }
  });
});

describe('catalog text on package pages', () => {
  it('turns code marks into code and leaves globs and placeholders alone', () => {
    expect(inlineHtml('Run `npm test`, then open audit_<timestamp>/*.json')).toBe(
      'Run <code class="nb">npm test</code>, then open audit_&lt;timestamp&gt;/*.json',
    );
  });

  it('keeps a control catalog number on one line', () => {
    expect(inlineHtml('FedRAMP and NIST 800-53')).toBe('FedRAMP and NIST <span class="nb">800-53</span>');
  });

  it('says something about remote changes for every package', () => {
    for (const pkg of packages) expect(packageBrief(pkg)).toContain('- **Remote changes:** ');
  });

  it('keeps wrapped flags whole without changing the text that gets copied', () => {
    const html = codeBlockHtml('npx skills add owner/repo --skill openctrl', 'bash');
    expect(html).toContain('<span class="nb">--skill</span>');
    expect(html.replace(/<[^>]+>/g, '')).toContain('npx skills add owner/repo --skill openctrl');
  });
});
