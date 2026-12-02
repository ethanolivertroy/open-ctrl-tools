/**
 * Authoritative guidance clarifying how FedRAMP Certification Classes
 * (Class A, B, C, and D) differ from FIPS 199 / 200 impact levels
 * (Low, Moderate, High), grounded in the official FedRAMP Consolidated Rules
 * for 2026 and FedRAMP 2026 agency/provider documentation.
 *
 * Shared across Astro pages, React detail/assessment/explorer components,
 * and Markdown endpoints so every surface tells the exact same story.
 */

export interface CertificationClassInfo {
  id: 'A' | 'B' | 'C' | 'D';
  label: string;
  role: string;
  shorthandTag?: string;
  summary: string;
}

export interface ClassDistinction {
  title: string;
  body: string;
}

export interface ConceptComparisonRow {
  concept: string;
  appliesTo: string;
  answers: string;
}

export interface OfficialGuidanceLink {
  label: string;
  href: string;
}

export const FEDRAMP_20X_CLASS_GUIDANCE = {
  anchorId: 'certification-classes',
  guideHref: '/frameworks/fedramp-20x-ksi#certification-classes',
  headline: 'FedRAMP 20x uses Certification Classes (A–D), not FIPS 199 impact levels',
  summary:
    'Class A, B, C, and D do not correlate 1:1 to Low, Moderate, or High. Certification Classes describe the level of assurance information a provider commits to supplying — not how secure a cloud service is or what FIPS 199 impact level an agency assigns. Always follow the official FedRAMP website guidance when applying Certification Classes to agency risk assessments or provider certification paths.',
  officialGuidanceCallout:
    'This site is a reference aid only. Always follow the official FedRAMP website guidance for authoritative rules on Certification Classes, Presumption of Adequacy, and Agency Authorization to Operate (ATO) decisions.',
  expandLabel: 'Double-click: official FedRAMP guidance on Classes A–D vs. Low, Moderate, and High',
  compactTriggerLabel: 'Classes A–D ≠ Impact levels',
  shorthandNote:
    'Why you still see “Low” and “Moderate” alongside Class B and Class C here: many cloud providers, sales teams, and buyers still search using legacy Rev 5 terminology. In the 2026 Consolidated Rules, 5 of the 46 KSIs are marked optional at Class B and required at Class C. On myctrl.tools, Class B (Low) filters the 41 KSIs required at Class B and Class C (Moderate) shows all 46 KSIs required at Class C — familiar navigation labels only, not FIPS 199 impact determinations.',
  comparisonRows: [
    {
      concept: 'Security Category / Impact Level (FIPS 199 / 200)',
      appliesTo: 'The agency information system and agency information',
      answers: 'What could happen to the agency if confidentiality, integrity, or availability is lost?',
    },
    {
      concept: 'FedRAMP Certification Class (A, B, C, or D)',
      appliesTo: 'The cloud service offering and its FedRAMP package',
      answers: 'How much assurance information has the provider committed to supplying?',
    },
  ] satisfies ConceptComparisonRow[],
  distinctions: [
    {
      title: 'Assurance depth, not how secure a service is',
      body: 'FedRAMP explicitly notes that Certification Classes indicate the level of assurance provided, not how secure the product is. Many services with world-class security programs choose Class A or B to keep government pricing aligned with commercial pricing.',
    },
    {
      title: 'Why Classes do not map 1:1 to Low, Moderate, or High',
      body: 'Providers tailor controls differently, and commercial cloud services are usually components inside a federal information system — not federal systems themselves. Agencies can combine lower- or higher-class services with tailored baselines, compensating controls, and information-flow controls.',
    },
    {
      title: 'Agencies still own RMF categorization & ATO',
      body: 'A FedRAMP Certification Class is an assurance package, not an Agency ATO. Agencies categorize their own system first under FIPS 199/200, then review the Certification Package to decide whether it fits their specific use, configuration, data, mission, and risk tolerance.',
    },
  ] satisfies ClassDistinction[],
  classes: [
    {
      id: 'A',
      label: 'Class A',
      role: 'Commercial on-ramp (20x-only)',
      summary:
        'Adequate for pilots, configuration/testing, non-sensitive or negligible-risk use cases (such as public information), and some Low, Moderate, or High security objectives. Built on an approved external framework (SOC 2 Type II, FedRAMP Ready, or GovRAMP) plus KSIs; agencies should not authorize Class A past 12 months unless the provider is actively pursuing Class B, C, or D.',
    },
    {
      id: 'B',
      label: 'Class B',
      role: 'Foundational assurance',
      shorthandTag: 'Legacy “Low” filter',
      summary:
        'Adequate for most Low impact agency systems and some Moderate or High security objectives when paired with appropriate compensating controls. Requires a FedRAMP Recognized independent assessment and ongoing monitoring; 5 of the 46 KSIs are marked optional at Class B.',
    },
    {
      id: 'C',
      label: 'Class C',
      role: 'Expanded continuous assurance',
      shorthandTag: 'Legacy “Moderate” filter',
      summary:
        'Adequate for most Low and Moderate impact agency systems, as well as some High security objectives with appropriate compensating controls. Requires all 46 KSIs, mandatory automated persistent verification (at least 2 automated methods per KSI), and timely ongoing reporting.',
    },
    {
      id: 'D',
      label: 'Class D',
      role: 'Highest assurance commitment',
      summary:
        'Adequate for most agency information systems regardless of impact level or security objective (excluding classified information), especially with appropriate compensating controls. Requires at least 4 automated verification methods per KSI and 12-hour emergency communication response.',
    },
  ] satisfies CertificationClassInfo[],
  filterNotes: {
    low: 'Showing the 41 KSIs required at Class B in the 2026 Consolidated Rules (excluding the 5 indicators marked optional at Class B). “Low” is shown alongside Class B only because many teams still search with legacy Rev 5 terms — Class B is not a FIPS 199 Low impact determination. Follow official FedRAMP guidance to determine agency suitability.',
    moderate:
      'Showing all 46 KSIs required at Class C in the 2026 Consolidated Rules (including the 5 indicators optional at Class B). “Moderate” is shown alongside Class C only because many teams still search with legacy Rev 5 terms — Class C is not a FIPS 199 Moderate impact determination. Follow official FedRAMP guidance to determine agency suitability.',
  },
  officialLinks: [
    {
      label: 'FedRAMP Certification Classes (Agency Guidance)',
      href: 'https://www.fedramp.gov/2026/agencies/use/classes/',
    },
    {
      label: 'Choosing a Certification Class (Provider Guidance)',
      href: 'https://www.fedramp.gov/2026/providers/start/class/',
    },
    {
      label: 'Using 20x Packages',
      href: 'https://www.fedramp.gov/2026/agencies/use/packages/20x/',
    },
    {
      label: 'Certification Rules (FRC)',
      href: 'https://www.fedramp.gov/2026/reference/fedramp-certification/',
    },
  ] satisfies OfficialGuidanceLink[],
} as const;

export function getFedRamp20xBadgeLabel(
  level: 'LOW' | 'MODERATE',
  style: 'short' | 'full' = 'full',
): string {
  if (level === 'LOW') {
    return style === 'short' ? 'Class B' : 'Class B (Low)';
  }
  return style === 'short' ? 'Class C' : 'Class C (Moderate)';
}

export function getFedRamp20xBadgeTooltip(level: 'LOW' | 'MODERATE'): string {
  if (level === 'LOW') {
    return 'Required for Class B in the 2026 Consolidated Rules (“Low” is shown only as a legacy Rev 5 search label). FedRAMP Certification Classes A–D do not map 1:1 to FIPS 199 impact levels — follow official fedramp.gov guidance.';
  }
  return 'Required for Class C in the 2026 Consolidated Rules (“Moderate” is shown only as a legacy Rev 5 search label). FedRAMP Certification Classes A–D do not map 1:1 to FIPS 199 impact levels — follow official fedramp.gov guidance.';
}

export function formatFedRamp20xClassScope(
  impactLow: boolean,
  impactModerate: boolean,
): string {
  if (impactLow && impactModerate) {
    return 'Required at Class B & Class C';
  }
  if (impactModerate) {
    return 'Required at Class C · optional at Class B';
  }
  if (impactLow) {
    return 'Required at Class B';
  }
  return 'See 2026 Consolidated Rules for class applicability';
}

export function getFedRamp20xMarkdownNotice(): string {
  return [
    '> **Note — Certification Classes (A–D) vs. Impact Levels:** FedRAMP 20x uses **Certification Classes (A, B, C, and D)** rather than FIPS 199 impact levels (Low, Moderate, High). Certification Classes indicate the level of assurance information a provider commits to supplying — not how secure a cloud service is — and they do **not** map 1:1 to Low, Moderate, or High. A FedRAMP Certification is not an Agency ATO: agencies categorize their own information systems first under FIPS 199/200 and determine suitability through their own NIST RMF risk assessment and compensating controls. Always follow the official FedRAMP guidance at https://www.fedramp.gov/2026/agencies/use/classes/ and https://www.fedramp.gov/2026/providers/start/class/. Any “Low” / “Moderate” labels shown alongside Class B / Class C are included only for teams still searching with legacy Rev 5 terminology and reflect KSI applicability in the 2026 Consolidated Rules.',
  ].join('\n');
}
