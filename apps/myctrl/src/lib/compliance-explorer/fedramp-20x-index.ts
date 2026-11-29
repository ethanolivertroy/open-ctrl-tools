import ksiData from '@/data/fedramp-20x-ksi.json';
import requirementsData from '@/data/fedramp-20x-requirements.json';
import glossaryData from '@/data/fedramp-20x-glossary.json';
import { getKSIProgrammaticQueries } from '@/data/ksi-programmatic-queries';
import {
  getImplementationInsight,
  getTrustCenterComponents,
} from '@/data/ksi-trust-center-components';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';
import type { FRMRRequirement } from '@/data/fedramp-20x-requirements';
import { slugifyControlId } from '@/lib/slugify';
import type {
  AutoTokenRule,
  ControlEntity,
  ExplorerAccent,
  ExplorerEntity,
  FamilyEntity,
  FRMRProcessEntity,
  FrameworkEntity,
  GrcDomainKey,
  HighlightSection,
  KSIEntity,
  PlaybookEntity,
  SiteExplorerCatalog,
  TopicCategory,
  TopicRule,
  FedRamp20xExplorerIndex,
} from './types';

interface RawKSIControl {
  control_id: string;
  title: string;
  family: string;
  description: string;
  impact_low: boolean;
  impact_moderate: boolean;
  fka?: string;
  related_controls?: string[];
  updated?: Array<{ date: string; comment: string }>;
  terms?: string[];
  assessment_questions?: Array<{ category: string; questions: string[] }>;
}

interface RawKSIDataset {
  families: Record<string, string>;
  controls: RawKSIControl[];
}

interface RawRequirementsDataset {
  processes: Record<
    string,
    {
      processCode: string;
      requirements: FRMRRequirement[];
      counts: {
        MUST: number;
        'MUST NOT': number;
        SHOULD: number;
        'SHOULD NOT': number;
        MAY: number;
      };
    }
  >;
}

interface RawGlossaryDataset {
  terms: Record<string, GlossaryTerm>;
}

const FAMILY_ACCENTS: Record<string, ExplorerAccent> = {
  CED: 'indigo',
  CMT: 'amber',
  CNA: 'cyan',
  IAM: 'blue',
  INR: 'rose',
  MLA: 'emerald',
  PIY: 'violet',
  RPL: 'orange',
  SCR: 'teal',
  SVC: 'slate',
};

const DOMAIN_ACCENTS: Record<GrcDomainKey, ExplorerAccent> = {
  federal: 'blue',
  ai: 'violet',
  owasp: 'rose',
  privacy: 'teal',
  international: 'indigo',
  enterprise: 'slate',
};

const PLAYBOOK_CATEGORY_ACCENTS: Record<string, ExplorerAccent> = {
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

function shouldRequireCaseSensitiveAutoRule(phrase: string, kind: 'framework' | 'playbook' | 'control'): boolean {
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

const PROCESS_METADATA: Record<
  string,
  {
    title: string;
    description: string;
    accent: ExplorerAccent;
    linkedKsiIds: string[];
    aliases: string[];
  }
> = {
  ADS: {
    title: 'Authorization Data Sharing',
    description:
      'Rules governing Trust Centers, machine-readable authorization packages, and sharing continuous authorization data with necessary parties.',
    accent: 'violet',
    linkedKsiIds: ['KSI-PIY-GIV', 'KSI-MLA-RVL', 'KSI-SVC-EIS'],
    aliases: ['authorization data sharing'],
  },
  CCM: {
    title: 'Collaborative Continuous Monitoring',
    description:
      'Ongoing authorization reporting (OAR), significant change posture, availability metrics, and collaborative review cycles with FedRAMP and agencies.',
    accent: 'emerald',
    linkedKsiIds: ['KSI-MLA-EVC', 'KSI-MLA-OSM', 'KSI-MLA-RVL', 'KSI-PIY-RVD'],
    aliases: ['collaborative continuous monitoring', 'continuous monitoring'],
  },
  FSI: {
    title: 'FedRAMP Security Inbox',
    description:
      'Requirements for maintaining verified FedRAMP security notification contacts, routing alerts, and responding to official FedRAMP security outreach.',
    accent: 'rose',
    linkedKsiIds: ['KSI-INR-RIR', 'KSI-PIY-RVD', 'KSI-PIY-RES'],
    aliases: ['fedramp security inbox'],
  },
  ICP: {
    title: 'Incident Communications Procedures',
    description:
      'Timelines and procedures for reporting security incidents, delivering after-action reviews, and coordinating incident response with FedRAMP.',
    accent: 'rose',
    linkedKsiIds: ['KSI-INR-AAR', 'KSI-INR-RIR', 'KSI-INR-RPI'],
    aliases: ['incident communications procedures', 'incident communication'],
  },
  MAS: {
    title: 'Minimum Assessment Standard',
    description:
      'Baseline expectations for scoping information resources, defining system boundaries, and conducting initial and persistent 3PAO assessments.',
    accent: 'indigo',
    linkedKsiIds: ['KSI-PIY-GIV', 'KSI-CNA-DFP', 'KSI-SVC-VRI'],
    aliases: ['minimum assessment standard'],
  },
  PVA: {
    title: 'Persistent Validation & Assessment',
    description:
      'Automated, continuous verification of security state and controls instead of point-in-time manual paperwork.',
    accent: 'cyan',
    linkedKsiIds: ['KSI-CMT-VTD', 'KSI-SVC-EIS', 'KSI-MLA-EVC', 'KSI-CNA-EIS'],
    aliases: ['persistent validation and assessment', 'persistent validation & assessment'],
  },
  SCG: {
    title: 'Secure Configuration Guide',
    description:
      'Requirements for publishing customer-facing secure configuration recommendations, secure defaults for administrative and privileged accounts, settings export/comparison, and machine-readable guidance.',
    accent: 'amber',
    linkedKsiIds: ['KSI-MLA-EVC', 'KSI-SVC-ACM', 'KSI-CNA-EIS', 'KSI-IAM-ELP'],
    aliases: ['secure configuration guide', 'secure configuration', 'secure defaults'],
  },
  SCN: {
    title: 'Significant Change Notifications',
    description:
      'Notification triggers, corrective action plan conditions, and stakeholder transparency requirements for transformative system changes.',
    accent: 'amber',
    linkedKsiIds: ['KSI-CMT-LMC', 'KSI-CMT-RVP', 'KSI-CMT-VTD', 'KSI-PIY-RSD'],
    aliases: ['significant change notification', 'significant change notifications'],
  },
  UCM: {
    title: 'Using Cryptographic Modules',
    description:
      'Requirements and documentation expectations for FIPS-validated cryptography and modern cryptographic module usage.',
    accent: 'slate',
    linkedKsiIds: ['KSI-SVC-SIN', 'KSI-SVC-VCM', 'KSI-IAM-SNU'],
    aliases: ['using cryptographic modules', 'cryptographic modules'],
  },
  VDR: {
    title: 'Vulnerability Detection & Response',
    description:
      'Requirements for detecting, triaging, mitigating, and reporting Internet-Reachable (IRV), Likely Exploitable (LEV), KEV, and overdue vulnerabilities.',
    accent: 'teal',
    linkedKsiIds: ['KSI-PIY-RVD', 'KSI-CNA-MAT', 'KSI-SVC-EIS', 'KSI-SCR-MON'],
    aliases: ['vulnerability detection and response', 'vulnerability detection & response'],
  },
  KSI: {
    title: 'Key Security Indicators',
    description:
      'Cross-cutting FRMR rules describing how providers summarize, verify, and publish Key Security Indicator implementation evidence.',
    accent: 'blue',
    linkedKsiIds: ['KSI-PIY-RES', 'KSI-PIY-RIS', 'KSI-CED-RAT'],
    aliases: ['key security indicators'],
  },
};

// Distinctive multi-word aliases for KSIs that users commonly type in natural language.
const KSI_EXTRA_ALIASES: Record<string, string[]> = {
  'KSI-CED-RAT': ['reviewing all training', 'cybersecurity education'],
  'KSI-CMT-LMC': ['logging changes'],
  'KSI-CMT-RMV': ['redeploying vs modifying'],
  'KSI-CMT-RVP': ['reviewing change procedures'],
  'KSI-CMT-VTD': ['validating throughout deployment'],
  'KSI-CNA-DFP': ['defining functionality and privileges'],
  'KSI-CNA-EIS': ['enforcing intended state', 'intended state'],
  'KSI-CNA-MAT': ['minimizing attack surface', 'attack surface'],
  'KSI-CNA-OFA': ['optimizing for availability'],
  'KSI-CNA-RNT': ['restricting network traffic'],
  'KSI-CNA-ULN': ['using logical networking', 'logical networking'],
  'KSI-IAM-AAM': ['automating account management', 'account management'],
  'KSI-IAM-APM': ['adopting passwordless methods', 'passwordless methods', 'passwordless'],
  'KSI-IAM-ELP': ['ensuring least privilege', 'least privilege'],
  'KSI-IAM-JIT': ['authorizing just-in-time', 'just-in-time', 'just in time'],
  'KSI-IAM-SNU': ['securing non-user authentication', 'non-user authentication'],
  'KSI-IAM-SUS': ['responding to suspicious activity'],
  'KSI-INR-AAR': ['after action reports', 'after-action reports'],
  'KSI-INR-RIR': ['incident response procedures'],
  'KSI-INR-RPI': ['reviewing past incidents'],
  'KSI-MLA-ALA': ['authorizing log access'],
  'KSI-MLA-EVC': ['evaluating configurations'],
  'KSI-MLA-LET': ['logging event types'],
  'KSI-MLA-OSM': ['operating siem capability', 'siem capability'],
  'KSI-MLA-RVL': ['reviewing logs'],
  'KSI-PIY-GIV': ['generating inventories'],
  'KSI-PIY-RES': ['reviewing executive support'],
  'KSI-PIY-RIS': ['reviewing investments in security'],
  'KSI-PIY-RSD': ['security in the sdlc'],
  'KSI-PIY-RVD': ['reviewing vulnerability disclosures', 'vulnerability disclosures'],
  'KSI-RPL-ABO': ['aligning backups with objectives'],
  'KSI-RPL-ARP': ['aligning recovery plan'],
  'KSI-RPL-RRO': ['reviewing recovery objectives'],
  'KSI-RPL-TRC': ['testing recovery capabilities'],
  'KSI-SCR-MIT': ['mitigating supply chain risk'],
  'KSI-SCR-MON': ['monitoring supply chain risk', 'supply chain risk'],
  'KSI-SVC-ACM': ['automating configuration management', 'configuration management'],
  'KSI-SVC-ASM': ['automating secret management', 'secret management'],
  'KSI-SVC-EIS': ['evaluating and improving security'],
  'KSI-SVC-PRR': ['preventing residual risk'],
  'KSI-SVC-RUD': ['removing unwanted data'],
  'KSI-SVC-SIN': ['securing information'],
  'KSI-SVC-VCM': ['validating communications'],
  'KSI-SVC-VRI': ['validating resource integrity'],
};

const STATIC_TOPIC_DEFS: Array<{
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

function buildGlossaryLookup(rawGlossary: RawGlossaryDataset): {
  list: GlossaryTerm[];
  byLowerName: Map<string, GlossaryTerm>;
} {
  const list: GlossaryTerm[] = [];
  const byLowerName = new Map<string, GlossaryTerm>();

  for (const entry of Object.values(rawGlossary.terms)) {
    const normalized: GlossaryTerm = {
      id: entry.id,
      term: entry.term,
      definition: entry.definition,
      alts: entry.alts || [],
      note: entry.note || null,
      reference: entry.reference || undefined,
      referenceUrl: entry.referenceUrl || undefined,
    };
    list.push(normalized);
    byLowerName.set(normalized.term.toLowerCase(), normalized);
    for (const alt of normalized.alts) {
      byLowerName.set(alt.toLowerCase(), normalized);
    }
  }

  return { list, byLowerName };
}

function classifyGlossaryTopic(term: GlossaryTerm): {
  category: TopicCategory;
  highlightSections: HighlightSection[];
} {
  const lower = term.term.toLowerCase();
  if (
    lower.includes('validation') ||
    lower.includes('machine-readable') ||
    lower.includes('trust center') ||
    lower.includes('ongoing authorization') ||
    lower.includes('persistently')
  ) {
    return { category: 'evidence', highlightSections: ['evidence', 'glossary'] };
  }
  if (lower.includes('vulnerability') || lower.includes('kev') || lower.includes('drift')) {
    return { category: 'requirement', highlightSections: ['overview', 'glossary'] };
  }
  return { category: 'glossary', highlightSections: ['glossary', 'overview'] };
}

let cachedFedRampIndex: FedRamp20xExplorerIndex | null = null;

export function buildComplianceExplorerIndex(
  siteCatalog?: SiteExplorerCatalog,
): FedRamp20xExplorerIndex {
  const rawKsi = ksiData as unknown as RawKSIDataset;
  const rawReq = requirementsData as unknown as RawRequirementsDataset;
  const rawGlossary = glossaryData as unknown as RawGlossaryDataset;

  const { list: glossaryTerms, byLowerName: glossaryByLower } = buildGlossaryLookup(rawGlossary);

  const byId = new Map<string, ExplorerEntity>();
  const byCode = new Map<string, ExplorerEntity>();
  const ksis: KSIEntity[] = [];
  const processes: FRMRProcessEntity[] = [];
  const families: FamilyEntity[] = [];
  const frameworks: FrameworkEntity[] = [];
  const playbooks: PlaybookEntity[] = [];
  const controls: ControlEntity[] = [];

  // Map KSI ID -> linked FRMR process codes
  const ksiToProcesses = new Map<string, string[]>();
  for (const [processCode, meta] of Object.entries(PROCESS_METADATA)) {
    for (const ksiId of meta.linkedKsiIds) {
      const existing = ksiToProcesses.get(ksiId) ?? [];
      if (!existing.includes(processCode)) existing.push(processCode);
      ksiToProcesses.set(ksiId, existing);
    }
  }

  // 1. Index 46 KSIs
  for (const control of rawKsi.controls) {
    const familyName = rawKsi.families[control.family] || control.family;
    const accent = FAMILY_ACCENTS[control.family] || 'blue';
    const termNames = control.terms || [];
    const resolvedTerms: GlossaryTerm[] = [];
    const seenTermIds = new Set<string>();
    for (const name of termNames) {
      const found = glossaryByLower.get(name.toLowerCase());
      if (found && !seenTermIds.has(found.id)) {
        seenTermIds.add(found.id);
        resolvedTerms.push(found);
      }
    }

    const programmatic = getKSIProgrammaticQueries(control.control_id);
    const trustCenterComponents = getTrustCenterComponents(control.control_id) || [];
    const implementationInsight = getImplementationInsight(control.control_id);

    const entity: KSIEntity = {
      kind: 'ksi',
      id: control.control_id,
      code: control.control_id,
      fka: control.fka,
      title: control.title,
      subtitle: `${control.family} · ${familyName}`,
      description: control.description,
      familyCode: control.family,
      familyName,
      accent,
      impactLow: Boolean(control.impact_low),
      impactModerate: Boolean(control.impact_moderate),
      relatedControls: control.related_controls || [],
      termNames,
      glossaryTerms: resolvedTerms,
      updated: control.updated || [],
      assessmentQuestions: control.assessment_questions || [],
      tools: programmatic?.tools || [],
      trustCenterComponents,
      implementationInsight,
      linkedProcessCodes: ksiToProcesses.get(control.control_id) || [],
      url: `/frameworks/fedramp-20x-ksi/${slugifyControlId(control.control_id)}`,
      familyUrl: `/frameworks/fedramp-20x-ksi/family/${control.family.toLowerCase()}`,
    };

    ksis.push(entity);
    byId.set(entity.id, entity);
    byCode.set(entity.code.toLowerCase(), entity);
    if (entity.fka) {
      byCode.set(entity.fka.toLowerCase(), entity);
    }
  }

  // 2. Index 11 FRMR Processes
  for (const [processCode, rawProc] of Object.entries(rawReq.processes)) {
    const meta = PROCESS_METADATA[processCode] || {
      title: `FRMR ${processCode}`,
      description: `FedRAMP 20x ${processCode} process requirements.`,
      accent: 'slate' as ExplorerAccent,
      linkedKsiIds: [],
      aliases: [],
    };

    const termSet = new Set<string>();
    const resolvedTerms: GlossaryTerm[] = [];
    const seenTermIds = new Set<string>();
    for (const req of rawProc.requirements) {
      for (const termName of req.terms || []) {
        termSet.add(termName);
        const found = glossaryByLower.get(termName.toLowerCase());
        if (found && !seenTermIds.has(found.id)) {
          seenTermIds.add(found.id);
          resolvedTerms.push(found);
        }
      }
    }

    const firstLinkedKsi = meta.linkedKsiIds[0];
    const url = firstLinkedKsi
      ? `/frameworks/fedramp-20x-ksi/${slugifyControlId(firstLinkedKsi)}`
      : '/frameworks/fedramp-20x-ksi';

    const entity: FRMRProcessEntity = {
      kind: 'frmr-process',
      id: `FRMR-${processCode}`,
      code: processCode,
      title: meta.title,
      subtitle: `FRMR Process · ${rawProc.requirements.length} requirements`,
      description: meta.description,
      accent: meta.accent,
      requirements: rawProc.requirements,
      counts: {
        MUST: rawProc.counts?.MUST || 0,
        'MUST NOT': rawProc.counts?.['MUST NOT'] || 0,
        SHOULD: rawProc.counts?.SHOULD || 0,
        'SHOULD NOT': rawProc.counts?.['SHOULD NOT'] || 0,
        MAY: rawProc.counts?.MAY || 0,
      },
      termNames: Array.from(termSet),
      glossaryTerms: resolvedTerms,
      linkedKsiIds: meta.linkedKsiIds,
      url,
    };

    processes.push(entity);
    byId.set(entity.id, entity);
    byCode.set(processCode.toLowerCase(), entity);
    byCode.set(`frr-${processCode.toLowerCase()}`, entity);
  }

  // 3. Index 10 KSI Families
  for (const [familyCode, familyName] of Object.entries(rawKsi.families)) {
    const familyKsis = ksis.filter((k) => k.familyCode === familyCode);
    const controlSet = new Set<string>();
    const termNameSet = new Set<string>();
    const glossaryMap = new Map<string, GlossaryTerm>();
    let totalTools = 0;
    let totalTrustCenterComponents = 0;

    for (const ksi of familyKsis) {
      for (const rel of ksi.relatedControls) controlSet.add(rel);
      for (const termName of ksi.termNames) termNameSet.add(termName);
      for (const term of ksi.glossaryTerms) glossaryMap.set(term.id, term);
      totalTools += ksi.tools.length;
      totalTrustCenterComponents += ksi.trustCenterComponents.length;
    }

    const entity: FamilyEntity = {
      kind: 'family',
      id: `FAM-${familyCode}`,
      code: `KSI-${familyCode}`,
      title: familyName,
      subtitle: `KSI Family · ${familyKsis.length} indicators`,
      description: `FedRAMP 20x ${familyName} (${familyCode}) family spanning ${familyKsis.length} Key Security Indicators.`,
      accent: FAMILY_ACCENTS[familyCode] || 'blue',
      ksiIds: familyKsis.map((k) => k.id),
      relatedControls: Array.from(controlSet),
      termNames: Array.from(termNameSet),
      glossaryTerms: Array.from(glossaryMap.values()),
      totalTools,
      totalTrustCenterComponents,
      url: `/frameworks/fedramp-20x-ksi/family/${familyCode.toLowerCase()}`,
    };

    families.push(entity);
    byId.set(entity.id, entity);
    byCode.set(`ksi-${familyCode.toLowerCase()}`, entity);
  }

  // 4. Optionally index site-wide frameworks, playbooks, and flagship controls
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
      if (!byCode.has(fw.code.toLowerCase())) {
        byCode.set(fw.code.toLowerCase(), entity);
      }
      if (!byCode.has(fw.id.toLowerCase())) {
        byCode.set(fw.id.toLowerCase(), entity);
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
      if (!byCode.has(pb.code.toLowerCase())) {
        byCode.set(pb.code.toLowerCase(), entity);
      }
      if (!byCode.has(pb.id.toLowerCase())) {
        byCode.set(pb.id.toLowerCase(), entity);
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
      if (!byCode.has(ctrl.code.toLowerCase())) {
        byCode.set(ctrl.code.toLowerCase(), entity);
      }
    }
  }

  // 5. Build unambiguous Auto-Token rules (longest phrases first)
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

  for (const ksi of ksis) {
    pushAutoRule(ksi.code, ksi.id, false);
    if (ksi.fka) {
      pushAutoRule(ksi.fka, ksi.id, false);
    }
    for (const alias of KSI_EXTRA_ALIASES[ksi.id] || []) {
      pushAutoRule(alias, ksi.id, false);
    }
  }

  for (const proc of processes) {
    // Require exact uppercase for 3-letter codes ("VDR", "PVA", "ADS") so lowercase prose like "ads" never false-triggers.
    pushAutoRule(proc.code, proc.id, true);
    pushAutoRule(`FRR-${proc.code}`, proc.id, false);
    pushAutoRule(`FRMR-${proc.code}`, proc.id, false);
    for (const alias of PROCESS_METADATA[proc.code]?.aliases || []) {
      pushAutoRule(alias, proc.id, false);
    }
  }

  for (const fam of families) {
    pushAutoRule(fam.code, fam.id, false);
    const shortCode = fam.code.replace(/^KSI-/, '');
    pushAutoRule(shortCode, fam.id, true);
  }

  if (siteCatalog) {
    for (const fw of siteCatalog.frameworks) {
      const entityId = `fw:${fw.id}`;
      pushAutoRule(fw.code, entityId, shouldRequireCaseSensitiveAutoRule(fw.code, 'framework'));
      if (fw.name !== fw.code) {
        pushAutoRule(fw.name, entityId, shouldRequireCaseSensitiveAutoRule(fw.name, 'framework'));
      }
      for (const alias of fw.aliases) {
        pushAutoRule(alias, entityId, shouldRequireCaseSensitiveAutoRule(alias, 'framework'));
      }
    }

    for (const pb of siteCatalog.playbooks) {
      const entityId = `pb:${pb.id}`;
      pushAutoRule(pb.code, entityId, shouldRequireCaseSensitiveAutoRule(pb.code, 'playbook'));
      for (const alias of pb.aliases) {
        pushAutoRule(alias, entityId, shouldRequireCaseSensitiveAutoRule(alias, 'playbook'));
      }
    }

    for (const ctrl of siteCatalog.controls) {
      const entityId = `ctrl:${ctrl.id}`;
      pushAutoRule(ctrl.code, entityId, shouldRequireCaseSensitiveAutoRule(ctrl.code, 'control'));
    }
  }

  autoTokenRules.sort((a, b) => b.phrase.length - a.phrase.length);

  // 6. Build Topic rules (49 FRD glossary terms + alts + universal GRC topic keywords)
  const topicRules: TopicRule[] = [];
  const seenTopicPhrases = new Set<string>();

  const pushTopicRule = (rule: TopicRule) => {
    const clean = rule.phrase.trim();
    if (clean.length < 2) return;
    const key = `${rule.caseSensitive ? 'cs' : 'ci'}:${rule.caseSensitive ? clean : clean.toLowerCase()}`;
    if (seenTopicPhrases.has(key)) return;
    seenTopicPhrases.add(key);
    topicRules.push({ ...rule, phrase: clean });
  };

  for (const term of glossaryTerms) {
    const { category, highlightSections } = classifyGlossaryTopic(term);
    pushTopicRule({
      key: `frd-${term.id.toLowerCase()}`,
      label: term.term,
      phrase: term.term,
      category,
      highlightSections,
      glossaryTerm: term,
    });
    for (const alt of term.alts) {
      pushTopicRule({
        key: `frd-${term.id.toLowerCase()}`,
        label: term.term,
        phrase: alt,
        category,
        highlightSections,
        glossaryTerm: term,
      });
    }
    const parenAcronym = /\(([A-Z0-9]{2,6})\)/.exec(term.term)?.[1];
    if (parenAcronym) {
      pushTopicRule({
        key: `frd-${term.id.toLowerCase()}`,
        label: term.term,
        phrase: parenAcronym,
        category,
        highlightSections,
        glossaryTerm: term,
        caseSensitive: true,
      });
    }
  }

  for (const def of STATIC_TOPIC_DEFS) {
    for (const phrase of def.phrases) {
      const isUpperKeyword = phrase === phrase.toUpperCase() && /[A-Z]/.test(phrase);
      pushTopicRule({
        key: def.key,
        label: def.label,
        phrase,
        category: def.category,
        highlightSections: def.highlightSections,
        caseSensitive: isUpperKeyword,
      });
    }
  }

  topicRules.sort((a, b) => b.phrase.length - a.phrase.length);

  const entities: ExplorerEntity[] = [
    ...frameworks,
    ...playbooks,
    ...controls,
    ...ksis,
    ...processes,
    ...families,
  ];

  return {
    entities,
    byId,
    byCode,
    ksis,
    processes,
    families,
    frameworks,
    playbooks,
    controls,
    glossaryTerms,
    autoTokenRules,
    topicRules,
    allControlsLink: siteCatalog ? '/all' : '/frameworks/fedramp-20x-ksi',
  };
}

export const buildFedRamp20xExplorerIndex = (): FedRamp20xExplorerIndex =>
  buildComplianceExplorerIndex();

export function getFedRamp20xExplorerIndex(): FedRamp20xExplorerIndex {
  if (!cachedFedRampIndex) {
    cachedFedRampIndex = buildComplianceExplorerIndex();
  }
  return cachedFedRampIndex;
}
