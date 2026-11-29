import type { CloudImplementation, CloudProvider } from '@/data/cloud-implementations';
import type { Control } from '@/data/types';
import {
  isAIRMFControl,
  isAIUCControl,
  isCISControl,
  isCMMCControl,
  isDoDSRGControl,
  isEUAIActControl,
  isFedRAMPControl,
  isFedRampKSIControl,
  isGovRAMPControl,
  isITSG33Control,
  isNIST171Control,
  isNistControl,
  isPciControl,
  isSSDFControl,
  isSTIGControl,
  isTXRAMPControl,
} from '@/data/types';
import type { CrossFrameworkMapping } from '@/lib/client-framework-data';
import { slugifyControlId } from '@/lib/slugify';

const SITE_URL = 'https://myctrl.tools';

const idCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Sort control or enhancement identifiers naturally (e.g. AC-2(2) before AC-2(10)). */
export function naturalSortIds(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => idCollator.compare(a, b));
}

export interface ControlToMarkdownOptions {
  control: Control;
  frameworkName: string;
  frameworkId: string;
  familyName?: string;
  basePath: string;
  crosswalkMappings?: CrossFrameworkMapping[];
  cloudImplementation?: CloudImplementation;
  relevantTechnologies?: Array<{ id: string; name: string; path: string }>;
}

function getControlClassificationMeta(control: Control): Array<[string, string]> {
  const meta: Array<[string, string]> = [];

  if (isNistControl(control)) {
    const levels: string[] = [];
    if (control.baseline_low) levels.push('Low');
    if (control.baseline_moderate) levels.push('Moderate');
    if (control.baseline_high) levels.push('High');
    if (control.baseline_privacy) levels.push('Privacy');
    if (levels.length > 0) meta.push(['Baselines', levels.join(', ')]);
  } else if (isFedRAMPControl(control)) {
    const levels: string[] = [];
    if (control.baselines.li_saas?.included) levels.push('LI-SaaS');
    if (control.baselines.low?.included) levels.push('Low');
    if (control.baselines.moderate?.included) levels.push('Moderate');
    if (control.baselines.high?.included) levels.push('High');
    if (levels.length > 0) meta.push(['Baselines', levels.join(', ')]);
  } else if (isFedRampKSIControl(control)) {
    const levels: string[] = [];
    if (control.impact_low) levels.push('Low');
    if (control.impact_moderate) levels.push('Moderate');
    if (levels.length > 0) meta.push(['Impact Levels', levels.join(', ')]);
    if (control.fka) meta.push(['Formerly', control.fka]);
  } else if (isDoDSRGControl(control)) {
    const levels: string[] = [];
    if (control.impact_levels.il4_mod?.included) levels.push('IL4 Mod');
    if (control.impact_levels.il4_high?.included) levels.push('IL4 High');
    if (control.impact_levels.il5?.included) levels.push('IL5');
    if (control.impact_levels.il6?.included) levels.push('IL6');
    if (levels.length > 0) meta.push(['Impact Levels', levels.join(', ')]);
  } else if (isGovRAMPControl(control)) {
    const levels: string[] = [];
    if (control.baselines.low?.included) levels.push('Low');
    if (control.baselines.moderate?.included) levels.push('Moderate');
    if (control.core_control) levels.push('Core Control');
    if (levels.length > 0) meta.push(['Baselines', levels.join(', ')]);
  } else if (isSTIGControl(control)) {
    const sev =
      control.severity === 'high'
        ? 'CAT I (High)'
        : control.severity === 'medium'
          ? 'CAT II (Medium)'
          : 'CAT III (Low)';
    meta.push(['Severity', sev]);
  } else if (isCISControl(control)) {
    const igs: string[] = [];
    if (control.ig1) igs.push('IG1');
    if (control.ig2) igs.push('IG2');
    if (control.ig3) igs.push('IG3');
    if (igs.length > 0) meta.push(['Implementation Groups', igs.join(', ')]);
    if (control.asset_type) meta.push(['Asset Type', control.asset_type]);
    if (control.security_function) meta.push(['Security Function', control.security_function]);
  } else if (isCMMCControl(control)) {
    meta.push(['CMMC Level', `Level ${control.cmmc_level}`]);
    if (control.nist_800_171) meta.push(['NIST 800-171', control.nist_800_171]);
  } else if (isNIST171Control(control)) {
    meta.push([
      'Requirement Type',
      control.requirement_type === 'basic' ? 'Basic Requirement' : 'Derived Requirement',
    ]);
  } else if (isEUAIActControl(control)) {
    meta.push(['Risk Tier', control.risk_tier]);
    meta.push(['Article', `Art. ${control.article}`]);
  } else if (isITSG33Control(control)) {
    const profiles: string[] = [];
    if (control.profiles.pbmm?.included) profiles.push('PBMM');
    if (control.profiles.secret?.included) profiles.push('Secret');
    if (profiles.length > 0) meta.push(['Profiles', profiles.join(', ')]);
  } else if (isSSDFControl(control)) {
    meta.push(['Practice', control.practice_id]);
  } else if (isTXRAMPControl(control)) {
    const levels: string[] = [];
    if (control.level1) levels.push('Level 1');
    if (control.level2) levels.push('Level 2');
    if (levels.length > 0) meta.push(['TX-RAMP Levels', levels.join(', ')]);
  } else if (isAIUCControl(control)) {
    meta.push(['Application', control.application]);
    if (control.frequency) meta.push(['Frequency', control.frequency]);
  } else if (isPciControl(control) && control.section_title) {
    meta.push(['Section', `${control.section ?? ''} ${control.section_title}`.trim()]);
  } else if (isAIRMFControl(control)) {
    meta.push(['Category', control.category]);
  }

  return meta;
}

const CLOUD_PROVIDER_ORDER: Array<{ key: keyof Pick<CloudImplementation, 'aws' | 'azure' | 'gcp' | 'ibm' | 'oci'>; label: string }> = [
  { key: 'aws', label: 'AWS' },
  { key: 'azure', label: 'Azure' },
  { key: 'gcp', label: 'GCP' },
  { key: 'ibm', label: 'IBM Cloud' },
  { key: 'oci', label: 'OCI' },
];

/** Render a control detail record and its loaded context as clean Markdown for LLMs. */
export function controlToMarkdown({
  control,
  frameworkName,
  frameworkId,
  familyName,
  basePath,
  crosswalkMappings,
  cloudImplementation,
  relevantTechnologies,
}: ControlToMarkdownOptions): string {
  const slug = slugifyControlId(control.control_id);
  const canonicalUrl = `${SITE_URL}${basePath}/${frameworkId}/${slug}`;
  const frameworkMarkdownUrl = `${SITE_URL}${basePath}/${frameworkId}.md`;
  const familyDisplay =
    familyName && familyName !== control.family
      ? `${control.family} — ${familyName}`
      : control.family;

  const lines: string[] = [
    `# ${control.control_id} — ${control.title}`,
    '',
    `- **Framework:** ${frameworkName}`,
    `- **Family:** ${familyDisplay}`,
    ...getControlClassificationMeta(control).map(([k, v]) => `- **${k}:** ${v}`),
    `- **Canonical URL:** ${canonicalUrl}`,
    `- **Framework Markdown:** ${frameworkMarkdownUrl}`,
    '',
    '## Description',
    '',
    control.description.trim(),
  ];

  if (isNistControl(control) && control.enhancements && control.enhancements.length > 0) {
    const sorted = naturalSortIds(control.enhancements);
    lines.push('', `## Control Enhancements (${sorted.length})`, '', sorted.join(', '));
  }

  if (isNistControl(control) && control.supplemental_guidance) {
    lines.push('', '## Supplemental Guidance', '', control.supplemental_guidance.trim());
  } else if ('discussion' in control && typeof control.discussion === 'string' && control.discussion.trim()) {
    lines.push('', '## Discussion', '', control.discussion.trim());
  }

  if (crosswalkMappings && crosswalkMappings.length > 0) {
    const sortedMappings = [
      ...crosswalkMappings.filter((m) => !m.derived),
      ...crosswalkMappings.filter((m) => m.derived),
    ];
    lines.push('', '## Cross-Framework Mappings', '');
    for (const mapping of sortedMappings) {
      const suffix = mapping.derived ? ' (derived)' : '';
      lines.push(`- **${mapping.frameworkName}${suffix}:** ${mapping.controlIds.join(', ')}`);
    }
  }

  if (cloudImplementation) {
    const available = CLOUD_PROVIDER_ORDER
      .map((entry) => ({
        label: entry.label,
        provider: cloudImplementation[entry.key] as CloudProvider | undefined,
      }))
      .filter((entry): entry is { label: string; provider: CloudProvider } => Boolean(entry.provider));

    if (available.length > 0) {
      lines.push('', '## Programmatic Queries');
      for (const { label, provider } of available) {
        lines.push('', `### ${label}`);
        if (provider.services.length > 0) {
          lines.push('', `- **Services:** ${provider.services.join(', ')}`);
        }
        for (const cmd of provider.cli) {
          lines.push('', `- ${cmd.description}`, '', '```bash', cmd.command, '```');
        }
      }
    }
  }

  if (relevantTechnologies && relevantTechnologies.length > 0) {
    lines.push('', '## Relevant Playbooks', '');
    for (const tech of relevantTechnologies) {
      lines.push(`- [${tech.name}](${SITE_URL}${tech.path})`);
    }
  }

  if (control.related_controls && control.related_controls.length > 0) {
    lines.push('', '## Related Controls', '', control.related_controls.join(', '));
  }

  if (control.assessment_questions && control.assessment_questions.length > 0) {
    lines.push('', '## Assessment Interview Topics');
    for (const group of control.assessment_questions) {
      lines.push('', `### ${group.category}`, '');
      for (const question of group.questions) {
        lines.push(`- ${question}`);
      }
    }
  }

  lines.push('');
  return lines.join('\n');
}
