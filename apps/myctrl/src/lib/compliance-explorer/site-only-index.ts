import type {
  AutoTokenRule,
  ControlEntity,
  ExplorerAccent,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
  FrameworkEntity,
  GrcDomainKey,
  HighlightSection,
  PlaybookEntity,
  SiteExplorerCatalog,
  TopicCategory,
  TopicRule,
} from './types';

export const DOMAIN_ACCENTS: Record<GrcDomainKey, ExplorerAccent> = {
  federal: 'blue',
  ai: 'violet',
  owasp: 'rose',
  privacy: 'teal',
  international: 'indigo',
  enterprise: 'slate',
};

export const PLAYBOOK_CATEGORY_ACCENTS: Record<string, ExplorerAccent> = {
  cloud: 'cyan',
  identity: 'blue',
  containerized: 'emerald',
  'security-tools': 'amber',
  devsecops: 'teal',
  ai: 'violet',
};

const CASE_INSENSITIVE_SHORT_CODES = new Set([
  'hipaa',
  'gdpr',
  'ccpa',
  'cmmc',
  'ssdf',
  'okta',
  'snyk',
]);

export function shouldRequireCaseSensitiveAutoRule(
  phrase: string,
  kind: 'framework' | 'playbook' | 'control',
): boolean {
  const lower = phrase.toLowerCase();
  if (CASE_INSENSITIVE_SHORT_CODES.has(lower)) return false;
  if (kind === 'control') {
    // Allow lowercase typing for unmistakable long dotted/hyphenated IDs like LLM01, GV.OC-01, GOVERN-1.1
    if (/^[a-z]{3,}\d{2}$/i.test(phrase) || phrase.length >= 7) {
      return !/[a-z]/.test(phrase) && phrase.length < 6;
    }
    return true;
  }
  if (phrase.length <= 4) return true;
  if (!/[a-z]/.test(phrase) && !/\s/.test(phrase)) return true;
  return false;
}

export const STATIC_TOPIC_DEFS: Array<{
  key: string;
  label: string;
  phrases: string[];
  category: TopicCategory;
  highlightSections: HighlightSection[];
}> = [
  {
    key: 'topic-evidence',
    label: 'Evidence & Automation',
    phrases: [
      'evidence',
      'cli',
      'queries',
      'query',
      'programmatic',
      'automation',
      'automated',
      'validation hint',
      'dashboard',
      'dashboards',
      'hardening',
      'audit logging',
      'stig',
      'sbom',
    ],
    category: 'evidence',
    highlightSections: ['evidence'],
  },
  {
    key: 'topic-platforms',
    label: 'Cloud & Security Tooling',
    phrases: [
      'terraform',
      'aws',
      'azure',
      'gcp',
      'okta',
      'github',
      'kubernetes',
      'kubectl',
      'siem',
      'splunk',
      'vault',
      'snyk',
    ],
    category: 'evidence',
    highlightSections: ['evidence'],
  },
  {
    key: 'topic-crosswalk',
    label: 'Framework Crosswalk',
    phrases: ['800-53', 'nist 800-53', 'crosswalk', 'rev 5', 'related controls'],
    category: 'crosswalk',
    highlightSections: ['metrics'],
  },
  {
    key: 'topic-rfc2119',
    label: 'RFC 2119 Requirements',
    phrases: ['MUST NOT', 'SHOULD NOT', 'MUST', 'SHOULD', 'MAY'],
    category: 'requirement',
    highlightSections: ['metrics', 'overview'],
  },
  {
    key: 'topic-impact',
    label: 'Impact Baselines',
    phrases: ['moderate', 'low impact', 'high impact', 'impact level'],
    category: 'requirement',
    highlightSections: ['metrics'],
  },
  {
    key: 'topic-auth',
    label: 'Authentication & Crypto',
    phrases: [
      'passwordless',
      'phishing-resistant',
      'fido2',
      'passkeys',
      'mfa',
      'zero trust',
      'rbac',
      'sso',
      'fips',
      'encryption',
      'tls',
      'kms',
      'cryptographic',
    ],
    category: 'architecture',
    highlightSections: ['overview', 'evidence'],
  },
  {
    key: 'topic-resilience',
    label: 'Recovery & Backups',
    phrases: ['backups', 'backup', 'rto', 'rpo', 'failover', 'availability'],
    category: 'architecture',
    highlightSections: ['overview', 'evidence'],
  },
  {
    key: 'topic-ai-governance',
    label: 'AI Governance & Safety',
    phrases: [
      'high-risk ai',
      'prompt injection',
      'ai governance',
      'model risk',
      'guardrails',
      'foundation model',
      'training data',
    ],
    category: 'ai-governance',
    highlightSections: ['overview', 'metrics'],
  },
  {
    key: 'topic-privacy',
    label: 'Privacy & Data Protection',
    phrases: [
      'pii',
      'phi',
      'ephi',
      'breach notification',
      'data subject',
      'consent',
      'privacy',
    ],
    category: 'privacy',
    highlightSections: ['overview', 'metrics'],
  },
  {
    key: 'topic-vulnerability',
    label: 'Vulnerability Management',
    phrases: ['cve', 'patching', 'vulnerability'],
    category: 'requirement',
    highlightSections: ['overview', 'evidence'],
  },
];

/**
 * Lightweight explorer index built solely from the site catalog (no FedRAMP 20x JSON imports).
 * Used for immediate initial rendering on `/explore` and `/crosswalk` while the full FedRAMP 20x
 * index chunk loads lazily on interaction.
 */
export function buildSiteOnlyExplorerIndex(
  siteCatalog?: SiteExplorerCatalog,
): FedRamp20xExplorerIndex {
  const byId = new Map<string, ExplorerEntity>();
  const byCode = new Map<string, ExplorerEntity>();
  const frameworks: FrameworkEntity[] = [];
  const playbooks: PlaybookEntity[] = [];
  const controls: ControlEntity[] = [];

  const autoTokenRules: AutoTokenRule[] = [];
  const seenRuleKeys = new Set<string>();

  const pushAutoRule = (phrase: string, entityId: string, caseSensitive: boolean) => {
    const clean = phrase.trim();
    if (!clean) return;
    const dedupeKey = `${caseSensitive ? 'cs' : 'ci'}:${caseSensitive ? clean : clean.toLowerCase()}`;
    if (seenRuleKeys.has(dedupeKey)) return;
    seenRuleKeys.add(dedupeKey);
    autoTokenRules.push({ phrase: clean, entityId, caseSensitive });
  };

  if (siteCatalog) {
    for (const fw of siteCatalog.frameworks) {
      const entity: FrameworkEntity = {
        kind: 'framework',
        id: `fw:${fw.id}`,
        frameworkId: fw.id,
        code: fw.code,
        title: fw.name,
        subtitle: `${fw.version} · ${fw.controlCount} ${fw.itemLabel}`,
        description: fw.description,
        accent: DOMAIN_ACCENTS[fw.domain] || 'blue',
        version: fw.version,
        frameworkType: fw.frameworkType,
        domain: fw.domain,
        basePath: fw.basePath,
        controlCount: fw.controlCount,
        familyLabel: fw.familyLabel,
        itemLabel: fw.itemLabel,
        tags: fw.tags,
        families: fw.families,
        crosswalkTargets: fw.crosswalkTargets,
        relatedPlaybookIds: fw.relatedPlaybookIds,
        officialUrl: fw.officialUrl,
        glossaryTerms: [],
        url: fw.url,
      };
      frameworks.push(entity);
      byId.set(entity.id, entity);
      if (!byCode.has(fw.code.toLowerCase())) byCode.set(fw.code.toLowerCase(), entity);
      if (!byCode.has(fw.id.toLowerCase())) byCode.set(fw.id.toLowerCase(), entity);

      pushAutoRule(fw.code, entity.id, shouldRequireCaseSensitiveAutoRule(fw.code, 'framework'));
      if (fw.name !== fw.code) {
        pushAutoRule(fw.name, entity.id, shouldRequireCaseSensitiveAutoRule(fw.name, 'framework'));
      }
      for (const alias of fw.aliases) {
        pushAutoRule(alias, entity.id, shouldRequireCaseSensitiveAutoRule(alias, 'framework'));
      }
    }

    for (const pb of siteCatalog.playbooks) {
      const entity: PlaybookEntity = {
        kind: 'playbook',
        id: `pb:${pb.id}`,
        playbookId: pb.id,
        code: pb.code,
        title: pb.name,
        subtitle: pb.vendor ? `${pb.vendor} · ${pb.commands.length} checks` : `${pb.commands.length} checks`,
        description: pb.description,
        accent: PLAYBOOK_CATEGORY_ACCENTS[pb.category] || 'teal',
        vendor: pb.vendor,
        category: pb.category,
        controlMappings: pb.controlMappings,
        commands: pb.commands,
        sources: pb.sources,
        glossaryTerms: [],
        url: pb.url,
      };
      playbooks.push(entity);
      byId.set(entity.id, entity);
      if (!byCode.has(pb.code.toLowerCase())) byCode.set(pb.code.toLowerCase(), entity);
      if (!byCode.has(pb.id.toLowerCase())) byCode.set(pb.id.toLowerCase(), entity);

      pushAutoRule(pb.code, entity.id, shouldRequireCaseSensitiveAutoRule(pb.code, 'playbook'));
      for (const alias of pb.aliases) {
        pushAutoRule(alias, entity.id, shouldRequireCaseSensitiveAutoRule(alias, 'playbook'));
      }
    }

    for (const ctrl of siteCatalog.controls) {
      const entity: ControlEntity = {
        kind: 'control',
        id: `ctrl:${ctrl.id}`,
        controlId: ctrl.controlId,
        code: ctrl.code,
        title: ctrl.title,
        subtitle: `${ctrl.frameworkName} · ${ctrl.familyName || ctrl.family}`,
        description: ctrl.description,
        accent: DOMAIN_ACCENTS[ctrl.domain] || 'slate',
        frameworkId: ctrl.frameworkId,
        frameworkName: ctrl.frameworkName,
        family: ctrl.family,
        familyName: ctrl.familyName,
        domain: ctrl.domain,
        isRiskList: ctrl.isRiskList,
        relatedControls: ctrl.relatedControls,
        glossaryTerms: [],
        url: ctrl.url,
      };
      controls.push(entity);
      byId.set(entity.id, entity);
      if (!byCode.has(ctrl.code.toLowerCase())) byCode.set(ctrl.code.toLowerCase(), entity);

      pushAutoRule(ctrl.code, entity.id, shouldRequireCaseSensitiveAutoRule(ctrl.code, 'control'));
    }
  }

  autoTokenRules.sort((a, b) => b.phrase.length - a.phrase.length);

  const topicRules: TopicRule[] = [];
  const seenTopicPhrases = new Set<string>();
  for (const def of STATIC_TOPIC_DEFS) {
    for (const phrase of def.phrases) {
      const clean = phrase.trim();
      if (clean.length < 2) continue;
      const isUpperKeyword = clean === clean.toUpperCase() && /[A-Z]/.test(clean);
      const key = `${isUpperKeyword ? 'cs' : 'ci'}:${isUpperKeyword ? clean : clean.toLowerCase()}`;
      if (seenTopicPhrases.has(key)) continue;
      seenTopicPhrases.add(key);
      topicRules.push({
        key: def.key,
        label: def.label,
        phrase: clean,
        category: def.category,
        highlightSections: def.highlightSections,
        caseSensitive: isUpperKeyword,
      });
    }
  }
  topicRules.sort((a, b) => b.phrase.length - a.phrase.length);

  return {
    entities: [...frameworks, ...playbooks, ...controls],
    byId,
    byCode,
    ksis: [],
    processes: [],
    families: [],
    frameworks,
    playbooks,
    controls,
    glossaryTerms: [],
    autoTokenRules,
    topicRules,
    allControlsLink: siteCatalog ? '/all' : '/frameworks/fedramp-20x-ksi',
  };
}
