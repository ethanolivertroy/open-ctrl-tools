import type {
  AuthoritativeSource,
  ConfigExample,
  ControlMapping,
  RscContentBlock,
  RscServiceData,
  TechCommand,
  TechResponsibilitySection,
  TechnologyGuide,
  TechnologyGuidePlaybook,
  TechnologyGuideSection,
  TechnologyGuideTool,
} from '@/data/types';
import {
  getCategoryMeta,
  getOverviewContent,
  getSectionContent,
  getTechnologyPath,
} from '@/data/technology-guides';
import { getFrameworkConfig } from '@/data/framework-configs';

function decodeBasicEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function htmlToMarkdownText(html: string): string {
  return decodeBasicEntities(
    html
      .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
      .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
      .replace(/<(strong|b)[^>]*>([\s\S]*?)<\/\1>/gi, '**$2**')
      .replace(/<(em|i)[^>]*>([\s\S]*?)<\/\1>/gi, '*$2*')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function appendExamples(lines: string[], examples: ConfigExample[]): void {
  for (const ex of examples) {
    const title = ex.comparisonTitle || ex.title;
    if (title) {
      lines.push(`#### ${title}`, '');
    }
    if (ex.discussion) {
      lines.push(ex.discussion.trim(), '');
    }
    const lang = ex.language || 'text';
    lines.push(`\`\`\`${lang}`, ex.code.trimEnd(), '```', '');
    if (ex.source) {
      lines.push(
        ex.sourceUrl
          ? `*Source: [${ex.source}](${ex.sourceUrl})*`
          : `*Source: ${ex.source}*`,
        '',
      );
    }
  }
}

function appendCommands(lines: string[], commands: TechCommand[]): void {
  if (commands.length === 0) return;
  lines.push('## Verification Commands', '');
  for (const cmd of commands) {
    const meta = [cmd.type.toUpperCase(), cmd.group, cmd.scope].filter(Boolean).join(' · ');
    lines.push(`### ${cmd.description}`, '');
    if (meta) {
      lines.push(`*${meta}*`, '');
    }
    lines.push('```bash', cmd.command.trim(), '```', '');
    if (cmd.notes) {
      lines.push(`> ${cmd.notes}`, '');
    }
  }
}

function appendSources(lines: string[], sources: AuthoritativeSource[]): void {
  if (sources.length === 0) return;
  lines.push('## Authoritative Sources', '');
  for (const src of sources) {
    const titleSuffix = src.section ? ` (${src.section})` : '';
    lines.push(`### ${src.title}${titleSuffix}`, '');
    lines.push(`- **Type:** ${src.type}`);
    lines.push(`- **Primary URL:** ${src.url}`);
    if (src.additionalUrls && src.additionalUrls.length > 0) {
      for (const extra of src.additionalUrls) {
        lines.push(`- **${extra.label}:** ${extra.url}`);
      }
    }
    lines.push('', src.summary.trim(), '');
    if (src.configExamples && src.configExamples.length > 0) {
      appendExamples(lines, src.configExamples);
    }
  }
}

function appendResponsibilities(
  lines: string[],
  responsibilities: TechResponsibilitySection[],
): void {
  if (responsibilities.length === 0) return;
  lines.push('## Configuration Responsibilities', '');
  for (const section of responsibilities) {
    lines.push(`### ${section.title}`, '');
    if (section.description) {
      lines.push(section.description.trim(), '');
    }
    for (const item of section.items) {
      const controls =
        item.controls && item.controls.length > 0
          ? ` *(${item.controls.join(', ')})*`
          : '';
      lines.push(`- **${item.title}**${controls}${item.description ? `: ${item.description}` : ''}`);
    }
    lines.push('');
  }
}

function appendControlMappings(lines: string[], mappings: ControlMapping[]): void {
  if (mappings.length === 0) return;
  lines.push('## Mapped Security Controls', '');
  for (const mapping of mappings) {
    const cfg = getFrameworkConfig(mapping.frameworkId);
    const label = cfg?.name ?? mapping.frameworkId;
    lines.push(`- **${label}** (\`${mapping.frameworkId}\`): ${mapping.controlIds.join(', ')}`);
  }
  lines.push('');
}

function appendTools(lines: string[], tools: TechnologyGuideTool[]): void {
  if (tools.length === 0) return;
  lines.push('## Open Source Tools', '');
  for (const tool of tools) {
    lines.push(`### ${tool.name}`, '');
    lines.push(tool.summary.trim(), '');
    if (tool.repo) lines.push(`- **Repository:** https://github.com/${tool.repo}`);
    if (tool.url) lines.push(`- **URL:** ${tool.url}`);
    if (tool.quickCommand) {
      lines.push('', '```bash', tool.quickCommand.trim(), '```', '');
    }
    if (tool.notes) {
      lines.push(`> ${tool.notes}`, '');
    }
  }
}

function appendPlaybook(lines: string[], playbook: TechnologyGuidePlaybook): void {
  lines.push('## Hardening Playbook', '');
  if (playbook.intro) {
    lines.push(playbook.intro.trim(), '');
  }
  for (const sec of playbook.sections) {
    lines.push(`### ${sec.title} [${sec.priority.toUpperCase()}]`, '');
    if (sec.summary) {
      lines.push(sec.summary.trim(), '');
    }
    if (sec.actions.length > 0) {
      lines.push('**Actions:**', '');
      for (const action of sec.actions) {
        lines.push(`- ${action}`);
      }
      lines.push('');
    }
    if (sec.examples.length > 0) {
      appendExamples(lines, sec.examples);
    }
    if (sec.commands.length > 0) {
      for (const cmd of sec.commands) {
        lines.push(`- **${cmd.description}**`);
        lines.push('', '```bash', cmd.command.trim(), '```', '');
      }
    }
  }
}

function appendRscBlock(lines: string[], block: RscContentBlock): void {
  switch (block.type) {
    case 'heading': {
      const hashes = '#'.repeat(Math.min(Math.max(block.level + 1, 3), 6));
      lines.push(`${hashes} ${block.text}`, '');
      return;
    }
    case 'text': {
      const text = htmlToMarkdownText(block.html);
      if (text) lines.push(text, '');
      return;
    }
    case 'code': {
      lines.push(`\`\`\`${block.language || 'text'}`, block.code.trimEnd(), '```', '');
      return;
    }
    case 'list': {
      block.items.forEach((item, index) => {
        const clean = htmlToMarkdownText(item);
        lines.push(block.ordered ? `${index + 1}. ${clean}` : `- ${clean}`);
      });
      lines.push('');
      return;
    }
    case 'table': {
      const headers = block.headers ?? [];
      if (headers.length > 0) {
        lines.push(`| ${headers.map(htmlToMarkdownText).join(' | ')} |`);
        lines.push(`| ${headers.map(() => '---').join(' | ')} |`);
      }
      for (const row of block.rows) {
        lines.push(`| ${row.map(htmlToMarkdownText).join(' | ')} |`);
      }
      lines.push('');
    }
  }
}

function appendAgentInstructions(lines: string[], tech: TechnologyGuide): void {
  if (!tech.agentInstructions) return;
  lines.push('## Agent Instructions', '');
  lines.push(tech.agentInstructions.summary.trim(), '');
  if (tech.agentInstructions.skillUrl) {
    lines.push(`- **Skill / Runbook:** ${tech.agentInstructions.skillUrl}`, '');
  }
  lines.push('```text', tech.agentInstructions.prompt.trim(), '```', '');
}

/**
 * Render a complete standalone Markdown document for a technology playbook landing page.
 */
export function techPlaybookToMarkdown(tech: TechnologyGuide): string {
  const category = getCategoryMeta(tech.category);
  const canonicalPath = getTechnologyPath(tech);
  const overview = getOverviewContent(tech);
  const lines: string[] = [];

  lines.push(`# ${tech.name} Security Playbook`, '');
  lines.push(`> ${tech.description}`, '');

  const metaItems = [
    category ? `Category: ${category.name}` : null,
    tech.vendor ? `Vendor: ${tech.vendor}` : null,
    `Canonical URL: https://myctrl.tools${canonicalPath}`,
    `Markdown URL: https://myctrl.tools${canonicalPath}.md`,
  ].filter(Boolean) as string[];

  lines.push(metaItems.map((m) => `- ${m}`).join('\n'));
  if (tech.officialUrl) {
    lines.push(`- Official Docs: ${tech.officialUrl}`);
  }
  lines.push('');

  if (tech.sections && tech.sections.length > 0) {
    lines.push('## Playbook Sections', '');
    for (const sec of tech.sections) {
      const secPath = `${canonicalPath}/${sec.id}`;
      lines.push(`- **${sec.title}** — ${sec.description} ([HTML](${secPath}) | [Markdown](${secPath}.md))`);
    }
    lines.push('');
  }

  if (tech.playbook) {
    appendPlaybook(lines, tech.playbook);
  }
  if (tech.tools && tech.tools.length > 0) {
    appendTools(lines, tech.tools);
  }
  appendAgentInstructions(lines, tech);
  appendResponsibilities(lines, overview.responsibilities);
  appendCommands(lines, overview.commands);
  appendSources(lines, overview.sources);
  appendControlMappings(lines, overview.controlMappings);

  return lines.join('\n').trimEnd() + '\n';
}

/**
 * Render a complete standalone Markdown document for a sub-section of a cloud or AI playbook.
 */
export function techPlaybookSectionToMarkdown(
  tech: TechnologyGuide,
  section: TechnologyGuideSection,
  rscData?: RscServiceData,
): string {
  const basePath = getTechnologyPath(tech);
  const sectionPath = `${basePath}/${section.id}`;
  const content = getSectionContent(tech, section);
  const lines: string[] = [];

  lines.push(`# ${tech.name} — ${section.title}`, '');
  lines.push(`> ${section.description}`, '');
  lines.push(`- **Parent Playbook:** [${tech.name}](${basePath}.md)`);
  lines.push(`- **Canonical URL:** https://myctrl.tools${sectionPath}`);
  lines.push(`- **Markdown URL:** https://myctrl.tools${sectionPath}.md`);
  lines.push('');

  if (rscData) {
    lines.push(`## FedRAMP Reference Security Configuration: ${rscData.serviceName}`, '');
    lines.push(`- **Last Updated:** ${rscData.lastUpdated}`);
    if (rscData.securitySensitivity) {
      lines.push(`- **Security Sensitivity:** ${rscData.securitySensitivity}`);
    }
    if (rscData.impactLevels) {
      lines.push(
        `- **Impact Levels:** Confidentiality ${rscData.impactLevels.confidentiality}, Integrity ${rscData.impactLevels.integrity}, Availability ${rscData.impactLevels.availability}`,
      );
    }
    lines.push('', htmlToMarkdownText(rscData.overview), '');

    const applicable = rscData.requirements.filter((r) => r.applicable);
    for (const req of applicable) {
      const controls = req.controlIds.length > 0 ? ` (${req.controlIds.join(', ')})` : '';
      lines.push(`### ${req.id}: ${req.title}${controls}`, '');
      for (const block of req.blocks) {
        appendRscBlock(lines, block);
      }
    }
  }

  appendResponsibilities(lines, content.responsibilities);
  appendCommands(lines, content.commands);
  appendSources(lines, content.sources);
  appendControlMappings(lines, content.controlMappings);

  return lines.join('\n').trimEnd() + '\n';
}
