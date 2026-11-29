import { describe, expect, it } from 'vitest';
import { getFrameworkConfig } from '@/data/framework-configs';
import type {
  CISControl,
  CMMCControl,
  Control,
  EUAIActControl,
  FedRAMPControl,
  ITSG33Control,
  NistControl,
} from '@/data/types';
import { filterControlsForExport } from '@/lib/export-filter';

function makeNistControl(overrides: Partial<NistControl>): NistControl {
  return {
    control_id: 'AC-1',
    title: 'Policy and Procedures',
    family: 'AC',
    description: 'Establish access control policy.',
    baseline_low: false,
    baseline_moderate: false,
    baseline_high: false,
    baseline_privacy: false,
    related_controls: [],
    assessment_questions: [],
    enhancements: [],
    url: '/frameworks/nist-800-53-r5/ac-1',
    ...overrides,
  };
}

describe('filterControlsForExport', () => {
  it('filters by control family', () => {
    const controls: Control[] = [
      makeNistControl({ control_id: 'AC-1', family: 'AC' }),
      makeNistControl({ control_id: 'AU-2', family: 'AU' }),
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('nist-800-53-r5'), {
      family: 'AU',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['AU-2']);
  });

  it('filters NIST controls by baseline level', () => {
    const controls: Control[] = [
      makeNistControl({ control_id: 'AC-1', baseline_low: true, baseline_moderate: true }),
      makeNistControl({ control_id: 'AC-4', baseline_low: false, baseline_moderate: true }),
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('nist-800-53-r5'), {
      baseline: 'low',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['AC-1']);
  });

  it('filters FedRAMP controls by li-saas baseline', () => {
    const base = {
      title: 'Test FedRAMP Control',
      family: 'AC',
      description: 'Desc',
      discussion: '',
      parameters: {},
      baselines: {},
      url: '/frameworks/fedramp-rev5/ac-1',
    };
    const controls: FedRAMPControl[] = [
      {
        ...base,
        control_id: 'AC-1',
        baselines: { li_saas: { included: true }, low: { included: true } },
      },
      {
        ...base,
        control_id: 'AC-2',
        baselines: { li_saas: { included: false }, low: { included: true } },
      },
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('fedramp-rev5'), {
      baseline: 'li-saas',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['AC-1']);
  });

  it('filters ITSG-33 controls by profile', () => {
    const base = {
      title: 'Test ITSG Control',
      family: 'AC',
      description: 'Desc',
      guidance: '',
      related_controls: [],
      enhancements: [],
      url: '/frameworks/itsg-33/ac-1',
    };
    const controls: ITSG33Control[] = [
      {
        ...base,
        control_id: 'AC-1',
        profiles: { pbmm: { included: true }, secret: { included: false } },
      },
      {
        ...base,
        control_id: 'AC-3',
        profiles: { pbmm: { included: false }, secret: { included: true } },
      },
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('itsg-33'), {
      profile: 'secret',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['AC-3']);
  });

  it('filters CMMC practices by numeric level', () => {
    const base = {
      title: 'CMMC Practice',
      family: 'AC',
      description: 'Desc',
      requirement_type: 'basic' as const,
      url: '/frameworks/cmmc-v2/ac-l1-3-1-1',
    };
    const controls: CMMCControl[] = [
      { ...base, control_id: 'AC.L1-3.1.1', cmmc_level: 1 },
      { ...base, control_id: 'AC.L2-3.1.3', cmmc_level: 2 },
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('cmmc-v2'), {
      level: '2',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['AC.L2-3.1.3']);
  });

  it('filters CIS safeguards by implementation group', () => {
    const base = {
      title: 'CIS Safeguard',
      family: '1',
      description: 'Desc',
      asset_type: 'Devices',
      security_function: 'Identify',
      url: '/frameworks/cis-controls-v8/1-1',
    };
    const controls: CISControl[] = [
      { ...base, control_id: '1.1', ig1: true, ig2: true, ig3: true },
      { ...base, control_id: '1.3', ig1: false, ig2: true, ig3: true },
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('cis-controls-v8'), {
      ig: '1',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['1.1']);
  });

  it('filters EU AI Act obligations by riskTier', () => {
    const base = {
      title: 'Article',
      family: 'III',
      description: 'Desc',
      article: 'Art. 9',
      url: '/frameworks/eu-ai-act/art-9',
    };
    const controls: EUAIActControl[] = [
      { ...base, control_id: 'Art. 5', risk_tier: 'prohibited' },
      { ...base, control_id: 'Art. 9', risk_tier: 'high-risk' },
    ];

    const filtered = filterControlsForExport(controls, getFrameworkConfig('eu-ai-act'), {
      riskTier: 'high-risk',
    });

    expect(filtered.map((c) => c.control_id)).toEqual(['Art. 9']);
  });
});
