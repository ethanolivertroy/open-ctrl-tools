import { describe, expect, it } from 'vitest';
import {
  buildComplianceExplorerIndex,
  getFedRamp20xExplorerIndex,
} from '../fedramp-20x-index';
import {
  autoTokenizeValue,
  createCommandToken,
  createEntityToken,
  findAutoTokenMatches,
  findInlineAutocomplete,
  findTopicMatches,
  parseComposerValue,
  searchExplorerEntities,
} from '../matcher';
import {
  EXAMPLE_PROMPTS,
  MAX_GROUNDED_PROMPT_CHARS,
  SITE_EXAMPLE_PROMPTS,
  buildDeterministicBrief,
  buildFollowUpSuggestions,
  compareEntities,
  resolveControlRef,
} from '../brief-builder';
import { buildSiteExplorerCatalog } from '../site-catalog-builder';
import { comparisonIdsFromHash, frameworkComparisonIds, frameworkComparisonUrl } from '../framework-comparison';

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

describe('site-wide GRC explorer catalog & engine', () => {
  const coreCatalog = buildSiteExplorerCatalog({ includeFlagshipControls: false });
  const fullCatalog = buildSiteExplorerCatalog({ includeFlagshipControls: true });
  const siteIndex = buildComplianceExplorerIndex(fullCatalog);

  it.each<[string, string[] | null]>([
    ['Compare GDPR and HIPAA', ['gdpr', 'hipaa-security']],
    ['What are the differences between HIPAA, GDPR and CCPA?', ['hipaa-security', 'gdpr', 'ccpa']],
    ['GDPR vs. HIPAA vs GDPR', ['gdpr', 'hipaa-security']],
    ['/compare GDPR and HIPAA', ['gdpr', 'hipaa-security']],
    ['/compare', []],
    ['Crosswalk NIST CSF and NIST 800-53', null],
    ['Compare AC-2 in NIST 800-53 to KSI-IAM-APM', null],
    ['Compare LLM01 and Bedrock', null],
  ])('routes the comparison question “%s” to its intended view', (question, expected) => {
    const { value } = autoTokenizeValue([question], siteIndex, { includeTrailingEnd: true });
    expect(frameworkComparisonIds(parseComposerValue(value, siteIndex))).toEqual(expected);
  });

  it('round-trips three ordered framework selections and distinguishes the empty picker from other views', () => {
    const ids = ['gdpr', 'ccpa', 'hipaa-security'];
    expect(comparisonIdsFromHash(new URL(frameworkComparisonUrl(ids), 'https://myctrl.tools').hash)).toEqual(ids);
    expect(comparisonIdsFromHash('#compare/ccpa/ccpa/gdpr')).toEqual(['ccpa', 'gdpr']);
    expect(comparisonIdsFromHash('#compare')).toEqual([]);
    expect(comparisonIdsFromHash('#mappings')).toBeNull();
  });

  it('indexes all 80 frameworks, 29 playbooks, and flagship + OWASP controls', () => {
    expect(coreCatalog.frameworks).toHaveLength(80);
    expect(coreCatalog.playbooks).toHaveLength(29);
    expect(coreCatalog.controls).toHaveLength(56);

    expect(fullCatalog.frameworks).toHaveLength(80);
    expect(fullCatalog.playbooks).toHaveLength(29);
    expect(fullCatalog.controls.length).toBeGreaterThanOrEqual(650);

    expect(siteIndex.frameworks).toHaveLength(80);
    expect(siteIndex.playbooks).toHaveLength(29);
    expect(siteIndex.controls.length).toBeGreaterThanOrEqual(650);
  });

  it('auto-tokenizes cross-GRC phrases without misfiring on lowercase prose', () => {
    const cases: Array<{ text: string; expectedIds: string[] }> = [
      { text: 'EU AI Act vs NIST AI RMF ', expectedIds: ['fw:eu-ai-act', 'fw:nist-ai-rmf'] },
      { text: 'LLM01 in Amazon Bedrock ', expectedIds: ['ctrl:owasp-llm-top10:LLM01', 'pb:bedrock'] },
      { text: 'AC-2 in NIST 800-53 ', expectedIds: ['ctrl:nist-800-53-r5:AC-2', 'fw:nist-800-53-r5'] },
      { text: 'HIPAA vs GDPR ', expectedIds: ['fw:hipaa-security', 'fw:gdpr'] },
      { text: 'Kubernetes ', expectedIds: ['pb:kubernetes'] },
    ];

    for (const { text, expectedIds } of cases) {
      const tokenized = autoTokenizeValue([text], siteIndex, { includeTrailingEnd: true });
      const parsed = parseComposerValue(tokenized.value, siteIndex);
      for (const expectedId of expectedIds) {
        expect(parsed.entityIds).toContain(expectedId);
      }
    }

    const proseMatches = findAutoTokenMatches(
      'check our security and access controls daily',
      siteIndex,
      { includeTrailingEnd: true },
    );
    expect(proseMatches).toHaveLength(0);
  });

  it('resolves every SITE_EXAMPLE_PROMPTS starter query cleanly and stays within prompt budget', () => {
    expect(SITE_EXAMPLE_PROMPTS.length).toBeGreaterThanOrEqual(5);

    for (const example of SITE_EXAMPLE_PROMPTS) {
      const value = example.createValue(siteIndex);
      const parsed = parseComposerValue(value, siteIndex);
      const brief = buildDeterministicBrief(parsed, siteIndex);
      const followUps = buildFollowUpSuggestions(parsed, siteIndex);

      expect(parsed.entities.length).toBeGreaterThanOrEqual(1);
      if (parsed.command === 'compare') {
        expect(parsed.entities.length).toBeGreaterThanOrEqual(2);
      }
      expect(brief.summaryPoints.length).toBeGreaterThan(0);
      expect(followUps.length).toBeGreaterThan(0);
      expect(brief.groundedPrompt.length).toBeLessThanOrEqual(MAX_GROUNDED_PROMPT_CHARS);
    }
  });

  it('compares fw:eu-ai-act vs fw:nist-ai-rmf with grounded GRC prompt budget', () => {
    const euAiAct = siteIndex.byId.get('fw:eu-ai-act');
    const nistAiRmf = siteIndex.byId.get('fw:nist-ai-rmf');
    expect(euAiAct).toBeDefined();
    expect(nistAiRmf).toBeDefined();

    const cmp = compareEntities(euAiAct!, nistAiRmf!, siteIndex);
    expect(cmp.metricRows.length).toBeGreaterThanOrEqual(3);

    const parsed = parseComposerValue(
      [createCommandToken('compare'), ' ', createEntityToken(euAiAct!), ' vs ', createEntityToken(nistAiRmf!)],
      siteIndex,
    );
    const brief = buildDeterministicBrief(parsed, siteIndex);

    expect(brief.groundedPrompt).toContain('Grounded GRC Reference Context (from myctrl.tools):');
    expect(brief.groundedPrompt.length).toBeLessThanOrEqual(MAX_GROUNDED_PROMPT_CHARS);
  });

  it('normalizes control identifiers case-insensitively when comparing KSI with playbook', () => {
    const apm = siteIndex.byId.get('KSI-IAM-APM')!;
    const okta = siteIndex.byId.get('pb:okta')!;
    expect(apm).toBeDefined();
    expect(okta).toBeDefined();

    const cmp = compareEntities(apm, okta, siteIndex);
    const reversed = compareEntities(okta, apm, siteIndex);

    expect(cmp.overlapKind).toBe('controls');
    expect(reversed.overlapKind).toBe('controls');

    const sharedLower = cmp.sharedControls.map((c) => c.toLowerCase());
    const reversedLower = reversed.sharedControls.map((c) => c.toLowerCase());
    for (const expectedCtrl of ['ac-2', 'ac-3', 'ia-2', 'ia-5', 'ia-8']) {
      expect(sharedLower).toContain(expectedCtrl);
      expect(reversedLower).toContain(expectedCtrl);
    }
  });

  it('preserves target frameworks on crosswalk references across briefs and controls', () => {
    const pm11 = siteIndex.byId.get('ctrl:nist-800-53-r5:PM-11')!;
    expect(pm11).toBeDefined();
    const pm11Brief = buildDeterministicBrief(
      parseComposerValue([createEntityToken(pm11)], siteIndex),
      siteIndex,
    );
    const pm11Map = new Map(pm11Brief.relatedControls.map((c) => [c.id, c.url]));
    expect(pm11Map.get('CP-2')).toBe('/frameworks/nist-800-53-r5/cp-2');
    expect(pm11Map.get('DE.AE-04')).toBe('/frameworks/nist-csf-v2/de-ae-4');
    expect(pm11Map.get('GV.OC-01')).toBe('/frameworks/nist-csf-v2/gv-oc-1');

    const prAa01 = siteIndex.byId.get('ctrl:nist-csf-v2:PR.AA-01')!;
    expect(prAa01).toBeDefined();
    const prAa01Brief = buildDeterministicBrief(
      parseComposerValue([createEntityToken(prAa01)], siteIndex),
      siteIndex,
    );
    const csfMap = new Map(prAa01Brief.relatedControls.map((c) => [c.id, c.url]));
    expect(csfMap.get('AC-1')).toBe('/frameworks/nist-800-53-r5/ac-1');
    expect(csfMap.get('AC-2')).toBe('/frameworks/nist-800-53-r5/ac-2');

    const cmmc = siteIndex.byId.get('ctrl:cmmc-v2:AC.L1-3.1.1')!;
    expect(cmmc).toBeDefined();
    const cmmcBrief = buildDeterministicBrief(
      parseComposerValue([createEntityToken(cmmc)], siteIndex),
      siteIndex,
    );
    const cmmcMap = new Map(cmmcBrief.relatedControls.map((c) => [c.id, c.url]));
    expect(cmmcMap.get('800-171 3.1.1')).toBe('/frameworks/nist-800-171-r2/3-1-1');

    // Pattern-based resolution works even without the full catalog loaded.
    const minimalIndex = getFedRamp20xExplorerIndex();
    expect(resolveControlRef('DE.AE-04', minimalIndex, 'nist-800-53-r5').url).toBe(
      '/frameworks/nist-csf-v2/de-ae-4',
    );
  });

  it('reports framework-to-framework overlap as families rather than control IDs', () => {
    const nist53 = siteIndex.byId.get('fw:nist-800-53-r5')!;
    const rev5 = siteIndex.byId.get('fw:fedramp-rev5')!;
    expect(nist53).toBeDefined();
    expect(rev5).toBeDefined();

    const cmp = compareEntities(nist53, rev5, siteIndex);
    expect(cmp.overlapKind).toBe('families');
    expect(cmp.sharedControls).toContain('AC');
    expect(cmp.sharedControls).toContain('AT');
  });

  it('preserves full playbook control mappings beyond 12 controls for overlap detection', () => {
    const bedrock = siteIndex.byId.get('pb:bedrock')!;
    const svcSin = siteIndex.byId.get('KSI-SVC-SIN')!;
    expect(bedrock).toBeDefined();
    expect(svcSin).toBeDefined();

    const cmp = compareEntities(bedrock, svcSin, siteIndex);
    const sharedLower = cmp.sharedControls.map((c) => c.toLowerCase());
    expect(sharedLower).toContain('sc-13');
    expect(sharedLower).toContain('sc-28');
  });

  it('carries the selected comparison pair into submitted deterministic briefs', () => {
    const apm = siteIndex.byId.get('KSI-IAM-APM')!;
    const jit = siteIndex.byId.get('KSI-IAM-JIT')!;
    const okta = siteIndex.byId.get('pb:okta')!;
    expect(apm).toBeDefined();
    expect(jit).toBeDefined();
    expect(okta).toBeDefined();

    const parsed = parseComposerValue(
      [
        createCommandToken('compare'),
        ' ',
        createEntityToken(apm),
        ' vs ',
        createEntityToken(jit),
        ' vs ',
        createEntityToken(okta),
      ],
      siteIndex,
    );

    const brief = buildDeterministicBrief(parsed, siteIndex, {
      comparePairIds: ['KSI-IAM-APM', 'pb:okta'],
    });

    expect(brief.title).toBe('KSI-IAM-APM vs Okta');
    expect(brief.summaryPoints[0]).toContain('Okta');
    expect(brief.summaryPoints[0]).not.toContain('KSI-IAM-JIT');
    expect(brief.groundedPrompt).toContain(
      'Comparing KSI-IAM-APM (Adopting Passwordless Methods) and Okta (Okta).',
    );
    expect(brief.groundedPrompt).toContain('Overlap: 5 shared controls');
  });

  it('compares matching units for mixed framework vs playbook or KSI pairs', () => {
    const nist53 = siteIndex.byId.get('fw:nist-800-53-r5')!;
    const rev5 = siteIndex.byId.get('fw:fedramp-rev5')!;
    const okta = siteIndex.byId.get('pb:okta')!;
    const apm = siteIndex.byId.get('KSI-IAM-APM')!;

    const nistVsOkta = compareEntities(nist53, okta, siteIndex);
    const oktaVsNist = compareEntities(okta, nist53, siteIndex);
    expect(nistVsOkta.overlapKind).toBe('controls');
    expect(oktaVsNist.overlapKind).toBe('controls');
    expect(nistVsOkta.sharedItems).toHaveLength(8);
    expect(oktaVsNist.sharedItems).toHaveLength(8);
    expect(nistVsOkta.sharedItems.map((i) => i.id)).toContain('AC-2');
    expect(nistVsOkta.sharedItems[0].url).toMatch(/^\/frameworks\/nist-800-53-r5\//);

    const nistVsApm = compareEntities(nist53, apm, siteIndex);
    expect(nistVsApm.overlapKind).toBe('controls');
    expect(nistVsApm.sharedItems.length).toBeGreaterThanOrEqual(8);
    expect(nistVsApm.sharedControls.map((c) => c.toLowerCase())).toContain('ac-2');

    const rev5VsOkta = compareEntities(rev5, okta, siteIndex);
    expect(rev5VsOkta.overlapKind).toBe('controls');
    expect(rev5VsOkta.sharedItems).toHaveLength(5);
    expect(rev5VsOkta.sharedItems[0].url).toMatch(/^\/frameworks\/fedramp-rev5\//);
  });

  it('retains framework identity when comparing playbook mappings', () => {
    const okta = siteIndex.byId.get('pb:okta')!;
    const k8s = siteIndex.byId.get('pb:kubernetes')!;

    const cmp = compareEntities(okta, k8s, siteIndex);
    const keys = cmp.sharedItems.map((item) => item.key);

    expect(keys).toContain('nist-800-53-r5:ac-3');
    expect(keys).toContain('nist-800-53-r5:au-2');
    expect(keys).toContain('nist-800-53-r5:au-3');
    expect(keys).toContain('cis-controls-v8:5.4');

    // Okta 6.4 (CIS Controls v8) must NOT match Kubernetes 6.4 (PCI DSS v4)
    expect(keys).not.toContain('cis-controls-v8:6.4');
    expect(keys).not.toContain('pci-dss-v4:6.4');
    expect(cmp.sharedControls).not.toContain('6.4');

    // Loaded frameworks get detail links; unloaded frameworks stay linkless
    const nistItem = cmp.sharedItems.find((i) => i.key === 'nist-800-53-r5:ac-3');
    const cisItem = cmp.sharedItems.find((i) => i.key === 'cis-controls-v8:5.4');
    expect(nistItem?.url).toBe('/frameworks/nist-800-53-r5/ac-3');
    expect(cisItem?.url).toBeUndefined();
  });

  it('provides inline autocomplete after command tokens and during bare typing', () => {
    const afterCompare = findInlineAutocomplete('\uFFFC ac-2', 0, siteIndex);
    expect(afterCompare).not.toBeNull();
    expect(afterCompare!.query).toBe('ac-2');
    expect(afterCompare!.start).toBe(2);
    expect(afterCompare!.end).toBe(6);
    expect(afterCompare!.items[0].id).toBe('ctrl:nist-800-53-r5:AC-2');

    const withOffset = findInlineAutocomplete('\uFFFC ac-2', 5, siteIndex);
    expect(withOffset).not.toBeNull();
    expect(withOffset!.start).toBe(7);
    expect(withOffset!.end).toBe(11);

    const euAi = findInlineAutocomplete('eu ai', 0, siteIndex);
    expect(euAi).not.toBeNull();
    expect(euAi!.items.map((i) => i.id)).toContain('fw:eu-ai-act');

    const vsNist = findInlineAutocomplete('\uFFFC vs nist 800', 0, siteIndex);
    expect(vsNist).not.toBeNull();
    expect(vsNist!.query).toBe('nist 800');
    expect(vsNist!.items.map((i) => i.id)).toContain('fw:nist-800-53-r5');

    const bedrock = findInlineAutocomplete('how to harden amazon bedr', 0, siteIndex);
    expect(bedrock).not.toBeNull();
    expect(bedrock!.query).toBe('amazon bedr');
    expect(bedrock!.items[0].id).toBe('pb:bedrock');

    const aliasK8s = findInlineAutocomplete('k8s', 0, siteIndex);
    expect(aliasK8s?.items.map((i) => i.id)).toContain('pb:kubernetes');

    const aliasKsi = findInlineAutocomplete('ksi-iam-02', 0, siteIndex);
    expect(aliasKsi?.items.map((i) => i.id)).toContain('KSI-IAM-APM');

    // Suppression rules
    expect(findInlineAutocomplete('\uFFFC ac-2 ', 0, siteIndex)).toBeNull();
    expect(findInlineAutocomplete('/com', 0, siteIndex)).toBeNull();
    expect(findInlineAutocomplete('@ac', 0, siteIndex)).toBeNull();
    expect(findInlineAutocomplete('a', 0, siteIndex)).toBeNull();
    expect(findInlineAutocomplete('what does this require', 0, siteIndex)).toBeNull();
    expect(findInlineAutocomplete('\uFFFC vs', 0, siteIndex)).toBeNull();

    // Respects excludeIds for already inserted tokens
    const excluded = findInlineAutocomplete('\uFFFC ac-2', 0, siteIndex, {
      excludeIds: new Set(['ctrl:nist-800-53-r5:AC-2']),
    });
    expect(excluded?.items.some((i) => i.id === 'ctrl:nist-800-53-r5:AC-2')).toBe(false);

    // Weighted direct entity search prioritizes exact code matches
    const awsResults = searchExplorerEntities('aws', siteIndex, { limit: 5 });
    expect(awsResults[0].id).toBe('pb:aws');
  });

  it('preserves full control crosswalks beyond slice limits for overlap comparison', () => {
    const govern1 = siteIndex.byId.get('ctrl:nist-ai-rmf:GOVERN-1.1')!;
    const govern3 = siteIndex.byId.get('ctrl:nist-ai-rmf:GOVERN-1.3')!;
    expect(govern1).toBeDefined();
    expect(govern3).toBeDefined();

    const cmp = compareEntities(govern1, govern3, siteIndex);
    const art9 = cmp.sharedItems.find((item) => /^art\.?\s*9$/i.test(item.id));
    expect(art9).toBeDefined();
    expect(art9?.url).toBe('/frameworks/eu-ai-act/art-9');
  });
});
