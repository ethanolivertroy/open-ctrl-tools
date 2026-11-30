/**
 * Build-time site-wide GRC catalog builder for `/explore` and
 * `/data/explorer-catalog.json`.
 *
 * IMPORTANT: Never import this file from client React modules — it reads the
 * server/build-time `@/data/*` catalogs. The Explorer starts with an embedded
 * core catalog and fetches the remaining controls by content hash.
 */

import { createHash } from 'node:crypto';
import {
  getAllControls,
  getAllFamilies,
  getBasePath,
  getControlsByFamily,
  getFamilyName,
  getFrameworkConfig,
  getLoadedFrameworkIds,
  hasFrameworkData,
  isValidFramework,
} from '@/data/controls';
import {
  countBridgeDerivedMappings,
  getAIRMFForEUAIAct,
  getBridgeFrameworkIds,
  getCSFSubcategoriesForNist,
  getEUAIActForAIRMF,
  getFrameworkCrosswalkTargets,
  getNIST171ForCMMC,
  getNistControlsForCSF,
} from '@/data/crosswalk';
import { getAllTechnologyGuides, getTechnologyPath } from '@/data/technology-guides';
import { mappingPairUrl } from './mapping-links';
import { slugifyControlId } from '@/lib/slugify';
import type {
  ExplorerControlSummary,
  ExplorerFrameworkSummary,
  ExplorerPlaybookSummary,
  GrcDomainKey,
  SiteExplorerCatalog,
} from './types';

const FRAMEWORK_CODE_OVERRIDES: Record<string, { code: string; aliases: string[] }> = {
  'nist-800-53-r5': {
    code: 'NIST 800-53',
    aliases: ['800-53', 'nist sp 800-53', 'sp 800-53', 'nist 800-53 rev 5'],
  },
  'fedramp-rev5': {
    code: 'FedRAMP Rev 5',
    aliases: ['fedramp rev 5', 'fedramp rev5'],
  },
  'fedramp-20x-ksi': {
    code: 'FedRAMP 20x',
    aliases: ['fedramp 20x ksi', 'fedramp 20x'],
  },
  'dod-srg': {
    code: 'DoD SRG',
    aliases: ['dod srg', 'disa srg'],
  },
  'nist-csf-v2': {
    code: 'NIST CSF',
    aliases: ['csf 2.0', 'nist csf 2.0', 'nist csf'],
  },
  'kubernetes-stig-v2r4': {
    code: 'K8s STIG',
    aliases: ['kubernetes stig', 'k8s stig'],
  },
  'nist-ai-rmf': {
    code: 'NIST AI RMF',
    aliases: ['ai rmf', 'nist ai rmf'],
  },
  'eu-ai-act': {
    code: 'EU AI Act',
    aliases: ['eu ai act'],
  },
  'eu-ai-act-strm': {
    code: 'EU AI Act (Full)',
    aliases: ['eu ai act detailed'],
  },
  'itsg-33': {
    code: 'ITSG-33',
    aliases: ['itsg 33'],
  },
  ssdf: {
    code: 'NIST SSDF',
    aliases: ['ssdf', 'nist ssdf'],
  },
  'nist-800-171-r2': {
    code: 'NIST 800-171',
    aliases: ['800-171', 'nist 800-171 rev 2'],
  },
  'nist-800-171-r3': {
    code: 'NIST 800-171 r3',
    aliases: ['800-171 r3', 'nist 800-171 rev 3'],
  },
  'nist-800-207': {
    code: 'NIST 800-207',
    aliases: ['nist zero trust', '800-207'],
  },
  'nist-800-218': {
    code: 'NIST 800-218',
    aliases: ['800-218'],
  },
  'nist-ai-600-1': {
    code: 'NIST AI 600-1',
    aliases: ['genai profile', 'ai 600-1'],
  },
  'cmmc-v2': {
    code: 'CMMC v2',
    aliases: ['cmmc', 'cmmc 2.0', 'cmmc v2'],
  },
  'cyber-essentials-uk': {
    code: 'Cyber Essentials',
    aliases: ['uk cyber essentials'],
  },
  'bsi-c5': {
    code: 'BSI C5',
    aliases: ['bsi c5'],
  },
  'tx-ramp': {
    code: 'TX-RAMP',
    aliases: ['tx ramp'],
  },
  govramp: {
    code: 'GovRAMP',
    aliases: ['stateramp'],
  },
  'hipaa-security': {
    code: 'HIPAA',
    aliases: ['hipaa security', 'hipaa security rule'],
  },
  gdpr: {
    code: 'GDPR',
    aliases: ['eu gdpr'],
  },
  nis2: {
    code: 'NIS2',
    aliases: ['nis2 directive'],
  },
  ccpa: {
    code: 'CCPA',
    aliases: ['ccpa', 'cpra'],
  },
  'au-essential-8': {
    code: 'Essential 8',
    aliases: ['essential eight', 'australia essential eight'],
  },
  'au-ism': {
    code: 'AU ISM',
    aliases: ['australia ism'],
  },
  'eu-dora': {
    code: 'EU DORA',
    aliases: ['dora', 'eu dora'],
  },
  'eu-cra': {
    code: 'EU CRA',
    aliases: ['cyber resilience act', 'eu cra'],
  },
  'owasp-llm-top10': {
    code: 'OWASP LLM',
    aliases: ['owasp top 10 for llms', 'owasp llm top 10', 'owasp llm'],
  },
  'owasp-web-top10': {
    code: 'OWASP Top 10',
    aliases: ['owasp web', 'owasp web top 10'],
  },
  'owasp-api-top10': {
    code: 'OWASP API',
    aliases: ['owasp api security', 'owasp api top 10'],
  },
  'owasp-mobile-top10': {
    code: 'OWASP Mobile',
    aliases: ['owasp mobile top 10'],
  },
  'owasp-smart-contract-top10': {
    code: 'OWASP Smart Contract',
    aliases: ['owasp smart contract top 10'],
  },
  'ny-dfs-500': {
    code: 'NY DFS 500',
    aliases: ['23 nycrr 500', 'nydfs'],
  },
  'sec-cyber': {
    code: 'SEC Cyber',
    aliases: ['sec cybersecurity rule'],
  },
  'uk-caf': {
    code: 'UK CAF',
    aliases: ['ncsc caf'],
  },
  'nerc-cip': {
    code: 'NERC CIP',
    aliases: ['nerc cip'],
  },
  cjis: {
    code: 'FBI CJIS',
    aliases: ['cjis'],
  },
  glba: {
    code: 'GLBA',
    aliases: ['glba safeguards'],
  },
  fipps: {
    code: 'FIPPs',
    aliases: [],
  },
  ocsf: {
    code: 'OCSF',
    aliases: [],
  },
  'mitre-attack': {
    code: 'MITRE ATT&CK',
    aliases: ['mitre attack'],
  },
  'cisa-cpg': {
    code: 'CISA CPG',
    aliases: ['cpg'],
  },
};

const FRAMEWORK_PRIORITY: string[] = [
  'nist-800-53-r5',
  'fedramp-20x-ksi',
  'fedramp-rev5',
  'nist-csf-v2',
  'nist-ai-rmf',
  'eu-ai-act',
  'cmmc-v2',
  'hipaa-security',
  'gdpr',
  'owasp-llm-top10',
  'owasp-web-top10',
  'owasp-api-top10',
  'eu-dora',
  'nis2',
  'dod-srg',
  'nist-800-171-r2',
  'nist-800-171-r3',
  'kubernetes-stig-v2r4',
  'ccpa',
  'ssdf',
  'mitre-attack',
];

const PLAYBOOK_ALIAS_OVERRIDES: Record<string, string[]> = {
  aws: ['amazon web services'],
  azure: ['microsoft azure'],
  gcp: ['google cloud platform', 'google cloud'],
  kubernetes: ['k8s'],
  'github-actions': ['github actions'],
  'entra-id': ['entra id', 'microsoft entra', 'azure ad'],
  'google-workspace': ['google workspace'],
  bedrock: ['amazon bedrock', 'aws bedrock'],
  crowdstrike: ['crowdstrike falcon', 'crowdstrike'],
  qualys: ['qualys vmdr', 'qualys'],
  tenable: ['tenable vulnerability management', 'tenable'],
  zscaler: ['zscaler zero trust exchange', 'zscaler'],
  'palo-alto': ['palo alto networks', 'palo alto'],
  duo: ['duo security', 'duo'],
  'aws-lambda': ['aws lambda'],
  'azure-functions': ['azure functions'],
  'cloud-run': ['google cloud run', 'cloud run'],
  'consul-connect': ['consul connect'],
};

const OWASP_LIST_IDS = new Set([
  'owasp-llm-top10',
  'owasp-web-top10',
  'owasp-api-top10',
  'owasp-mobile-top10',
  'owasp-smart-contract-top10',
]);

const FLAGSHIP_CONTROL_FRAMEWORKS = new Set([
  'nist-800-53-r5',
  'nist-csf-v2',
  'nist-ai-rmf',
  'eu-ai-act',
  'cmmc-v2',
]);

const CORE_STARTER_CONTROLS: ReadonlyArray<{ frameworkId: string; controlId: string }> = [
  { frameworkId: 'nist-800-53-r5', controlId: 'AC-2' },
  { frameworkId: 'nist-800-53-r5', controlId: 'IA-2' },
  { frameworkId: 'nist-800-53-r5', controlId: 'AU-6' },
  { frameworkId: 'nist-800-53-r5', controlId: 'SC-7' },
  { frameworkId: 'nist-csf-v2', controlId: 'PR.AA-01' },
  { frameworkId: 'nist-ai-rmf', controlId: 'GOVERN-1.1' },
];

function classifyDomain(
  id: string,
  frameworkType: 'framework' | 'risk-list',
  tags: string[],
): GrcDomainKey {
  if (frameworkType === 'risk-list' || id.startsWith('owasp-')) return 'owasp';
  if (tags.includes('AI')) return 'ai';
  if (tags.includes('Privacy') || tags.includes('Healthcare')) return 'privacy';
  if (tags.includes('Federal') || tags.includes('DoD') || id.startsWith('nist-')) {
    return 'federal';
  }
  if (tags.includes('International') || tags.includes('EU') || tags.includes('Canadian')) {
    return 'international';
  }
  return 'enterprise';
}

function truncateText(text: string, maxLen = 240): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 3).trimEnd()}...`;
}

function resolveCrosswalkTargets(frameworkId: string): Array<{ id: string; name: string; href: string }> {
  const targets = new Set(getFrameworkCrosswalkTargets(frameworkId));
  for (const targetId of getBridgeFrameworkIds()) {
    if (targetId !== frameworkId && !targets.has(targetId) && countBridgeDerivedMappings(frameworkId, targetId) > 0) {
      targets.add(targetId);
    }
  }

  return Array.from(targets, (targetId) => {
    let name = targetId;
    if (hasFrameworkData(targetId)) {
      name = FRAMEWORK_CODE_OVERRIDES[targetId]?.code || getFrameworkConfig(targetId).name;
    }

    return {
      id: targetId,
      name,
      href: mappingPairUrl(frameworkId, targetId),
    };
  });
}

export interface BuildSiteCatalogOptions {
  includeFlagshipControls?: boolean;
}

function collectSiteExplorerCatalog(includeFlagshipControls: boolean) {
  const loadedIds = getLoadedFrameworkIds();
  const guides = getAllTechnologyGuides();

  // Map frameworkId -> related playbook IDs based on controlMappings + category heuristics
  const playbooksByFramework = new Map<string, string[]>();
  const linkPlaybookToFramework = (fwId: string, playbookId: string) => {
    const existing = playbooksByFramework.get(fwId) ?? [];
    if (!existing.includes(playbookId)) {
      existing.push(playbookId);
      playbooksByFramework.set(fwId, existing);
    }
  };

  const playbooks: ExplorerPlaybookSummary[] = guides.map((guide) => {
    const controlMappings = guide.controlMappings.map((mapping) => {
      linkPlaybookToFramework(mapping.frameworkId, guide.id);
      const fwName =
        FRAMEWORK_CODE_OVERRIDES[mapping.frameworkId]?.code ||
        (isValidFramework(mapping.frameworkId)
          ? getFrameworkConfig(mapping.frameworkId).name
          : mapping.frameworkId);
      return {
        frameworkId: mapping.frameworkId,
        frameworkName: fwName,
        controlIds: [...mapping.controlIds],
      };
    });

    if (guide.category === 'ai') {
      linkPlaybookToFramework('owasp-llm-top10', guide.id);
      linkPlaybookToFramework('nist-ai-rmf', guide.id);
      linkPlaybookToFramework('eu-ai-act', guide.id);
    }
    if (guide.id === 'kubernetes' || guide.id === 'docker') {
      linkPlaybookToFramework('kubernetes-stig-v2r4', guide.id);
    }

    const commands = (guide.commands || []).slice(0, 6).map((cmd) => ({
      description: cmd.description,
      command: cmd.command,
      tool: cmd.type,
    }));

    const sources = (guide.authoritativeSources || []).slice(0, 4).map((src) => ({
      title: src.title,
      url: src.url,
    }));

    return {
      id: guide.id,
      code: guide.name,
      aliases: PLAYBOOK_ALIAS_OVERRIDES[guide.id] || [],
      name: guide.name,
      vendor: guide.vendor,
      category: guide.category,
      description: truncateText(guide.description, 240),
      controlMappings,
      commands,
      sources,
      url: getTechnologyPath(guide),
    };
  });

  // Sort loaded frameworks with priority flagships first, then alphabetically
  const priorityIndex = new Map(FRAMEWORK_PRIORITY.map((id, i) => [id, i]));
  const sortedIds = [...loadedIds].sort((a, b) => {
    const pa = priorityIndex.get(a);
    const pb = priorityIndex.get(b);
    if (pa !== undefined && pb !== undefined) return pa - pb;
    if (pa !== undefined) return -1;
    if (pb !== undefined) return 1;
    return getFrameworkConfig(a).name.localeCompare(getFrameworkConfig(b).name);
  });

  const frameworks: ExplorerFrameworkSummary[] = sortedIds.map((id) => {
    const config = getFrameworkConfig(id);
    const basePath = getBasePath(id) as '/frameworks' | '/risk-lists';
    const allControls = getAllControls(id);
    const familyCodes = getAllFamilies(id);
    const families = familyCodes.map((code) => ({
      code,
      name: getFamilyName(id, code),
      count: getControlsByFamily(id, code).length,
    }));
    const override = FRAMEWORK_CODE_OVERRIDES[id];
    const tags = config.tags ?? [];

    return {
      id,
      code: override?.code || config.name,
      aliases: override?.aliases || [],
      name: config.name,
      version: config.version,
      description: truncateText(config.description, 260),
      frameworkType: config.type === 'risk-list' ? 'risk-list' : 'framework',
      domain: classifyDomain(id, config.type === 'risk-list' ? 'risk-list' : 'framework', tags),
      basePath,
      controlCount: allControls.length,
      familyLabel: config.familyLabel,
      itemLabel: config.itemLabel,
      tags,
      families,
      crosswalkTargets: resolveCrosswalkTargets(id),
      relatedPlaybookIds: playbooksByFramework.get(id) ?? [],
      officialUrl: config.officialUrl,
      url: `${basePath}/${id}`,
    };
  });

  const controls: ExplorerControlSummary[] = [];
  const seenControlKeys = new Set<string>();

  const pushControl = (frameworkId: string, control: ReturnType<typeof getAllControls>[number]) => {
    const uniqueKey = `${frameworkId}:${control.control_id}`;
    if (seenControlKeys.has(uniqueKey)) return;
    seenControlKeys.add(uniqueKey);

    const config = getFrameworkConfig(frameworkId);
    const isRiskList = config.type === 'risk-list';
    const basePath = getBasePath(frameworkId) as '/frameworks' | '/risk-lists';
    const domain = classifyDomain(
      frameworkId,
      isRiskList ? 'risk-list' : 'framework',
      config.tags ?? [],
    );

    const related = new Set<string>();
    const rawRel = (control as { related_controls?: string[] }).related_controls;
    if (Array.isArray(rawRel)) {
      for (const r of rawRel) related.add(r);
    }

    if (frameworkId === 'nist-800-53-r5') {
      for (const csfId of getCSFSubcategoriesForNist(control.control_id)) {
        related.add(csfId);
      }
    } else if (frameworkId === 'nist-csf-v2') {
      for (const nistId of getNistControlsForCSF(control.control_id)) {
        related.add(nistId.replace(/^([A-Za-z]{2})-0+(\d)/, '$1-$2'));
      }
    } else if (frameworkId === 'nist-ai-rmf') {
      for (const euId of getEUAIActForAIRMF(control.control_id)) {
        related.add(euId);
      }
    } else if (frameworkId === 'eu-ai-act') {
      for (const aiId of getAIRMFForEUAIAct(control.control_id)) {
        related.add(aiId);
      }
    } else if (frameworkId === 'cmmc-v2') {
      const nist171 = getNIST171ForCMMC(control.control_id);
      if (nist171) related.add(`800-171 ${nist171}`);
    }

    controls.push({
      id: `${frameworkId}:${control.control_id}`,
      controlId: control.control_id,
      code: control.control_id,
      aliases: [],
      title: control.title,
      description: truncateText(control.description || control.title, 240),
      frameworkId,
      frameworkName: FRAMEWORK_CODE_OVERRIDES[frameworkId]?.code || config.name,
      family: control.family,
      familyName: getFamilyName(frameworkId, control.family),
      domain,
      isRiskList,
      relatedControls: Array.from(related),
      url: `${basePath}/${frameworkId}/${slugifyControlId(control.control_id)}`,
    });
  };

  // Always include the 50 OWASP Top 10 risk items
  for (const fwId of loadedIds) {
    if (!OWASP_LIST_IDS.has(fwId)) continue;
    for (const control of getAllControls(fwId)) {
      pushControl(fwId, control);
    }
  }

  // Always include a small starter set so site-wide starter chips render tokens immediately at 0ms
  for (const starter of CORE_STARTER_CONTROLS) {
    if (!hasFrameworkData(starter.frameworkId)) continue;
    const match = getAllControls(starter.frameworkId).find(
      (c) => c.control_id === starter.controlId,
    );
    if (match) pushControl(starter.frameworkId, match);
  }

  const starterCount = controls.length;
  if (includeFlagshipControls) {
    for (const fwId of FLAGSHIP_CONTROL_FRAMEWORKS) {
      if (!hasFrameworkData(fwId)) continue;
      for (const control of getAllControls(fwId)) {
        if (fwId === 'nist-800-53-r5' && control.control_id.includes('(')) {
          continue;
        }
        pushControl(fwId, control);
      }
    }
  }

  return { catalog: { frameworks, playbooks, controls }, starterCount };
}

export function buildSiteExplorerCatalog(options: BuildSiteCatalogOptions = {}): SiteExplorerCatalog {
  return collectSiteExplorerCatalog(options.includeFlagshipControls ?? true).catalog;
}

export function buildExplorerPageCatalog() {
  const { catalog, starterCount } = collectSiteExplorerCatalog(true);
  const additionalControlsJson = JSON.stringify(catalog.controls.slice(starterCount));
  // A cached page must only append the controls that were built for its starter catalog.
  const version = createHash('sha256').update(additionalControlsJson).digest('hex').slice(0, 20);
  return {
    coreCatalog: { ...catalog, controls: catalog.controls.slice(0, starterCount) },
    additionalControlsJson,
    version,
  };
}
