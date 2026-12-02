import { describe, expect, it } from 'vitest';
import {
  FEDRAMP_20X_CLASS_GUIDANCE,
  formatFedRamp20xClassScope,
  getFedRamp20xBadgeLabel,
  getFedRamp20xBadgeTooltip,
  getFedRamp20xMarkdownNotice,
} from '../fedramp-20x-class-guidance';
import { renderFrameworkMarkdown } from '@/lib/markdown-renderer';

describe('FedRAMP 20x Certification Class guidance', () => {
  it('covers all four Certification Classes (A, B, C, and D) and links to official FedRAMP 2026 guidance', () => {
    expect(FEDRAMP_20X_CLASS_GUIDANCE.classes.map((c) => c.id)).toEqual(['A', 'B', 'C', 'D']);
    expect(FEDRAMP_20X_CLASS_GUIDANCE.comparisonRows).toHaveLength(2);
    expect(FEDRAMP_20X_CLASS_GUIDANCE.distinctions.length).toBeGreaterThanOrEqual(3);
    expect(FEDRAMP_20X_CLASS_GUIDANCE.officialLinks.map((l) => l.href)).toEqual(
      expect.arrayContaining([
        'https://www.fedramp.gov/2026/agencies/use/classes/',
        'https://www.fedramp.gov/2026/providers/start/class/',
      ]),
    );
  });

  it('formats short and full badge labels with Class B / Class C context', () => {
    expect(getFedRamp20xBadgeLabel('LOW', 'short')).toBe('Class B');
    expect(getFedRamp20xBadgeLabel('MODERATE', 'short')).toBe('Class C');
    expect(getFedRamp20xBadgeLabel('LOW', 'full')).toBe('Class B (Low)');
    expect(getFedRamp20xBadgeLabel('MODERATE', 'full')).toBe('Class C (Moderate)');
    expect(getFedRamp20xBadgeTooltip('LOW')).toContain('do not map 1:1 to FIPS 199 impact levels');
    expect(getFedRamp20xBadgeTooltip('MODERATE')).toContain('do not map 1:1 to FIPS 199 impact levels');
  });

  it('describes KSI applicability without presenting Classes as FIPS 199 impact levels', () => {
    expect(formatFedRamp20xClassScope(true, true)).toContain('Class B & Class C');
    expect(formatFedRamp20xClassScope(false, true)).toContain('optional at Class B');
    expect(formatFedRamp20xClassScope(true, false)).toContain('Class B');
  });

  it('includes the Certification Class clarification note in fedramp-20x-ksi markdown', () => {
    const notice = getFedRamp20xMarkdownNotice();
    expect(notice).toContain('Certification Classes (A, B, C, and D)');
    expect(notice).toContain('Agency ATO');

    const md = renderFrameworkMarkdown('fedramp-20x-ksi');
    expect(md).toContain(notice);
  });
});
