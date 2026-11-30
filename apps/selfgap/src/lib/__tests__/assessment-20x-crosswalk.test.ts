import { describe, expect, it } from 'vitest';
import ksiData from '@/data/fedramp-20x-ksi.json';
import {
  buildKSItoRev5Map,
  buildRev5toKSIMap,
  normalizeKSIRelatedControlId,
} from '../assessment-20x-crosswalk';

interface RawKsi {
  control_id: string;
  related_controls?: string[];
}

const ksis = (ksiData as unknown as { controls: RawKsi[] }).controls;

describe('FedRAMP 20x to Rev 5 crosswalk index', () => {
  it('indexes every KSI, including ones the rules map to no Rev 5 control', () => {
    const forward = buildKSItoRev5Map();

    expect(forward.size).toBe(ksis.length);
    for (const ksi of ksis) {
      expect(forward.has(ksi.control_id)).toBe(true);
    }

    // The dataset really does contain unmapped indicators; they index as empty, not as a crash.
    const unmapped = ksis.filter((ksi) => !ksi.related_controls?.length);
    expect(unmapped.length).toBeGreaterThan(0);
    for (const ksi of unmapped) {
      expect(forward.get(ksi.control_id)).toEqual([]);
    }
  });

  it('carries every mapping into the reverse index, not only the ones before an unmapped KSI', () => {
    const reverse = buildRev5toKSIMap();

    for (const ksi of ksis) {
      for (const raw of ksi.related_controls ?? []) {
        expect(reverse.get(normalizeKSIRelatedControlId(raw))).toContain(ksi.control_id);
      }
    }

    // Indicators listed after the first unmapped one used to be dropped.
    const firstUnmapped = ksis.findIndex((ksi) => !ksi.related_controls?.length);
    const later = ksis.slice(firstUnmapped + 1).filter((ksi) => ksi.related_controls?.length);
    expect(later.length).toBeGreaterThan(0);
    const indexed = new Set([...reverse.values()].flat());
    for (const ksi of later) {
      expect(indexed.has(ksi.control_id)).toBe(true);
    }
  });

  it('returns the same complete index on repeated calls', () => {
    expect(buildKSItoRev5Map()).toBe(buildKSItoRev5Map());
    expect(buildKSItoRev5Map().size).toBe(ksis.length);
  });

  it('normalizes related control ids to Rev 5 form', () => {
    expect(normalizeKSIRelatedControlId('ac-3')).toBe('AC-3');
    expect(normalizeKSIRelatedControlId('ac-17.1')).toBe('AC-17(1)');
  });
});
