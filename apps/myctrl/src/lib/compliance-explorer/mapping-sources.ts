export interface MappingSource {
  name: string;
  url?: string;
}

const nistOlir =
  'https://csrc.nist.gov/projects/olir/informative-reference-catalog/details?referenceId=';
const sources: Array<[string, string, MappingSource]> = [
  [
    'nist-csf-v2',
    'nist-800-53-r5',
    {
      name: 'NIST CSF 2.0 Concept Crosswalk to SP 800-53 Rev. 5.2.0 (draft)',
      url: nistOlir + '186',
    },
  ],
  [
    'nist-csf-v2',
    'pci-dss-v4',
    { name: 'NIST OLIR · CSF 2.0 to PCI DSS v4.0.1 supportive mapping', url: nistOlir + '183' },
  ],
  ['nist-csf-v2', 'iso-27001-2022', { name: 'NIST OLIR · ISO/IEC 27001', url: nistOlir + '154' }],
  [
    'nist-csf-v2',
    'cis-controls-v8',
    { name: 'NIST CSF 2.0 Informative References', url: 'https://www.nist.gov/cyberframework' },
  ],
  [
    'nist-ai-rmf',
    'eu-ai-act',
    {
      name: 'EU AI Act / AI RMF conceptual alignment analysis',
      url: 'https://github.com/ethanolivertroy/open-ctrl-tools/blob/main/apps/myctrl/src/data/eu-ai-act-airmf-crosswalk.json',
    },
  ],
  [
    'cmmc-v2',
    'nist-800-171-r2',
    { name: 'DoD CMMC Model Overview v2.0', url: 'https://dodcio.defense.gov/CMMC/Documentation/' },
  ],
  [
    'fedramp-20x-ksi',
    'nist-800-53-r5',
    {
      name: 'FedRAMP Consolidated Rules · related controls',
      url: 'https://github.com/FedRAMP/rules',
    },
  ],
  [
    'kubernetes-stig-v2r4',
    'nist-800-53-r5',
    {
      name: 'DISA Control Correlation Identifier List',
      url: 'https://public.cyber.mil/stigs/cci/',
    },
  ],
  [
    'nist-ai-rmf',
    'iso-42001',
    {
      name: 'Microsoft/NIST AI RMF to ISO 42001 Crosswalk',
      url: 'https://airc.nist.gov/docs/NIST_AI_RMF_to_ISO_IEC_42001_Crosswalk.pdf',
    },
  ],
  [
    'nist-ai-rmf',
    'iso-23894',
    {
      name: 'INCITS/AI AI RMF to ISO 23894 Crosswalk',
      url: 'https://airc.nist.gov/documents/3/ai-2025-00109_revised_ISO_IEC_23894_Crosswalk_to_the_NIST_AI_RMF.pdf',
    },
  ],
];

export function mappingSource(from: string, to: string, derived = false): MappingSource {
  const source = sources.find(([a, b]) => (from === a && to === b) || (from === b && to === a));
  if (derived && from !== 'kubernetes-stig-v2r4' && to !== 'kubernetes-stig-v2r4') {
    return { name: 'Local crosswalk bridge' };
  }
  if (source) return source[2];
  if ([from, to].includes('soc2-tsc'))
    return {
      name: 'AICPA TSC mapping structure',
      url: 'https://www.nist.gov/itl/applied-cybersecurity/privacy-engineering/american-institute-certified-public-accountants-aicpa',
    };
  return { name: 'Local crosswalk dataset' };
}
