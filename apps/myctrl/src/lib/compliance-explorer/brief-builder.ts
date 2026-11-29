import type { TokenInputValue } from '@ui-sdk/core/token-input';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';
import { slugifyControlId } from '@/lib/slugify';
import { createCommandToken, createEntityToken } from './matcher';
import type {
  BriefCommandSnippet,
  ComparisonMetricRow,
  ComparisonOverlapItem,
  DeterministicBrief,
  EntityComparison,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
  FrameworkEntity,
  FollowUpChip,
  ParsedComposerState,
} from './types';

export interface ExamplePromptDef {
  id: string;
  label: string;
  createValue: (index: FedRamp20xExplorerIndex) => TokenInputValue;
}

function tokenOrCode(
  index: FedRamp20xExplorerIndex,
  id: string,
  fallbackCode?: string,
): string | ReturnType<typeof createEntityToken> {
  const entity = index.byId.get(id);
  return entity ? createEntityToken(entity) : (fallbackCode ?? id);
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
      tokenOrCode(index, 'FRMR-VDR', 'VDR'),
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

export const SITE_EXAMPLE_PROMPTS: ExamplePromptDef[] = [
  {
    id: 'eu-ai-vs-nist-rmf',
    label: 'EU AI Act vs NIST AI RMF',
    createValue: (index) => [
      createCommandToken('compare'),
      ' ',
      tokenOrCode(index, 'fw:eu-ai-act', 'EU AI Act'),
      ' vs ',
      tokenOrCode(index, 'fw:nist-ai-rmf', 'NIST AI RMF'),
      ' on high-risk AI',
    ],
  },
  {
    id: 'nist-ac-2',
    label: 'NIST 800-53 AC-2',
    createValue: (index) => [
      'What does ',
      tokenOrCode(index, 'ctrl:nist-800-53-r5:AC-2', 'AC-2'),
      ' in ',
      tokenOrCode(index, 'fw:nist-800-53-r5', 'NIST 800-53'),
      ' require for audit logging and RBAC?',
    ],
  },
  {
    id: 'owasp-llm01-bedrock',
    label: 'OWASP LLM01 + Bedrock',
    createValue: (index) => [
      'How to mitigate ',
      tokenOrCode(index, 'ctrl:owasp-llm-top10:LLM01', 'LLM01'),
      ' prompt injection in ',
      tokenOrCode(index, 'pb:bedrock', 'Amazon Bedrock'),
      '?',
    ],
  },
  {
    id: 'hipaa-vs-gdpr',
    label: 'HIPAA vs GDPR',
    createValue: (index) => [
      createCommandToken('compare'),
      ' ',
      tokenOrCode(index, 'fw:hipaa-security', 'HIPAA'),
      ' vs ',
      tokenOrCode(index, 'fw:gdpr', 'GDPR'),
      ' on encryption and breach notification',
    ],
  },
  {
    id: 'fedramp-20x-apm',
    label: 'FedRAMP 20x KSI-IAM-APM',
    createValue: (index) => [
      'What does ',
      tokenOrCode(index, 'KSI-IAM-APM'),
      ' require for passwordless and persistent validation?',
    ],
  },
  {
    id: 'k8s-evidence',
    label: '/evidence Kubernetes',
    createValue: (index) => [
      createCommandToken('evidence'),
      ' ',
      tokenOrCode(index, 'pb:kubernetes', 'Kubernetes'),
      ' hardening and CLI checks',
    ],
  },
];

function getQualifiedEntityControls(
  entity: ExplorerEntity,
  index: FedRamp20xExplorerIndex,
): ComparisonOverlapItem[] {
  const byKey = new Map<string, ComparisonOverlapItem>();
  const addItem = (item: ComparisonOverlapItem) => {
    if (!byKey.has(item.key)) {
      byKey.set(item.key, item);
    }
  };

  if (entity.kind === 'ksi' || entity.kind === 'family') {
    for (const ctrl of entity.relatedControls) {
      const trimmed = ctrl.trim();
      if (!trimmed) continue;
      addItem({
        key: `nist-800-53-r5:${normalizeComparisonId(trimmed)}`,
        id: trimmed,
        label: trimmed.toUpperCase(),
        frameworkId: 'nist-800-53-r5',
        frameworkName: 'NIST 800-53',
        url: `/frameworks/nist-800-53-r5/${slugifyControlId(trimmed)}`,
      });
    }
    return Array.from(byKey.values());
  }

  if (entity.kind === 'frmr-process') {
    for (const ksiId of entity.linkedKsiIds) {
      const ksi = index.byId.get(ksiId);
      if (ksi && ksi.kind === 'ksi') {
        for (const ctrl of ksi.relatedControls) {
          const trimmed = ctrl.trim();
          if (!trimmed) continue;
          addItem({
            key: `nist-800-53-r5:${normalizeComparisonId(trimmed)}`,
            id: trimmed,
            label: trimmed.toUpperCase(),
            frameworkId: 'nist-800-53-r5',
            frameworkName: 'NIST 800-53',
            url: `/frameworks/nist-800-53-r5/${slugifyControlId(trimmed)}`,
          });
        }
      }
    }
    return Array.from(byKey.values());
  }

  if (entity.kind === 'playbook') {
    for (const mapping of entity.controlMappings) {
      const fwEntity = index.byId.get(`fw:${mapping.frameworkId}`);
      for (const rawId of mapping.controlIds) {
        const trimmed = rawId.trim();
        if (!trimmed) continue;
        const norm = normalizeComparisonId(trimmed);
        const label =
          mapping.frameworkId === 'nist-800-53-r5'
            ? trimmed.toUpperCase()
            : `${mapping.frameworkName} · ${trimmed}`;
        addItem({
          key: `${mapping.frameworkId}:${norm}`,
          id: trimmed,
          label,
          frameworkId: mapping.frameworkId,
          frameworkName: mapping.frameworkName,
          url: fwEntity ? `${fwEntity.url}/${slugifyControlId(trimmed)}` : undefined,
        });
      }
    }
    return Array.from(byKey.values());
  }

  if (entity.kind === 'control') {
    addItem({
      key: `${entity.frameworkId}:${normalizeComparisonId(entity.controlId)}`,
      id: entity.controlId,
      label: entity.code,
      frameworkId: entity.frameworkId,
      frameworkName: entity.frameworkName,
      url: entity.url,
    });
    for (const rel of entity.relatedControls) {
      const ref = resolveControlRef(rel, index, entity.frameworkId);
      const targetFwId = ref.frameworkId || entity.frameworkId;
      const targetFw = index.byId.get(`fw:${targetFwId}`);
      const targetFwName = targetFw?.code || targetFwId;
      addItem({
        key: `${targetFwId}:${normalizeComparisonId(ref.id)}`,
        id: ref.label,
        label:
          targetFwId === 'nist-800-53-r5' || targetFwId === entity.frameworkId
            ? ref.label
            : `${targetFwName} · ${ref.label}`,
        frameworkId: targetFwId,
        frameworkName: targetFwName,
        url: ref.url,
      });
    }
    return Array.from(byKey.values());
  }

  return [];
}

function getFrameworkFamilyItems(fw: FrameworkEntity): ComparisonOverlapItem[] {
  const byKey = new Map<string, ComparisonOverlapItem>();
  for (const fam of fw.families) {
    const code = fam.code.trim();
    if (!code) continue;
    const key = `family:${code.toLowerCase()}`;
    if (byKey.has(key)) continue;
    byKey.set(key, {
      key,
      id: code,
      label: code,
      frameworkId: fw.frameworkId,
      frameworkName: fw.code,
      title: fam.name,
      url:
        fw.frameworkType === 'framework'
          ? `/frameworks/${fw.frameworkId}/family/${encodeURIComponent(code.toLowerCase())}`
          : fw.url,
    });
  }
  return Array.from(byKey.values());
}

function getEntityToolNames(entity: ExplorerEntity, index: FedRamp20xExplorerIndex): string[] {
  if (entity.kind === 'ksi') {
    return entity.tools.map((t) => t.name);
  }
  if (entity.kind === 'playbook') {
    return [entity.title];
  }
  if (entity.kind === 'framework') {
    return entity.relatedPlaybookIds.map(
      (id) => index.byId.get(`pb:${id}`)?.code || id,
    );
  }
  if (entity.kind === 'control') {
    return [entity.frameworkName];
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
    const levels =
      [entity.impactLow ? 'Low' : null, entity.impactModerate ? 'Moderate' : null]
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
  if (entity.kind === 'framework') {
    return {
      impactOrScope: `${entity.domain.toUpperCase()} · ${entity.version}`,
      requirementsCount: `${entity.controlCount} ${entity.itemLabel}`,
      controlsCount: `${entity.families.length} ${entity.familyLabel.toLowerCase()}`,
      evidenceCount: `${entity.crosswalkTargets.length} crosswalks · ${entity.relatedPlaybookIds.length} playbooks`,
    };
  }
  if (entity.kind === 'playbook') {
    const totalMapped = entity.controlMappings.reduce(
      (sum, m) => sum + m.controlIds.length,
      0,
    );
    return {
      impactOrScope: entity.vendor || entity.category,
      requirementsCount: `${entity.sources.length} authoritative sources`,
      controlsCount: `${totalMapped} mapped controls`,
      evidenceCount: `${entity.commands.length} CLI/API checks`,
    };
  }
  if (entity.kind === 'control') {
    return {
      impactOrScope: `${entity.frameworkName} · ${entity.familyName || entity.family}`,
      requirementsCount: entity.isRiskList ? 'OWASP Risk Entry' : 'Control Requirement',
      controlsCount: `${entity.relatedControls.length} related controls`,
      evidenceCount: entity.family,
    };
  }
  return {
    impactOrScope: `${entity.ksiIds.length} KSIs`,
    requirementsCount: `${entity.termNames.length} defined terms`,
    controlsCount: `${entity.relatedControls.length} 800-53 controls`,
    evidenceCount: `${entity.totalTools} CLI tools · ${entity.totalTrustCenterComponents} Trust Center`,
  };
}

function normalizeComparisonId(raw: string): string {
  return raw
    .trim()
    .replace(/^([A-Za-z]{2})-0+(\d+(?:\(\d+\))?)$/, '$1-$2')
    .toLowerCase();
}

export function resolveControlRef(
  rawId: string,
  index: FedRamp20xExplorerIndex,
  defaultFrameworkId?: string,
): { id: string; label: string; url: string; frameworkId: string; entity?: ExplorerEntity } {
  const trimmed = rawId.trim();

  const nist171Prefixed = /^800-171\s+(.+)$/i.exec(trimmed);
  if (nist171Prefixed) {
    const ctrlId = nist171Prefixed[1].trim();
    return {
      id: trimmed.toUpperCase(),
      label: `800-171 ${ctrlId}`,
      url: `/frameworks/nist-800-171-r2/${slugifyControlId(ctrlId)}`,
      frameworkId: 'nist-800-171-r2',
    };
  }

  const normalized = trimmed.replace(/^([A-Za-z]{2})-0+(\d+(?:\(\d+\))?)$/, '$1-$2');
  const label = /^Art\./i.test(normalized) ? normalized : normalized.toUpperCase();
  const id = normalized.toUpperCase();

  if (defaultFrameworkId) {
    const exactMatch =
      index.byId.get(`ctrl:${defaultFrameworkId}:${normalized}`) ??
      index.byId.get(`ctrl:${defaultFrameworkId}:${normalized.toUpperCase()}`);
    if (exactMatch && exactMatch.kind === 'control') {
      return {
        id: exactMatch.code.toUpperCase(),
        label: exactMatch.code,
        url: exactMatch.url,
        frameworkId: exactMatch.frameworkId,
        entity: exactMatch,
      };
    }
  }

  const byCodeMatch = index.byCode.get(normalized.toLowerCase());
  if (byCodeMatch && byCodeMatch.kind === 'control') {
    return {
      id: byCodeMatch.code.toUpperCase(),
      label: byCodeMatch.code,
      url: byCodeMatch.url,
      frameworkId: byCodeMatch.frameworkId,
      entity: byCodeMatch,
    };
  }

  const slug = slugifyControlId(normalized);
  if (/^(GV|ID|PR|DE|RS|RC)\.[A-Z]{2}-\d{2}$/i.test(normalized)) {
    return { id, label, url: `/frameworks/nist-csf-v2/${slug}`, frameworkId: 'nist-csf-v2' };
  }
  if (/^(GOVERN|MAP|MEASURE|MANAGE)-\d+\.\d+$/i.test(normalized)) {
    return { id, label, url: `/frameworks/nist-ai-rmf/${slug}`, frameworkId: 'nist-ai-rmf' };
  }
  if (/^Art\.\s*\d/i.test(normalized)) {
    return { id, label, url: `/frameworks/eu-ai-act/${slug}`, frameworkId: 'eu-ai-act' };
  }
  if (/^[A-Z]{2}\.L[1-3]-3\.\d+\.\d+$/i.test(normalized)) {
    return { id, label, url: `/frameworks/cmmc-v2/${slug}`, frameworkId: 'cmmc-v2' };
  }
  if (/^3\.\d+\.\d+$/.test(normalized)) {
    return { id, label, url: `/frameworks/nist-800-171-r2/${slug}`, frameworkId: 'nist-800-171-r2' };
  }
  if (/^[A-Z]{2}-\d+(?:\(\d+\))?$/i.test(normalized)) {
    const nistFamilyFw =
      defaultFrameworkId === 'fedramp-rev5' || defaultFrameworkId === 'dod-srg'
        ? defaultFrameworkId
        : 'nist-800-53-r5';
    return {
      id,
      label,
      url: `/frameworks/${nistFamilyFw}/${slug}`,
      frameworkId: nistFamilyFw,
    };
  }

  if (defaultFrameworkId) {
    const fw = index.byId.get(`fw:${defaultFrameworkId}`);
    return {
      id,
      label,
      url: fw ? `${fw.url}/${slug}` : `/frameworks/${defaultFrameworkId}/${slug}`,
      frameworkId: defaultFrameworkId,
    };
  }

  return {
    id,
    label,
    url: `/frameworks/nist-800-53-r5/${slug}`,
    frameworkId: 'nist-800-53-r5',
  };
}

/**
 * Compare any two GRC entities (frameworks, controls, playbooks, KSIs, FRMR
 * processes, or families) side by side.
 */
export function compareEntities(
  left: ExplorerEntity,
  right: ExplorerEntity,
  index: FedRamp20xExplorerIndex,
): EntityComparison {
  let overlapKind: 'families' | 'controls' = 'controls';
  let sharedItems: ComparisonOverlapItem[] = [];
  let leftOnlyControls: string[] = [];
  let rightOnlyControls: string[] = [];

  if (left.kind === 'framework' && right.kind === 'framework') {
    overlapKind = 'families';
    const leftFamilies = getFrameworkFamilyItems(left);
    const rightFamilies = getFrameworkFamilyItems(right);
    const rightKeySet = new Set(rightFamilies.map((f) => f.key));
    const leftKeySet = new Set(leftFamilies.map((f) => f.key));

    sharedItems = leftFamilies.filter((f) => rightKeySet.has(f.key));
    leftOnlyControls = leftFamilies
      .filter((f) => !rightKeySet.has(f.key))
      .map((f) => f.id);
    rightOnlyControls = rightFamilies
      .filter((f) => !leftKeySet.has(f.key))
      .map((f) => f.id);
  } else if (left.kind === 'framework' || right.kind === 'framework') {
    overlapKind = 'controls';
    const pair: [FrameworkEntity, ExplorerEntity] | null =
      left.kind === 'framework'
        ? [left, right]
        : right.kind === 'framework'
          ? [right, left]
          : null;
    if (pair) {
      const [fw, other] = pair;
      const otherItems = getQualifiedEntityControls(other, index);

      sharedItems = otherItems
        .filter((item) => item.frameworkId === fw.frameworkId)
        .map((item) =>
          fw.frameworkId === 'nist-800-53-r5'
            ? item
            : {
                ...item,
                label: item.id,
              },
        );
      const nonMatching = otherItems
        .filter((item) => item.frameworkId !== fw.frameworkId)
        .map((item) => item.id);

      if (other.id === left.id) {
        leftOnlyControls = nonMatching;
      } else {
        rightOnlyControls = nonMatching;
      }
    }
  } else {
    overlapKind = 'controls';
    const leftItems = getQualifiedEntityControls(left, index);
    const rightItems = getQualifiedEntityControls(right, index);
    const rightKeySet = new Set(rightItems.map((i) => i.key));
    const leftKeySet = new Set(leftItems.map((i) => i.key));

    sharedItems = leftItems.filter((i) => rightKeySet.has(i.key));
    leftOnlyControls = leftItems
      .filter((i) => !rightKeySet.has(i.key))
      .map((i) => i.id);
    rightOnlyControls = rightItems
      .filter((i) => !leftKeySet.has(i.key))
      .map((i) => i.id);
  }

  const sharedControls = sharedItems.map((item) => item.id);

  const rightTermIds = new Set(right.glossaryTerms.map((t) => t.id));
  const sharedTerms: GlossaryTerm[] = left.glossaryTerms.filter((t) => rightTermIds.has(t.id));

  const rightToolKeys = new Set(
    getEntityToolNames(right, index).map((name) => name.trim().toLowerCase()),
  );
  const seenToolKeys = new Set<string>();
  const sharedToolNames: string[] = [];
  for (const rawName of getEntityToolNames(left, index)) {
    const name = rawName.trim();
    const key = name.toLowerCase();
    if (!name || !rightToolKeys.has(key) || seenToolKeys.has(key)) continue;
    seenToolKeys.add(key);
    sharedToolNames.push(name);
  }

  const leftMetrics = getEntityMetricsSummary(left);
  const rightMetrics = getEntityMetricsSummary(right);

  const controlsRowLabel =
    overlapKind === 'families'
      ? 'Shared Domains / Families'
      : left.kind === 'framework' || right.kind === 'framework'
        ? 'Framework Control Coverage'
        : 'Control Mappings';

  const metricRows: ComparisonMetricRow[] = [
    {
      label: 'Scope / Version',
      leftValue: leftMetrics.impactOrScope,
      rightValue: rightMetrics.impactOrScope,
    },
    {
      label: 'Requirements / Size',
      leftValue: leftMetrics.requirementsCount,
      rightValue: rightMetrics.requirementsCount,
    },
    {
      label: controlsRowLabel,
      leftValue: leftMetrics.controlsCount,
      rightValue: rightMetrics.controlsCount,
      highlight: sharedItems.length > 0,
    },
    {
      label: 'Evidence & Crosswalks',
      leftValue: leftMetrics.evidenceCount,
      rightValue: rightMetrics.evidenceCount,
      highlight: sharedToolNames.length > 0,
    },
  ];

  return {
    left,
    right,
    overlapKind,
    sharedItems,
    sharedControls,
    leftOnlyControls,
    rightOnlyControls,
    sharedTerms,
    sharedToolNames,
    metricRows,
  };
}

/**
 * Find semantically related entities for popover quick-swaps.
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
  } else if (entity.kind === 'family') {
    for (const ksiId of entity.ksiIds) {
      const ksi = index.byId.get(ksiId);
      if (ksi && !seen.has(ksi.id)) {
        seen.add(ksi.id);
        results.push(ksi);
      }
      if (results.length >= limit) break;
    }
  } else if (entity.kind === 'framework') {
    for (const cw of entity.crosswalkTargets) {
      const target = index.byId.get(`fw:${cw.id}`);
      if (target && !seen.has(target.id)) {
        seen.add(target.id);
        results.push(target);
      }
      if (results.length >= limit) break;
    }
    for (const pbId of entity.relatedPlaybookIds) {
      const pb = index.byId.get(`pb:${pbId}`);
      if (pb && !seen.has(pb.id)) {
        seen.add(pb.id);
        results.push(pb);
      }
      if (results.length >= limit) break;
    }
    for (const peer of index.frameworks) {
      if (peer.domain === entity.domain && !seen.has(peer.id)) {
        seen.add(peer.id);
        results.push(peer);
      }
      if (results.length >= limit) break;
    }
  } else if (entity.kind === 'playbook') {
    for (const m of entity.controlMappings) {
      const fw = index.byId.get(`fw:${m.frameworkId}`);
      if (fw && !seen.has(fw.id)) {
        seen.add(fw.id);
        results.push(fw);
      }
      if (results.length >= limit) break;
    }
    for (const peer of index.playbooks) {
      if (peer.category === entity.category && !seen.has(peer.id)) {
        seen.add(peer.id);
        results.push(peer);
      }
      if (results.length >= limit) break;
    }
  } else {
    const parentFw = index.byId.get(`fw:${entity.frameworkId}`);
    if (parentFw && !seen.has(parentFw.id)) {
      seen.add(parentFw.id);
      results.push(parentFw);
    }
    for (const peer of index.controls) {
      if (
        peer.frameworkId === entity.frameworkId &&
        peer.family === entity.family &&
        !seen.has(peer.id)
      ) {
        seen.add(peer.id);
        results.push(peer);
      }
      if (results.length >= limit) break;
    }
  }

  return results.slice(0, limit);
}

/**
 * Build contextual follow-up prompt chips based on active entities & command.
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
        value: [createCommandToken('glossary'), ' ', createEntityToken(primary)],
      });
    }
  } else if (primary.kind === 'family') {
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
  } else if (primary.kind === 'framework') {
    const cwPeer = primary.crosswalkTargets
      .map((c) => index.byId.get(`fw:${c.id}`))
      .find((e): e is ExplorerEntity => Boolean(e));
    const domainPeer = index.frameworks.find(
      (f) => f.domain === primary.domain && f.id !== primary.id,
    );
    const compareTarget = cwPeer || domainPeer;

    if (compareTarget && parsed.entities.length < 2) {
      chips.push({
        id: `compare-${primary.id}-${compareTarget.id}`,
        label: `Compare ${primary.code} vs ${compareTarget.code}`,
        value: [
          createCommandToken('compare'),
          ' ',
          createEntityToken(primary),
          ' vs ',
          createEntityToken(compareTarget),
        ],
      });
    }

    const playbook = primary.relatedPlaybookIds
      .map((id) => index.byId.get(`pb:${id}`))
      .find((e): e is ExplorerEntity => Boolean(e));
    if (playbook) {
      chips.push({
        id: `pb-${playbook.id}`,
        label: `Hardening playbook: ${playbook.code}`,
        value: [
          createCommandToken('evidence'),
          ' ',
          createEntityToken(primary),
          ' with ',
          createEntityToken(playbook),
        ],
      });
    }

    const firstControl = index.controls.find((c) => c.frameworkId === primary.frameworkId);
    if (firstControl) {
      chips.push({
        id: `ctrl-${firstControl.id}`,
        label: `Inspect ${firstControl.code}`,
        value: [
          'What does ',
          createEntityToken(firstControl),
          ' in ',
          createEntityToken(primary),
          ' require?',
        ],
      });
    }

    if (parsed.command !== 'crosswalk' && cwPeer) {
      chips.push({
        id: `cw-${primary.id}-${cwPeer.id}`,
        label: `Crosswalk ${primary.code} to ${cwPeer.code}`,
        value: [
          createCommandToken('crosswalk'),
          ' ',
          createEntityToken(primary),
          ' to ',
          createEntityToken(cwPeer),
        ],
      });
    }

    if (parsed.command !== 'requirements') {
      chips.push({
        id: `req-${primary.id}`,
        label: `Inspect ${primary.code} ${primary.familyLabel.toLowerCase()}`,
        value: [
          createCommandToken('requirements'),
          ' ',
          createEntityToken(primary),
          ...(parsed.entities[1] ? [' vs ', createEntityToken(parsed.entities[1])] : []),
        ],
      });
    }

    if (chips.length === 0) {
      chips.push({
        id: `ev-${primary.id}`,
        label: `Check ${primary.code} evidence & tooling`,
        value: [createCommandToken('evidence'), ' ', createEntityToken(primary)],
      });
    }
  } else if (primary.kind === 'playbook') {
    if (parsed.command !== 'evidence') {
      chips.push({
        id: `ev-${primary.id}`,
        label: `CLI checks for ${primary.code}`,
        value: [
          createCommandToken('evidence'),
          ' ',
          createEntityToken(primary),
          ' audit logging and hardening',
        ],
      });
    }

    const mappedFw = primary.controlMappings
      .map((m) => index.byId.get(`fw:${m.frameworkId}`))
      .find((e): e is ExplorerEntity => Boolean(e));
    if (mappedFw) {
      chips.push({
        id: `fw-${mappedFw.id}`,
        label: `View ${mappedFw.code} mappings`,
        value: [
          createCommandToken('crosswalk'),
          ' ',
          createEntityToken(primary),
          ' to ',
          createEntityToken(mappedFw),
        ],
      });
    }

    if (parsed.entities.length < 2) {
      const peerPlaybook = index.playbooks.find(
        (p) => p.category === primary.category && p.id !== primary.id,
      );
      if (peerPlaybook) {
        chips.push({
          id: `cmp-${primary.id}-${peerPlaybook.id}`,
          label: `Compare ${primary.code} vs ${peerPlaybook.code}`,
          value: [
            createCommandToken('compare'),
            ' ',
            createEntityToken(primary),
            ' vs ',
            createEntityToken(peerPlaybook),
          ],
        });
      }
    }
  } else {
    const parentFw = index.byId.get(`fw:${primary.frameworkId}`);
    if (parentFw) {
      chips.push({
        id: `parent-${parentFw.id}`,
        label: `Browse ${parentFw.code} (${primary.family})`,
        value: [
          createCommandToken('requirements'),
          ' ',
          createEntityToken(primary),
          ' in ',
          createEntityToken(parentFw),
        ],
      });
    }
    const peerCtrl = index.controls.find(
      (c) =>
        c.frameworkId === primary.frameworkId &&
        c.family === primary.family &&
        c.id !== primary.id,
    );
    if (peerCtrl && parsed.entities.length < 2) {
      chips.push({
        id: `compare-${primary.id}-${peerCtrl.id}`,
        label: `Compare ${primary.code} vs ${peerCtrl.code}`,
        value: [
          createCommandToken('compare'),
          ' ',
          createEntityToken(primary),
          ' vs ',
          createEntityToken(peerCtrl),
        ],
      });
    }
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
 * Resolve the active two-entity comparison pair from optional preferred IDs,
 * falling back cleanly to the first two distinct entities in the composer.
 */
export function resolveComparePair(
  entities: ExplorerEntity[],
  preferredPair?: [string, string] | null,
): [ExplorerEntity, ExplorerEntity] | null {
  if (entities.length < 2) return null;
  const preferredLeft = preferredPair?.[0]
    ? entities.find((e) => e.id === preferredPair[0])
    : undefined;
  const left = preferredLeft ?? entities[0];

  const preferredRight = preferredPair?.[1]
    ? entities.find((e) => e.id === preferredPair[1] && e.id !== left.id)
    : undefined;
  const right = preferredRight ?? entities.find((e) => e.id !== left.id);

  return right ? [left, right] : null;
}

/**
 * Synthesize a deterministic local compliance brief from indexed datasets,
 * plus a budgeted grounded prompt ready for BYOK/Grok/Ollama/MCP.
 */
export function buildDeterministicBrief(
  parsed: ParsedComposerState,
  index: FedRamp20xExplorerIndex,
  options?: { comparePairIds?: [string, string] | null },
): DeterministicBrief {
  const entities = parsed.entities;
  const comparePair =
    parsed.command === 'compare'
      ? resolveComparePair(entities, options?.comparePairIds)
      : null;
  const targetEntities = comparePair ? [comparePair[0], comparePair[1]] : entities;
  const primary = targetEntities[0];

  const summaryPoints: string[] = [];
  const requirementsHighlights: DeterministicBrief['requirementsHighlights'] = [];
  const commandSnippets: BriefCommandSnippet[] = [];
  const controlSet = new Map<string, string>(); // uppercase ID -> href
  const glossaryMap = new Map<string, GlossaryTerm>();

  const addNistControlRef = (id: string) => {
    const key = id.toUpperCase();
    if (!controlSet.has(key)) {
      controlSet.set(key, `/frameworks/nist-800-53-r5/${slugifyControlId(id)}`);
    }
  };

  for (const term of parsed.glossaryTerms) {
    glossaryMap.set(term.id, term);
  }

  if (comparePair) {
    const cmp = compareEntities(comparePair[0], comparePair[1], index);
    const overlapNoun = cmp.overlapKind === 'families' ? 'shared families' : 'shared controls';
    summaryPoints.push(
      `Comparing ${cmp.left.code} (${cmp.left.title}) and ${cmp.right.code} (${cmp.right.title}).`,
      `Overlap: ${cmp.sharedItems.length} ${overlapNoun} (${cmp.sharedItems.slice(0, 6).map((item) => item.label).join(', ') || 'distinct domains'}).`,
    );
  }

  for (const entity of targetEntities) {
    if (entity.kind === 'ksi') {
      const impact =
        [entity.impactLow ? 'Low' : null, entity.impactModerate ? 'Moderate' : null]
          .filter(Boolean)
          .join(' & ') || 'Moderate';
      summaryPoints.push(
        `${entity.code} (${entity.title}, ${impact} impact): ${entity.description}`,
      );
      if (entity.implementationInsight) {
        summaryPoints.push(`Mature 20x pattern (${entity.code}): ${entity.implementationInsight}`);
      }
      for (const ctrl of entity.relatedControls) addNistControlRef(ctrl);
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
          for (const ctrl of ksi.relatedControls) addNistControlRef(ctrl);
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
    } else if (entity.kind === 'family') {
      summaryPoints.push(
        `${entity.code} (${entity.title}): covers ${entity.ksiIds.length} KSIs, ${entity.relatedControls.length} NIST 800-53 controls, and ${entity.totalTools} programmatic tool integrations.`,
      );
      for (const ctrl of entity.relatedControls) addNistControlRef(ctrl);
      for (const term of entity.glossaryTerms) glossaryMap.set(term.id, term);
    } else if (entity.kind === 'framework') {
      const topFamilies = entity.families
        .slice(0, 5)
        .map((f) => `${f.name} (${f.count})`)
        .join(', ');
      summaryPoints.push(
        `${entity.code} (${entity.version}): ${entity.controlCount} ${entity.itemLabel} across ${entity.families.length} ${entity.familyLabel.toLowerCase()}. ${entity.description}`,
      );
      if (topFamilies) {
        summaryPoints.push(`Key ${entity.familyLabel.toLowerCase()} in ${entity.code}: ${topFamilies}.`);
      }
      if (entity.crosswalkTargets.length > 0) {
        summaryPoints.push(
          `Direct crosswalks from ${entity.code}: ${entity.crosswalkTargets.map((c) => c.name).join(', ')}.`,
        );
      }
      for (const pbId of entity.relatedPlaybookIds.slice(0, 2)) {
        const pb = index.byId.get(`pb:${pbId}`);
        if (pb && pb.kind === 'playbook') {
          for (const cmd of pb.commands.slice(0, 1)) {
            commandSnippets.push({
              sourceLabel: pb.code,
              toolName: cmd.tool || 'cli',
              description: cmd.description,
              command: cmd.command,
            });
          }
        }
      }
    } else if (entity.kind === 'playbook') {
      const mappingText = entity.controlMappings
        .map((m) => `${m.frameworkName} (${m.controlIds.slice(0, 4).join(', ')})`)
        .join('; ');
      summaryPoints.push(
        `${entity.code}${entity.vendor ? ` (${entity.vendor})` : ''}: ${entity.description}`,
      );
      if (mappingText) {
        summaryPoints.push(`Mapped controls: ${mappingText}.`);
      }
      for (const m of entity.controlMappings) {
        if (m.frameworkId === 'nist-800-53-r5') {
          for (const id of m.controlIds) addNistControlRef(id);
        }
      }
      for (const cmd of entity.commands.slice(0, 3)) {
        commandSnippets.push({
          sourceLabel: entity.code,
          toolName: cmd.tool || 'cli',
          description: cmd.description,
          command: cmd.command,
        });
      }
    } else {
      summaryPoints.push(
        `${entity.code} (${entity.frameworkName}, ${entity.familyName || entity.family}): ${entity.description}`,
      );
      for (const rel of entity.relatedControls) {
        const ref = resolveControlRef(rel, index, entity.frameworkId);
        if (!controlSet.has(ref.id)) {
          controlSet.set(ref.id, ref.url);
        }
      }
    }
  }

  if (targetEntities.length === 0) {
    if (parsed.glossaryTerms.length > 0) {
      summaryPoints.push(
        `Matched ${parsed.glossaryTerms.length} official FedRAMP 20x FRD glossary definition${parsed.glossaryTerms.length === 1 ? '' : 's'} in your query.`,
      );
    } else if (parsed.topics.length > 0) {
      summaryPoints.push(
        `Detected ${parsed.topics.length} compliance topic signal${parsed.topics.length === 1 ? '' : 's'}. Type @ or a code like NIST 800-53, HIPAA, LLM01, or KSI-IAM-APM to anchor specific controls.`,
      );
    } else {
      summaryPoints.push(
        'No item selected yet. Type @ to pick a framework, control, playbook, or FedRAMP 20x KSI.',
      );
    }
  }

  const relatedControls = Array.from(controlSet.entries())
    .slice(0, 16)
    .map(([id, url]) => ({ id, url }));

  const glossaryTerms = Array.from(glossaryMap.values()).slice(0, 8);

  const title = comparePair
    ? `${comparePair[0].code} vs ${comparePair[1].code}`
    : primary
      ? `${primary.code}: ${primary.title}`
      : index.frameworks.length > 0
        ? 'GRC Summary'
        : 'FedRAMP 20x Summary';

  const hasNonFedRampEntity = targetEntities.some(
    (e) => e.kind === 'framework' || e.kind === 'playbook' || e.kind === 'control',
  );
  const groundedHeader = hasNonFedRampEntity
    ? 'Grounded GRC Reference Context (from myctrl.tools):'
    : 'Grounded FedRAMP 20x Reference Context (from myctrl.tools):';

  const groundedLines: string[] = [
    `Question: ${parsed.plainText || title}`,
    '',
    groundedHeader,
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
    groundedLines.push('', `Related Controls: ${relatedControls.map((c) => c.id).join(', ')}`);
  }
  if (glossaryTerms.length > 0) {
    groundedLines.push('', 'FRD Defined Terms:');
    for (const term of glossaryTerms.slice(0, 5)) {
      groundedLines.push(`- ${term.term} (${term.id}): ${term.definition}`);
    }
  }
  if (commandSnippets.length > 0) {
    groundedLines.push('', 'Example Verification Commands:');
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
