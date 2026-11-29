import type { TokenInputValue } from '@ui-sdk/core/token-input';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';
import { slugifyControlId } from '@/lib/slugify';
import { createCommandToken, createEntityToken } from './matcher';
import type {
  BriefCommandSnippet,
  ComparisonMetricRow,
  DeterministicBrief,
  EntityComparison,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
  FollowUpChip,
  ParsedComposerState,
} from './types';

export interface ExamplePromptDef {
  id: string;
  label: string;
  createValue: (index: FedRamp20xExplorerIndex) => TokenInputValue;
}

function tokenOrCode(index: FedRamp20xExplorerIndex, id: string): string | ReturnType<typeof createEntityToken> {
  const entity = index.byId.get(id);
  return entity ? createEntityToken(entity) : id;
}

export const EXAMPLE_PROMPTS: ExamplePromptDef[] = [
  {
    id: 'apm-passwordless',
    label: 'KSI-IAM-APM passwordless',
    createValue: (index) => [
      'What does ',
      tokenOrCode(index, 'KSI-IAM-APM'),
      ' require for passwordless and persistent validation?',
    ],
  },
  {
    id: 'compare-iam',
    label: '/compare KSI-IAM-APM vs KSI-IAM-JIT',
    createValue: (index) => [
      createCommandToken('compare'),
      ' ',
      tokenOrCode(index, 'KSI-IAM-APM'),
      ' vs ',
      tokenOrCode(index, 'KSI-IAM-JIT'),
      ' on privileged account',
    ],
  },
  {
    id: 'req-vdr',
    label: '/requirements VDR',
    createValue: (index) => [
      createCommandToken('requirements'),
      ' ',
      tokenOrCode(index, 'FRMR-VDR'),
      ' on Overdue Vulnerability and KEV',
    ],
  },
  {
    id: 'evidence-siem',
    label: '/evidence KSI-MLA-OSM',
    createValue: (index) => [
      createCommandToken('evidence'),
      ' ',
      tokenOrCode(index, 'KSI-MLA-OSM'),
      ' for SIEM and CLI queries',
    ],
  },
  {
    id: 'crosswalk-cna',
    label: '/crosswalk KSI-CNA-MAT',
    createValue: (index) => [
      createCommandToken('crosswalk'),
      ' ',
      tokenOrCode(index, 'KSI-CNA-MAT'),
      ' to 800-53',
    ],
  },
];

function getEntityControls(entity: ExplorerEntity, index: FedRamp20xExplorerIndex): string[] {
  if (entity.kind === 'ksi' || entity.kind === 'family') {
    return entity.relatedControls;
  }
  const controls = new Set<string>();
  for (const ksiId of entity.linkedKsiIds) {
    const ksi = index.byId.get(ksiId);
    if (ksi && ksi.kind === 'ksi') {
      for (const ctrl of ksi.relatedControls) controls.add(ctrl);
    }
  }
  return Array.from(controls);
}

function getEntityToolNames(entity: ExplorerEntity, index: FedRamp20xExplorerIndex): string[] {
  if (entity.kind === 'ksi') {
    return entity.tools.map((t) => t.name);
  }
  const names = new Set<string>();
  const ksiIds = entity.kind === 'family' ? entity.ksiIds : entity.linkedKsiIds;
  for (const ksiId of ksiIds) {
    const ksi = index.byId.get(ksiId);
    if (ksi && ksi.kind === 'ksi') {
      for (const tool of ksi.tools) names.add(tool.name);
    }
  }
  return Array.from(names);
}

function getEntityMetricsSummary(entity: ExplorerEntity): {
  impactOrScope: string;
  requirementsCount: string;
  controlsCount: string;
  evidenceCount: string;
} {
  if (entity.kind === 'ksi') {
    const levels = [entity.impactLow ? 'Low' : null, entity.impactModerate ? 'Moderate' : null]
      .filter(Boolean)
      .join(' · ') || 'Moderate';
    return {
      impactOrScope: levels,
      requirementsCount: `${entity.assessmentQuestions.reduce((acc, g) => acc + g.questions.length, 0)} interview prompts`,
      controlsCount: `${entity.relatedControls.length} 800-53 controls`,
      evidenceCount: `${entity.tools.length} CLI tools · ${entity.trustCenterComponents.length} Trust Center`,
    };
  }
  if (entity.kind === 'frmr-process') {
    return {
      impactOrScope: 'FedRAMP 20x FRMR',
      requirementsCount: `${entity.requirements.length} clauses (${entity.counts.MUST} MUST)`,
      controlsCount: `${entity.linkedKsiIds.length} linked KSIs`,
      evidenceCount: `${entity.glossaryTerms.length} defined terms`,
    };
  }
  return {
    impactOrScope: `${entity.ksiIds.length} KSIs`,
    requirementsCount: `${entity.termNames.length} defined terms`,
    controlsCount: `${entity.relatedControls.length} 800-53 controls`,
    evidenceCount: `${entity.totalTools} CLI tools · ${entity.totalTrustCenterComponents} Trust Center`,
  };
}

/**
 * Compare two FedRAMP 20x entities (KSIs, FRMR processes, or families) side by side.
 */
export function compareEntities(
  left: ExplorerEntity,
  right: ExplorerEntity,
  index: FedRamp20xExplorerIndex,
): EntityComparison {
  const leftControls = getEntityControls(left, index);
  const rightControls = getEntityControls(right, index);
  const rightControlSet = new Set(rightControls);
  const leftControlSet = new Set(leftControls);

  const sharedControls = leftControls.filter((c) => rightControlSet.has(c));
  const leftOnlyControls = leftControls.filter((c) => !rightControlSet.has(c));
  const rightOnlyControls = rightControls.filter((c) => !leftControlSet.has(c));

  const rightTermIds = new Set(right.glossaryTerms.map((t) => t.id));
  const sharedTerms: GlossaryTerm[] = left.glossaryTerms.filter((t) => rightTermIds.has(t.id));

  const leftTools = getEntityToolNames(left, index);
  const rightToolsSet = new Set(getEntityToolNames(right, index));
  const sharedToolNames = Array.from(new Set(leftTools.filter((name) => rightToolsSet.has(name))));

  const leftMetrics = getEntityMetricsSummary(left);
  const rightMetrics = getEntityMetricsSummary(right);

  const metricRows: ComparisonMetricRow[] = [
    {
      label: 'Scope / Impact',
      leftValue: leftMetrics.impactOrScope,
      rightValue: rightMetrics.impactOrScope,
    },
    {
      label: 'Requirements / Assessment',
      leftValue: leftMetrics.requirementsCount,
      rightValue: rightMetrics.requirementsCount,
    },
    {
      label: 'Control Mappings',
      leftValue: leftMetrics.controlsCount,
      rightValue: rightMetrics.controlsCount,
      highlight: sharedControls.length > 0,
    },
    {
      label: 'Evidence & Tooling',
      leftValue: leftMetrics.evidenceCount,
      rightValue: rightMetrics.evidenceCount,
      highlight: sharedToolNames.length > 0,
    },
  ];

  return {
    left,
    right,
    sharedControls,
    leftOnlyControls,
    rightOnlyControls,
    sharedTerms,
    sharedToolNames,
    metricRows,
  };
}

/**
 * Find sibling KSIs in the same family or semantically linked entities for follow-up chips.
 */
export function getRelatedEntitySuggestions(
  entity: ExplorerEntity,
  index: FedRamp20xExplorerIndex,
  limit = 3,
): ExplorerEntity[] {
  const results: ExplorerEntity[] = [];
  const seen = new Set<string>([entity.id]);

  if (entity.kind === 'ksi') {
    for (const procCode of entity.linkedProcessCodes) {
      const proc = index.byId.get(`FRMR-${procCode}`);
      if (proc && !seen.has(proc.id)) {
        seen.add(proc.id);
        results.push(proc);
      }
    }
    for (const sibling of index.ksis) {
      if (sibling.familyCode === entity.familyCode && !seen.has(sibling.id)) {
        seen.add(sibling.id);
        results.push(sibling);
      }
      if (results.length >= limit) break;
    }
  } else if (entity.kind === 'frmr-process') {
    for (const ksiId of entity.linkedKsiIds) {
      const ksi = index.byId.get(ksiId);
      if (ksi && !seen.has(ksi.id)) {
        seen.add(ksi.id);
        results.push(ksi);
      }
      if (results.length >= limit) break;
    }
  } else {
    for (const ksiId of entity.ksiIds) {
      const ksi = index.byId.get(ksiId);
      if (ksi && !seen.has(ksi.id)) {
        seen.add(ksi.id);
        results.push(ksi);
      }
      if (results.length >= limit) break;
    }
  }

  return results.slice(0, limit);
}

/**
 * Build contextual follow-up prompt chips based on the active entities & command.
 */
export function buildFollowUpSuggestions(
  parsed: ParsedComposerState,
  index: FedRamp20xExplorerIndex,
): FollowUpChip[] {
  const primary = parsed.entities[0];
  if (!primary) return [];

  const chips: FollowUpChip[] = [];

  if (primary.kind === 'ksi') {
    const siblingKsi = index.ksis.find(
      (k) => k.familyCode === primary.familyCode && k.id !== primary.id,
    );
    if (siblingKsi && parsed.entities.length < 2) {
      chips.push({
        id: `compare-${primary.id}-${siblingKsi.id}`,
        label: `Compare ${primary.code} vs ${siblingKsi.code}`,
        value: [
          createCommandToken('compare'),
          ' ',
          createEntityToken(primary),
          ' vs ',
          createEntityToken(siblingKsi),
        ],
      });
    }

    if (parsed.command !== 'evidence') {
      chips.push({
        id: `evidence-${primary.id}`,
        label: `CLI evidence queries for ${primary.code}`,
        value: [
          createCommandToken('evidence'),
          ' ',
          createEntityToken(primary),
          ' CLI queries and Trust Center',
        ],
      });
    }

    if (parsed.command !== 'crosswalk' && primary.relatedControls.length > 0) {
      chips.push({
        id: `crosswalk-${primary.id}`,
        label: `Map ${primary.code} to NIST 800-53`,
        value: [
          createCommandToken('crosswalk'),
          ' ',
          createEntityToken(primary),
          ' to 800-53',
        ],
      });
    }

    if (primary.linkedProcessCodes[0]) {
      const proc = index.byId.get(`FRMR-${primary.linkedProcessCodes[0]}`);
      if (proc) {
        chips.push({
          id: `proc-${proc.id}`,
          label: `Inspect FRMR ${proc.code} MUST requirements`,
          value: [
            createCommandToken('requirements'),
            ' ',
            createEntityToken(proc),
            ' for ',
            createEntityToken(primary),
          ],
        });
      }
    }
  } else if (primary.kind === 'frmr-process') {
    if (parsed.command !== 'requirements') {
      chips.push({
        id: `req-${primary.id}`,
        label: `Filter ${primary.code} MUST / SHOULD clauses`,
        value: [
          createCommandToken('requirements'),
          ' ',
          createEntityToken(primary),
          ' MUST requirements',
        ],
      });
    }

    const linkedKsi = primary.linkedKsiIds
      .map((id) => index.byId.get(id))
      .find((e): e is ExplorerEntity => Boolean(e));

    if (linkedKsi) {
      chips.push({
        id: `linked-ksi-${linkedKsi.id}`,
        label: `Check ${linkedKsi.code} evidence & Trust Center`,
        value: [
          createCommandToken('evidence'),
          ' ',
          createEntityToken(linkedKsi),
          ' for ',
          createEntityToken(primary),
        ],
      });
    }

    if (parsed.command !== 'glossary' && primary.glossaryTerms.length > 0) {
      chips.push({
        id: `glossary-${primary.id}`,
        label: `Review ${primary.code} FRD definitions`,
        value: [
          createCommandToken('glossary'),
          ' ',
          createEntityToken(primary),
        ],
      });
    }
  } else {
    const firstKsi = index.byId.get(primary.ksiIds[0] || '');
    if (firstKsi) {
      chips.push({
        id: `drill-${firstKsi.id}`,
        label: `Inspect ${firstKsi.code} (${firstKsi.title})`,
        value: ['What does ', createEntityToken(firstKsi), ' require for persistent validation?'],
      });
    }
    chips.push({
      id: `crosswalk-${primary.id}`,
      label: `Crosswalk ${primary.code} family to 800-53`,
      value: [createCommandToken('crosswalk'), ' ', createEntityToken(primary), ' to 800-53'],
    });
  }

  return chips.slice(0, 3);
}

export const MAX_GROUNDED_PROMPT_CHARS = 4800;

function fitLinesToBudget(lines: string[], maxChars: number): string {
  const kept: string[] = [];
  let length = 0;

  for (const line of lines) {
    const separator = kept.length > 0 ? 1 : 0;
    if (length + separator + line.length <= maxChars) {
      kept.push(line);
      length += separator + line.length;
      continue;
    }
    const remaining = maxChars - length - separator;
    if (remaining > 20) {
      kept.push(`${line.slice(0, remaining - 3).trimEnd()}...`);
    }
    break;
  }

  return kept.join('\n').trimEnd();
}

/**
 * Synthesize a 100% deterministic, zero-AI-cost compliance brief from local
 * FedRAMP 20x datasets, plus a grounded prompt ready for BYOK/Grok/Ollama/MCP.
 */
export function buildDeterministicBrief(
  parsed: ParsedComposerState,
  index: FedRamp20xExplorerIndex,
): DeterministicBrief {
  const entities = parsed.entities;
  const primary = entities[0];

  const summaryPoints: string[] = [];
  const requirementsHighlights: DeterministicBrief['requirementsHighlights'] = [];
  const commandSnippets: BriefCommandSnippet[] = [];
  const controlSet = new Set<string>();
  const glossaryMap = new Map<string, GlossaryTerm>();

  for (const term of parsed.glossaryTerms) {
    glossaryMap.set(term.id, term);
  }

  if (parsed.command === 'compare' && entities.length >= 2) {
    const cmp = compareEntities(entities[0], entities[1], index);
    summaryPoints.push(
      `Comparing ${cmp.left.code} (${cmp.left.title}) and ${cmp.right.code} (${cmp.right.title}).`,
      `Control overlap: ${cmp.sharedControls.length} shared NIST 800-53 controls (${cmp.sharedControls.slice(0, 6).map((c) => c.toUpperCase()).join(', ') || 'none'}).`,
      `Shared tooling coverage: ${cmp.sharedToolNames.length > 0 ? cmp.sharedToolNames.join(', ') : 'distinct provider checks'}.`,
    );
  }

  for (const entity of entities) {
    if (entity.kind === 'ksi') {
      const impact = [entity.impactLow ? 'Low' : null, entity.impactModerate ? 'Moderate' : null]
        .filter(Boolean)
        .join(' & ');
      summaryPoints.push(
        `${entity.code} (${entity.title}, ${impact || 'Moderate'} impact): ${entity.description}`,
      );
      if (entity.implementationInsight) {
        summaryPoints.push(`Mature 20x pattern (${entity.code}): ${entity.implementationInsight}`);
      }
      for (const ctrl of entity.relatedControls) controlSet.add(ctrl);
      for (const term of entity.glossaryTerms) glossaryMap.set(term.id, term);

      for (const tool of entity.tools) {
        for (const cmd of tool.commands.slice(0, 1)) {
          commandSnippets.push({
            sourceLabel: entity.code,
            toolName: tool.name,
            description: cmd.description,
            command: cmd.command,
          });
        }
      }

      for (const procCode of entity.linkedProcessCodes.slice(0, 2)) {
        const proc = index.byId.get(`FRMR-${procCode}`);
        if (proc && proc.kind === 'frmr-process') {
          for (const req of proc.requirements.filter((r) => r.keyword === 'MUST').slice(0, 2)) {
            requirementsHighlights.push({
              id: req.id,
              keyword: req.keyword,
              statement: req.statement,
              source: proc.code,
            });
          }
        }
      }
    } else if (entity.kind === 'frmr-process') {
      summaryPoints.push(
        `${entity.code} (${entity.title}): ${entity.requirements.length} total requirements (${entity.counts.MUST} MUST, ${entity.counts['MUST NOT']} MUST NOT, ${entity.counts.SHOULD} SHOULD, ${entity.counts.MAY} MAY).`,
      );

      const prioritized = [
        ...entity.requirements.filter((r) => r.keyword === 'MUST' || r.keyword === 'MUST NOT'),
        ...entity.requirements.filter((r) => r.keyword === 'SHOULD' || r.keyword === 'SHOULD NOT'),
      ];
      for (const req of prioritized.slice(0, 5)) {
        requirementsHighlights.push({
          id: req.id,
          keyword: req.keyword,
          statement: req.statement,
          source: entity.code,
        });
      }

      for (const term of entity.glossaryTerms) glossaryMap.set(term.id, term);
      for (const ksiId of entity.linkedKsiIds) {
        const ksi = index.byId.get(ksiId);
        if (ksi && ksi.kind === 'ksi') {
          for (const ctrl of ksi.relatedControls) controlSet.add(ctrl);
          for (const tool of ksi.tools.slice(0, 1)) {
            const firstCmd = tool.commands[0];
            if (firstCmd) {
              commandSnippets.push({
                sourceLabel: ksi.code,
                toolName: tool.name,
                description: firstCmd.description,
                command: firstCmd.command,
              });
            }
          }
        }
      }
    } else {
      summaryPoints.push(
        `${entity.code} (${entity.title}): covers ${entity.ksiIds.length} KSIs, ${entity.relatedControls.length} NIST 800-53 controls, and ${entity.totalTools} programmatic tool integrations.`,
      );
      for (const ctrl of entity.relatedControls) controlSet.add(ctrl);
      for (const term of entity.glossaryTerms) glossaryMap.set(term.id, term);
    }
  }

  if (entities.length === 0) {
    if (parsed.glossaryTerms.length > 0) {
      summaryPoints.push(
        `Matched ${parsed.glossaryTerms.length} official FedRAMP 20x FRD glossary definition${parsed.glossaryTerms.length === 1 ? '' : 's'} in your query.`,
      );
    } else if (parsed.topics.length > 0) {
      summaryPoints.push(
        `Detected ${parsed.topics.length} compliance topic signal${parsed.topics.length === 1 ? '' : 's'}. Type @ or a KSI ID (such as KSI-IAM-APM or VDR) to anchor specific FedRAMP 20x controls.`,
      );
    } else {
      summaryPoints.push(
        'No KSI or FRMR token selected yet. Type @ to pick a KSI or FRMR process.',
      );
    }
  }

  const relatedControls = Array.from(controlSet)
    .slice(0, 16)
    .map((id) => ({
      id: id.toUpperCase(),
      url: `/frameworks/nist-800-53-r5/${slugifyControlId(id)}`,
    }));

  const glossaryTerms = Array.from(glossaryMap.values()).slice(0, 8);

  const title =
    parsed.command === 'compare' && entities.length >= 2
      ? `${entities[0].code} vs ${entities[1].code}`
      : primary
        ? `${primary.code}: ${primary.title}`
        : 'FedRAMP 20x Summary';

  const groundedLines: string[] = [
    `Question: ${parsed.plainText || title}`,
    '',
    'Grounded FedRAMP 20x Reference Context (from myctrl.tools):',
  ];

  for (const point of summaryPoints.slice(0, 6)) {
    groundedLines.push(`- ${point}`);
  }
  if (requirementsHighlights.length > 0) {
    groundedLines.push('', 'FRMR Clauses:');
    for (const req of requirementsHighlights.slice(0, 5)) {
      groundedLines.push(`- [${req.id}] (${req.keyword}) ${req.statement}`);
    }
  }
  if (relatedControls.length > 0) {
    groundedLines.push('', `Related NIST SP 800-53 Rev 5: ${relatedControls.map((c) => c.id).join(', ')}`);
  }
  if (glossaryTerms.length > 0) {
    groundedLines.push('', 'FRD Defined Terms:');
    for (const term of glossaryTerms.slice(0, 5)) {
      groundedLines.push(`- ${term.term} (${term.id}): ${term.definition}`);
    }
  }
  if (commandSnippets.length > 0) {
    groundedLines.push('', 'Example Evidence Collection Commands:');
    for (const snip of commandSnippets.slice(0, 4)) {
      groundedLines.push(`- ${snip.sourceLabel} / ${snip.toolName} (${snip.description}): \`${snip.command}\``);
    }
  }

  return {
    title,
    command: parsed.command,
    summaryPoints,
    requirementsHighlights: requirementsHighlights.slice(0, 6),
    commandSnippets: commandSnippets.slice(0, 6),
    relatedControls,
    glossaryTerms,
    groundedPrompt: fitLinesToBudget(groundedLines, MAX_GROUNDED_PROMPT_CHARS),
  };
}
