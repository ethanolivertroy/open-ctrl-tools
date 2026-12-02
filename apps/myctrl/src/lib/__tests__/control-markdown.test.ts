import { describe, expect, it } from 'vitest';
import { controlToMarkdown, naturalSortIds } from '../control-markdown';
import type { FedRampKSIControl, NistControl } from '@/data/types';

describe('naturalSortIds', () => {
  it('orders parenthesized enhancement numbers numerically instead of lexicographically', () => {
    const shuffled = [
      'AC-2(1)',
      'AC-2(10)',
      'AC-2(13)',
      'AC-2(2)',
      'AC-2(9)',
      'AC-2(3)',
    ];
    expect(naturalSortIds(shuffled)).toEqual([
      'AC-2(1)',
      'AC-2(2)',
      'AC-2(3)',
      'AC-2(9)',
      'AC-2(10)',
      'AC-2(13)',
    ]);
    expect(shuffled[1]).toBe('AC-2(10)');
  });
});

describe('controlToMarkdown', () => {
  it('renders a NIST control with metadata, sorted enhancements, crosswalks, and cloud commands', () => {
    const control: NistControl = {
      control_id: 'AC-2',
      title: 'Account Management',
      family: 'AC',
      description: 'a. Define and document the types of accounts allowed.',
      supplemental_guidance: 'Account management includes internal and external users.',
      baseline_low: true,
      baseline_moderate: true,
      baseline_high: true,
      baseline_privacy: false,
      enhancements: ['AC-2(10)', 'AC-2(2)', 'AC-2(1)'],
      related_controls: ['AC-3', 'IA-2'],
    };

    const md = controlToMarkdown({
      control,
      frameworkId: 'nist-800-53-r5',
      frameworkName: 'NIST SP 800-53 Rev 5',
      familyName: 'Access Control',
      basePath: '/frameworks',
      crosswalkMappings: [
        {
          frameworkId: 'nist-csf-v2',
          frameworkName: 'NIST CSF 2.0',
          controlIds: ['PR.AA-01'],
        },
        {
          frameworkId: 'soc2-tsc',
          frameworkName: 'SOC 2 TSC',
          controlIds: ['CC6.2'],
          derived: true,
        },
      ],
      cloudImplementation: {
        controlId: 'AC-2',
        title: 'Account Management',
        aws: {
          services: ['IAM', 'IAM Identity Center'],
          cli: [{ description: 'List all IAM users', command: 'aws iam list-users' }],
        },
      },
    });

    expect(md).toContain('# AC-2 — Account Management');
    expect(md).toContain('- **Framework:** NIST SP 800-53 Rev 5');
    expect(md).toContain('- **Family:** AC — Access Control');
    expect(md).toContain('- **Baselines:** Low, Moderate, High');
    expect(md).toContain('AC-2(1), AC-2(2), AC-2(10)');
    expect(md).toContain('## Cross-Framework Mappings');
    expect(md).toContain('- **NIST CSF 2.0:** PR.AA-01');
    expect(md).toContain('- **SOC 2 TSC (derived):** CC6.2');
    expect(md).toContain('### AWS');
    expect(md).toContain('aws iam list-users');
    expect(md).toContain('https://myctrl.tools/frameworks/nist-800-53-r5/ac-2');
    expect(md).toContain('https://myctrl.tools/frameworks/nist-800-53-r5.md');
  });

  it('clarifies FedRAMP 20x Certification Classes vs. FIPS 199 impact levels in KSI markdown', () => {
    const ksi: FedRampKSIControl = {
      control_id: 'KSI-IAM-APM',
      title: 'Adopting Passwordless Methods',
      family: 'IAM',
      description: 'Use phishing-resistant authentication for all interactive users.',
      impact_low: false,
      impact_moderate: true,
      fka: 'KSI-IAM-02',
    };

    const md = controlToMarkdown({
      control: ksi,
      frameworkId: 'fedramp-20x-ksi',
      frameworkName: 'FedRAMP 20x KSI',
      familyName: 'Identity and Access Management',
      basePath: '/frameworks',
    });

    expect(md).toContain(
      '- **Certification Class Scope:** Class C required · optional at Class B (legacy Moderate shorthand)',
    );
    expect(md).toContain('- **Formerly:** KSI-IAM-02');
    expect(md).toContain('Certification Classes (A, B, C, and D)');
    expect(md).toContain('do **not** map 1:1 to Low, Moderate, or High');
  });
});
