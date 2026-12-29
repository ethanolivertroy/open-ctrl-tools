/**
 * Shared utilities for rendering framework and control data as Markdown.
 * Used by llms.txt, llms-full.txt, and per-framework .md endpoints.
 */

import { FRAMEWORK_COMPARISON_URL } from './compliance-explorer/framework-comparison';
import { getFedRamp20xMarkdownNotice } from '@/data/fedramp-20x-class-guidance';
import {
  getAllFrameworkIds,
  getFrameworkConfig,
  getAllControls,
  getAllFamilies,
  getControlsByFamily,
  getBasePath,
} from '@/data/controls';
import {
  getFrameworkData,
  getFrameworks,
  getRiskLists,
  hasFrameworkData,
} from '@/data/frameworks';
import {
  CROSSWALK_REGISTRY,
  hasFrameworkCrosswalk,
  getFrameworkCrosswalkTargets,
} from '@/data/crosswalk';
import {
  TECHNOLOGY_CATEGORIES,
  getTechnologiesByCategory,
  getTechnologyPath,
} from '@/data/technology-guides';

const SITE_URL = 'https://myctrl.tools';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function licenseLabel(license: string): string {
  switch (license) {
    case 'public-domain': return 'Public Domain';
    case 'open-license': return 'Open License';
    case 'cc-by-nd':
    case 'cc-by-nd-4.0': return 'CC BY-ND 4.0';
    case 'cc-by-nc-sa': return 'CC BY-NC-SA 4.0';
    case 'cc-by-4.0': return 'CC BY 4.0';
    case 'proprietary': return 'Proprietary';
    default: return license;
  }
}

/** Get non-TBD frameworks sorted by name */
function getActiveFrameworks() {
  return getFrameworks()
    .filter(c => !c.tags?.includes('TBD'))
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Get non-TBD risk lists sorted by name */
function getActiveRiskLists() {
  return getRiskLists()
    .filter(c => !c.tags?.includes('TBD'))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function controlCount(frameworkId: string): number {
  try {
    return getAllControls(frameworkId).length;
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------------------
// Per-framework full markdown (for /frameworks/{slug}.md)
// ---------------------------------------------------------------------------

export function renderFrameworkMarkdown(frameworkId: string): string {
  const config = getFrameworkConfig(frameworkId);
  const loaded = hasFrameworkData(frameworkId);
  const data = getFrameworkData(frameworkId);
  const controls = getAllControls(frameworkId);
  const families = getAllFamilies(frameworkId);
  const basePath = getBasePath(frameworkId);

  const lines: string[] = [];

  // Header
  lines.push(`# ${config.name}${config.version ? ` (${config.version})` : ''}`);
  lines.push('');
  lines.push(`> ${config.description}`);
  lines.push('');

  // Metadata
  if (config.dataSource) {
    lines.push(`- **Data Source:** ${config.dataSource.name}${config.dataSource.version ? ` ${config.dataSource.version}` : ''}`);
  }
  lines.push(`- **License:** ${licenseLabel(config.license)}`);
  if (config.officialUrl) {
    lines.push(`- **Official URL:** ${config.officialUrl}`);
  }
  if (loaded) {
    lines.push(`- **${config.itemLabel.charAt(0).toUpperCase() + config.itemLabel.slice(1)}:** ${controls.length}`);
  } else {
    lines.push(`- **Availability:** External reference (not redistributed; visit official source or load a licensed copy locally at \`src/data/local/${frameworkId}.json\` using \`skills/myctrl-local-standards/SKILL.md\`)`);
  }
  if (config.tags?.length) {
    lines.push(`- **Categories:** ${config.tags.filter(t => t !== 'TBD').join(', ')}`);
  }
  lines.push(`- **Browse:** ${SITE_URL}${basePath}/${frameworkId}`);
  lines.push('');

  if (frameworkId === 'fedramp-20x-ksi') {
    lines.push(getFedRamp20xMarkdownNotice());
    lines.push('');
  }

  // Families with control tables
  if (loaded && families.length > 0) {
    lines.push(`## ${config.familyLabel === 'Family' ? 'Families' : config.familyLabel + 's'}`);
    lines.push('');

    for (const family of families) {
      const familyControls = getControlsByFamily(frameworkId, family);
      const familyName = data.families?.[family] || family;
      const displayName = familyName !== family ? `${familyName} (${family})` : family;

      lines.push(`### ${displayName} — ${familyControls.length} ${config.itemLabel}`);
      lines.push('');
      lines.push(`| ID | Title |`);
      lines.push(`|----|-------|`);

      for (const control of familyControls) {
        // Escape pipes in titles
        const title = (control.title || '').replace(/\|/g, '\\|');
        lines.push(`| ${control.control_id} | ${title} |`);
      }

      lines.push('');
    }
  }

  // Crosswalk info
  if (hasFrameworkCrosswalk(frameworkId)) {
    const targets = getFrameworkCrosswalkTargets(frameworkId);
    if (targets.length > 0) {
      lines.push('## Cross-Framework Mappings');
      lines.push('');
      const targetNames = targets.map(t => {
        try {
          return getFrameworkConfig(t).name;
        } catch {
          return t;
        }
      });
      lines.push(`This framework has mappings to: ${targetNames.join(', ')}.`);
      lines.push('');
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Compact framework summary (for llms-full.txt)
// ---------------------------------------------------------------------------

export function renderFrameworkSummary(frameworkId: string): string {
  const config = getFrameworkConfig(frameworkId);
  const loaded = hasFrameworkData(frameworkId);
  const data = getFrameworkData(frameworkId);
  const controls = getAllControls(frameworkId);
  const families = getAllFamilies(frameworkId);

  const lines: string[] = [];

  lines.push(`## ${config.name}${config.version ? ` (${config.version})` : ''}`);
  lines.push('');
  lines.push(config.description);
  const countPart = loaded ? `${controls.length} ${config.itemLabel}` : 'External reference (load locally)';
  lines.push(`${countPart} | ${licenseLabel(config.license)}${config.tags?.length ? ` | Tags: ${config.tags.filter(t => t !== 'TBD').join(', ')}` : ''}`);
  if (config.officialUrl) {
    lines.push(`Official: ${config.officialUrl}`);
  }

  // Family summary (just names and counts, no control tables)
  if (loaded && families.length > 0) {
    const familySummaries = families.map(f => {
      const name = data.families?.[f] || f;
      const count = getControlsByFamily(frameworkId, f).length;
      return `${name} (${count})`;
    });
    lines.push(`Families: ${familySummaries.join(', ')}`);
  }

  lines.push('');
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// llms.txt index
// ---------------------------------------------------------------------------

export function renderLlmsTxt(): string {
  const frameworks = getActiveFrameworks();
  const riskLists = getActiveRiskLists();

  const lines: string[] = [];

  // H1 + summary blockquote (required by spec)
  lines.push('# myctrl.tools');
  lines.push('');
  lines.push('> Browse and compare 80+ built-in public-domain and open-license security frameworks, plus official source references and BYO local overlay support for commercial standards.');
  lines.push('');

  // Detail paragraph
  lines.push('myctrl.tools is a searchable, static reference for security engineers and GRC professionals. Built-in control catalogs ship exclusively from U.S. federal, state, international public-domain, and permissive open-license publications. Copyrighted and restricted standards forward to their official sources and can be loaded locally via `src/data/local/`.');
  lines.push('');

  // Instructions for AI Assistants
  lines.push('## Instructions for AI Assistants');
  lines.push('');
  lines.push('- Always verify control text, parameters, and enhancements from `/frameworks/{framework}/{control-slug}.md` or via the read-only MCP endpoint before citing.');
  lines.push('- Prefer `.md` endpoints over HTML, or pass `Accept: text/markdown` directly on `/frameworks/{framework}/{control-slug}`.');
  lines.push('- Approximately 27 commercial standards (ISO/IEC 27001, SOC 2, PCI DSS full text, CSA CCM) are external-only references — cite IDs, official publisher URLs, and published public-domain crosswalks only unless local files exist in `src/data/local/`.');
  lines.push('');

  // Agent API & Static Endpoints section
  lines.push('## Agent API & MCP Discovery');
  lines.push('');
  lines.push(`- [Agent Skill (${SITE_URL}/SKILL.md)](${SITE_URL}/SKILL.md): Portable SKILL.md specification for Grok Build, Codex, Antigravity CLI, and other agents`);
  lines.push(`- [Agent Skills Index (${SITE_URL}/.well-known/agent-skills/index.json)](${SITE_URL}/.well-known/agent-skills/index.json): Machine-readable skills manifest with SHA-256 digest`);
  lines.push(`- [Read-Only MCP Server (${SITE_URL}/mcp)](${SITE_URL}/mcp): Streamable HTTP MCP server exposing \`list_frameworks\`, \`get_control\`, \`get_crosswalk\`, and \`search_controls\``);
  lines.push(`- [Static API Reference (${SITE_URL}/agent-api.md)](${SITE_URL}/agent-api.md): Full endpoint documentation and curl workflows ([HTML](${SITE_URL}/agent-api))`);
  lines.push(`- Individual controls: \`${SITE_URL}/frameworks/{framework}/{control-slug}.md\` (e.g. [${SITE_URL}/frameworks/nist-800-53-r5/ac-2.md](${SITE_URL}/frameworks/nist-800-53-r5/ac-2.md))`);
  lines.push(`- Control families: \`${SITE_URL}/frameworks/{framework}/family/{family}.md\` (e.g. [${SITE_URL}/frameworks/nist-800-53-r5/family/ac.md](${SITE_URL}/frameworks/nist-800-53-r5/family/ac.md))`);
  lines.push(`- Individual risk entries: \`${SITE_URL}/risk-lists/{risklist}/{risk-slug}.md\``);
  lines.push(`- Individual playbooks: \`${SITE_URL}/playbooks/{technology}.md\`, \`${SITE_URL}/playbooks/cloud/{platform}/{section}.md\`, \`${SITE_URL}/playbooks/ai/{platform}/{section}.md\``);
  lines.push(`- Static JSON catalog: [${SITE_URL}/data/frameworks/manifest.json](${SITE_URL}/data/frameworks/manifest.json), \`${SITE_URL}/data/frameworks/{framework}.json\`, [${SITE_URL}/api/search/crosswalk-index.json](${SITE_URL}/api/search/crosswalk-index.json)`);
  lines.push('');

  // Frameworks section
  lines.push('## Frameworks');
  lines.push('');
  for (const fw of frameworks) {
    const count = controlCount(fw.id);
    const countLabel = hasFrameworkData(fw.id) && count > 0
      ? `: ${count} ${fw.itemLabel}`
      : ' (external reference · load locally)';
    lines.push(`- [${fw.name}](${SITE_URL}/frameworks/${fw.id}.md)${countLabel} — ${fw.description}`);
  }
  lines.push('');

  // Risk Lists section
  if (riskLists.length > 0) {
    lines.push('## Risk Lists');
    lines.push('');
    for (const rl of riskLists) {
      const count = controlCount(rl.id);
      const countLabel = count > 0 ? `: ${count} ${rl.itemLabel}` : '';
      lines.push(`- [${rl.name}](${SITE_URL}/risk-lists/${rl.id}.md)${countLabel} — ${rl.description}`);
    }
    lines.push('');
  }

  // Features section
  lines.push('## Features');
  lines.push('');
  lines.push(`- [Cross-Framework Mappings](${SITE_URL}/crosswalk.md): Browse mappings between frameworks (NIST ↔ CSF, AI RMF ↔ ISO 42001, etc.)`);
  lines.push(`- [Playbooks](${SITE_URL}/playbooks.md): Implementation playbooks with verification commands for IAM, cloud, containers, DevSecOps, and AI platforms`);
  lines.push(`- [Framework Comparison](${SITE_URL}/compare.md): Side-by-side framework comparison tool`);
  lines.push('');

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// llms-full.txt (framework summaries only, no individual controls)
// ---------------------------------------------------------------------------

export function renderLlmsFullTxt(): string {
  const allIds = getAllFrameworkIds();
  const activeIds = allIds.filter(id => {
    try {
      const config = getFrameworkConfig(id);
      return !config.tags?.includes('TBD');
    } catch {
      return false;
    }
  });

  const lines: string[] = [];

  // Header
  lines.push('# myctrl.tools — Full Documentation');
  lines.push('');
  lines.push('> Complete framework catalog for LLM consumption. For individual control listings, see the per-framework markdown files linked from llms.txt.');
  lines.push('');
  lines.push('myctrl.tools is a searchable, static reference for security engineers and GRC professionals. It covers US Federal, international, AI/ML, privacy, and enterprise frameworks with cross-framework mappings and technology-specific playbooks.');
  lines.push('');
  lines.push('---');
  lines.push('');

  // Each framework summary
  for (const id of activeIds) {
    try {
      lines.push(renderFrameworkSummary(id));
    } catch {
      // Skip frameworks that fail to load
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Crosswalk summary markdown
// ---------------------------------------------------------------------------

export function renderCrosswalkMarkdown(): string {
  const lines: string[] = [];

  lines.push('# Cross-Framework Mappings');
  lines.push('');
  lines.push('> Browse and navigate mappings between security and compliance frameworks.');
  lines.push('');
  lines.push(`Browse mappings in Explore: ${SITE_URL}/explore/#mappings`);
  lines.push('');
  lines.push('## Available Mapping Pairs');
  lines.push('');
  lines.push('| Source Framework | Target Framework |');
  lines.push('|-----------------|-----------------|');

  for (const pair of CROSSWALK_REGISTRY) {
    let nameA = pair.aName;
    let nameB = pair.bName;
    try { nameA = getFrameworkConfig(pair.a).name; } catch { /* keep registry name */ }
    try { nameB = getFrameworkConfig(pair.b).name; } catch { /* keep registry name */ }
    lines.push(`| ${nameA} | ${nameB} |`);
  }

  lines.push('');
  lines.push('All mappings are bidirectional — you can navigate from either framework to the other.');
  lines.push('');

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Playbooks summary markdown
// ---------------------------------------------------------------------------

export function renderPlaybooksMarkdown(): string {
  const lines: string[] = [];

  lines.push('# Playbooks');
  lines.push('');
  lines.push('> Security implementation and verification playbooks organized by domain. Each playbook aggregates authoritative sources with practical verification commands.');
  lines.push('');
  lines.push(`Browse interactively: ${SITE_URL}/playbooks`);
  lines.push('');

  for (const category of TECHNOLOGY_CATEGORIES) {
    if (!category.path) continue;
    const techs = getTechnologiesByCategory(category.id);

    lines.push(`## ${category.name}`);
    lines.push('');
    lines.push(category.description);
    lines.push('');

    if (techs.length > 0) {
      for (const tech of techs) {
        const path = getTechnologyPath(tech);
        const vendor = tech.vendor ? ` (${tech.vendor})` : '';
        lines.push(`- **${tech.name}**${vendor}: ${tech.description} ([Markdown](${SITE_URL}${path}.md) | [HTML](${SITE_URL}${path}))`);
        if (tech.sections && tech.sections.length > 0) {
          for (const sec of tech.sections) {
            lines.push(`  - [${sec.title}](${SITE_URL}${path}/${sec.id}.md): ${sec.description}`);
          }
        }
      }
      lines.push('');
    }
  }

  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Compare page markdown
// ---------------------------------------------------------------------------

export function renderCompareMarkdown(): string {
  return `# Framework Comparison

> Side-by-side comparison of security and compliance frameworks.

Compare up to three frameworks in [Explore](${SITE_URL}${FRAMEWORK_COMPARISON_URL}). Ask “Compare GDPR and HIPAA” or choose frameworks from the picker.

The comparison includes versions, control counts, family breakdowns, available control mappings, and CSV and JSON exports.

All ${getActiveFrameworks().length} frameworks and ${getActiveRiskLists().length} risk lists are available for comparison.
`;
}
