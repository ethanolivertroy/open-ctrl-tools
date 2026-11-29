import { describe, expect, it } from 'vitest';
import { getFedRamp20xExplorerIndex } from '../fedramp-20x-index';
import {
  autoTokenizeValue,
  createCommandToken,
  createEntityToken,
  findAutoTokenMatches,
  findTopicMatches,
  parseComposerValue,
} from '../matcher';
import {
  EXAMPLE_PROMPTS,
  MAX_GROUNDED_PROMPT_CHARS,
  buildDeterministicBrief,
  buildFollowUpSuggestions,
  compareEntities,
} from '../brief-builder';

describe('FedRAMP 20x compliance explorer index', () => {
  const index = getFedRamp20xExplorerIndex();

  it('indexes all 46 KSIs, 11 FRMR processes (160 requirements), 10 families, and 49 glossary terms', () => {
    expect(index.ksis).toHaveLength(46);
    expect(index.processes).toHaveLength(11);
    expect(index.families).toHaveLength(10);
    expect(index.glossaryTerms).toHaveLength(49);

    const totalRequirements = index.processes.reduce(
      (sum, proc) => sum + proc.requirements.length,
      0,
    );
    expect(totalRequirements).toBe(160);
  });

  it('resolves KSI codes, FKA pilot IDs, FRMR codes, and family codes', () => {
    expect(index.byId.get('KSI-IAM-APM')?.title).toBe('Adopting Passwordless Methods');
    expect(index.byCode.get('ksi-iam-02')?.id).toBe('KSI-IAM-APM');
    expect(index.byCode.get('vdr')?.id).toBe('FRMR-VDR');
    expect(index.byCode.get('frr-pva')?.id).toBe('FRMR-PVA');
    expect(index.byCode.get('ksi-iam')?.id).toBe('FAM-IAM');

    for (const ksi of index.ksis) {
      expect(ksi.url).toMatch(/^\/frameworks\/fedramp-20x-ksi\/[a-z0-9-]+$/);
      expect(ksi.familyUrl).toMatch(/^\/frameworks\/fedramp-20x-ksi\/family\/[a-z0-9-]+$/);
    }
  });
});

describe('auto-tokenization and boundary safety', () => {
  const index = getFedRamp20xExplorerIndex();

  it('auto-tokenizes KSI IDs, lowercase IDs, FKA aliases, and FRMR process codes after a delimiter', () => {
    const matches = findAutoTokenMatches('Compare ksi-iam-apm vs KSI-IAM-04 and VDR ', index, {
      includeTrailingEnd: false,
    });
    expect(matches.map((m) => m.entityId)).toEqual([
      'KSI-IAM-APM',
      'KSI-IAM-JIT',
      'FRMR-VDR',
    ]);
  });

  it('does not false-trigger on lowercase English words like ads, ksi, or mas', () => {
    const matches = findAutoTokenMatches('ads and ksi and mas in lowercase ', index, {
      includeTrailingEnd: false,
    });
    expect(matches).toEqual([]);
  });

  it('does not interrupt mid-word typing before a trailing delimiter', () => {
    expect(
      findAutoTokenMatches('What does KSI-IAM-APM', index, { includeTrailingEnd: false }),
    ).toEqual([]);

    expect(
      findAutoTokenMatches('What does KSI-', index, { includeTrailingEnd: false }),
    ).toEqual([]);

    expect(
      findAutoTokenMatches('What does KSI-IAM-APM', index, { includeTrailingEnd: true }).map(
        (m) => m.entityId,
      ),
    ).toEqual(['KSI-IAM-APM']);
  });

  it('respects suppressed tokens after user revert/removal', () => {
    const suppressed = new Set(['ksi-iam-apm']);
    const result = autoTokenizeValue(['Check KSI-IAM-APM and VDR'], index, {
      suppressed,
      includeTrailingEnd: true,
    });

    expect(result.changed).toBe(true);
    expect(result.insertedTokens).toHaveLength(1);
    expect(result.insertedTokens[0]?.value).toBe('FRMR-VDR');
  });
});

describe('topic & glossary matching', () => {
  const index = getFedRamp20xExplorerIndex();

  it('matches FRD glossary terms and acronyms non-overlapping and tags highlight sections', () => {
    const matches = findTopicMatches(
      'How does Persistent Validation apply to Overdue Vulnerability and KEV in OAR?',
      index,
    );

    const labels = matches.map((m) => m.label);
    expect(labels).toContain('Persistent Validation');
    expect(labels).toContain('Overdue Vulnerability');
    expect(labels).toContain('Known Exploited Vulnerability (KEV)');
    expect(labels).toContain('Ongoing Authorization Report (OAR)');

    const pv = matches.find((m) => m.label === 'Persistent Validation');
    expect(pv?.highlightSections).toContain('evidence');
    expect(pv?.highlightSections).toContain('glossary');
  });

  it('handles zero-width space (\\u200B) anchor characters without shifting match offsets', () => {
    const text = '\u200B Persistent Validation and CLI queries';
    const matches = findTopicMatches(text, index);
    expect(matches.length).toBeGreaterThanOrEqual(2);
    for (const m of matches) {
      expect(text.slice(m.start, m.end)).toBe(m.matchedText);
    }
  });
});

describe('composer parsing, comparison, follow-ups, and deterministic brief', () => {
  const index = getFedRamp20xExplorerIndex();

  it('parses slash command, entities, topics, and glossary terms', () => {
    const apm = index.byId.get('KSI-IAM-APM')!;
    const jit = index.byId.get('KSI-IAM-JIT')!;
    const parsed = parseComposerValue(
      [
        createCommandToken('compare'),
        ' ',
        createEntityToken(apm),
        ' vs ',
        createEntityToken(jit),
        ' on Privileged account and CLI evidence',
      ],
      index,
    );

    expect(parsed.command).toBe('compare');
    expect(parsed.entityIds).toEqual(['KSI-IAM-APM', 'KSI-IAM-JIT']);
    expect(parsed.glossaryTerms.some((t) => t.term === 'Privileged account')).toBe(true);
    expect(parsed.highlightedSections.has('evidence')).toBe(true);
  });

  it('compares two KSIs side by side with shared controls and tooling', () => {
    const apm = index.byId.get('KSI-IAM-APM')!;
    const jit = index.byId.get('KSI-IAM-JIT')!;
    const cmp = compareEntities(apm, jit, index);

    expect(cmp.sharedControls).toContain('ac-2');
    expect(cmp.sharedControls).toContain('ac-3');
    expect(cmp.metricRows).toHaveLength(4);
  });

  it('generates deterministic briefs, grounded prompts, and follow-up chips with $0 AI', () => {
    for (const example of EXAMPLE_PROMPTS) {
      const value = example.createValue(index);
      const parsed = parseComposerValue(value, index);
      const brief = buildDeterministicBrief(parsed, index);
      const followUps = buildFollowUpSuggestions(parsed, index);

      expect(brief.summaryPoints.length).toBeGreaterThan(0);
      expect(brief.groundedPrompt).toContain('Grounded FedRAMP 20x Reference Context');
      expect(followUps.length).toBeGreaterThan(0);
    }
  });

  it('caps grounded prompts within /api/generate 5,000-character limit even on heavy comparisons', () => {
    const ced = index.byId.get('KSI-CED-RAT')!;
    const scr = index.byId.get('KSI-SCR-MON')!;
    const parsed = parseComposerValue(
      [createCommandToken('compare'), ' ', createEntityToken(ced), ' vs ', createEntityToken(scr)],
      index,
    );
    const brief = buildDeterministicBrief(parsed, index);

    expect(brief.groundedPrompt).toContain('Grounded FedRAMP 20x Reference Context');
    expect(brief.groundedPrompt.length).toBeLessThanOrEqual(MAX_GROUNDED_PROMPT_CHARS);
    expect(brief.groundedPrompt.length).toBeLessThanOrEqual(5000);
  });
});
