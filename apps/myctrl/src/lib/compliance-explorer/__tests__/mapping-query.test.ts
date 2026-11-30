import { afterEach, describe, expect, it, vi } from 'vitest';
import { getAllControls } from '@/data/controls';
import { buildCrosswalkIndexPayload } from '@/lib/search/build-artifacts';
import { executeVoiceTool } from '@/lib/voice/voice-tools';
import {
  answerMappingQuestion,
  isMappingQuestion,
  lookupMappings,
  makeMappingCatalog,
  VOICE_MAPPING_EVENT,
} from '../mapping-query';

const index = buildCrosswalkIndexPayload();
const published = Object.fromEntries(
  ['nist-800-53-r5', 'nist-csf-v2', 'fedramp-rev5'].map((fw) => [
    fw,
    getAllControls(fw).map((c) => c.control_id),
  ]),
);
const catalog = makeMappingCatalog(index, published);
const ask = (question: string) => answerMappingQuestion(question, catalog);

describe('Explore crosswalks', () => {
  it.each([
    'Does NIST AC-2 map to CSF PR.AA-01?',
    '/crosswalk PR.AA-01 to AC-02',
    'Does NIST AC two map to CSF PR dot AA zero one?',
    'Show me the crosswalk between NIST 800-53 AC-2 and CSF 2.0 PR.AA-01',
  ])('resolves both directions, punctuation and spoken IDs: %s', (question) => {
    expect(ask(question)).toMatchObject({
      kind: 'pair',
      relationship: 'direct',
      source: { name: expect.stringContaining('(draft)') },
    });
  });

  it('checks the precise enhancement, including a known control without a direct mapping', () => {
    expect(ask('Does AC-2(6) map to PR.AA-01?')).toMatchObject({
      kind: 'pair',
      relationship: 'none',
      left: { controlId: 'AC-2(6)' },
    });
  });

  it('keeps unknown or ambiguous endpoints out of mapping claims', () => {
    expect(ask('Crosswalk AC-9999 to PR.AA-01')).toMatchObject({ kind: 'notice' });
    expect(ask('Crosswalk 3.1.1')).toMatchObject({
      kind: 'notice',
      message: expect.stringContaining('Which framework'),
    });
    expect(ask('Crosswalk between AC-2 and missing')).toMatchObject({ kind: 'notice' });
    expect(ask('Crosswalk FedRAMP AC-2 to CSF PR.AA-01')).toMatchObject({
      kind: 'pair',
      relationship: 'none',
      left: { frameworkId: 'fedramp-rev5' },
    });
  });

  it('groups one control, filters by target framework, and links licensed references to their framework', () => {
    const result = ask('What does CSF DE.AE-02 map to in PCI?');
    expect(result).toMatchObject({ kind: 'control', groups: [{ frameworkId: 'pci-dss-v4' }] });
    if (result.kind === 'control')
      expect(result.groups[0].controls[0].href).toBe('/frameworks/pci-dss-v4');
    expect(ask('/crosswalk AC-2')).toMatchObject({
      kind: 'control',
      groups: expect.arrayContaining([
        expect.objectContaining({
          frameworkId: 'nist-csf-v2',
          controls: expect.arrayContaining([expect.objectContaining({ controlId: 'PR.AA-01' })]),
        }),
      ]),
    });
  });

  it('opens a framework pair and preserves existing non-mapping prompts', () => {
    expect(ask('Crosswalk CSF 2.0 and PCI DSS')).toEqual({
      kind: 'frameworks',
      from: 'nist-csf-v2',
      to: 'pci-dss-v4',
    });
    expect(isMappingQuestion('What does MAP-1.1 require?')).toBe(false);
  });

  it('labels references through CCI and local bridge overlays as indirect', () => {
    expect(ask('Crosswalk V-242376 to NIST SC-8')).toMatchObject({
      kind: 'pair',
      relationship: 'derived',
      source: { name: expect.stringContaining('DISA') },
    });
    const local = makeMappingCatalog(
      {
        pairs: [],
        bridge: [
          ['gdpr', { A: ['b'] }, { b: ['A'] }],
          ['hipaa-security', { B: ['b'] }, { b: ['B'] }],
        ],
      },
      {},
    );
    expect(
      lookupMappings(
        local,
        { frameworkId: 'gdpr', controlId: 'A' },
        { frameworkId: 'hipaa-security', controlId: 'B' },
      ),
    ).toMatchObject({ kind: 'pair', relationship: 'derived' });
  });

  it('checks a specific indirect target even when the same framework has other direct mappings', () => {
    const local = makeMappingCatalog(
      {
        pairs: [['gdpr', 'hipaa-security', { A: ['X'] }, { X: ['A'] }]],
        bridge: [
          ['gdpr', { A: ['hub'] }, { hub: ['A'] }],
          ['hipaa-security', { B: ['hub'] }, { hub: ['B'] }],
        ],
      },
      {},
    );
    expect(
      lookupMappings(
        local,
        { frameworkId: 'gdpr', controlId: 'A' },
        { frameworkId: 'hipaa-security', controlId: 'B' },
      ),
    ).toMatchObject({ kind: 'pair', relationship: 'derived' });
  });

  it('honors two selected controls with the same printed ID in different frameworks', () => {
    expect(
      answerMappingQuestion('/crosswalk AC-2 to AC-2', catalog, [
        { frameworkId: 'nist-800-53-r5', controlId: 'AC-2' },
        { frameworkId: 'fedramp-rev5', controlId: 'AC-2' },
      ]),
    ).toMatchObject({
      kind: 'pair',
      left: { frameworkId: 'nist-800-53-r5' },
      right: { frameworkId: 'fedramp-rev5' },
    });
  });

  it('keeps published legal and assessment identifiers when parsing mapping requests', () => {
    const local = makeMappingCatalog({ pairs: [], bridge: [] }, {
      gdpr: ['Article 5'], 'hipaa-security': ['§ 164.306(a)(1)'], 'nist-800-171a': ['3.1.1', '3.1.1[a]'],
    });
    for (const [query, id] of [
      ['GDPR Art. 5', 'Article 5'], ['GDPR Article 5', 'Article 5'],
      ['HIPAA § 164.306(a)(1)', '§ 164.306(a)(1)'], ['nist-800-171a 3.1.1[a]', '3.1.1[a]'],
    ]) {
      expect(answerMappingQuestion('Crosswalk ' + query, local)).toMatchObject({ kind: 'control', control: { controlId: id } });
    }
  });

  it.each([['ISO 42001', 'iso-42001'], ['ISO 23894', 'iso-23894'], ['FedRAMP 20x', 'fedramp-20x-ksi']])(
    'resolves the whole framework label %s', (label, id) => {
      expect(ask('Crosswalk AI RMF and ' + label)).toMatchObject({ kind: 'frameworks', to: id });
    },
  );

  afterEach(() => vi.unstubAllGlobals());
  it('returns the same exact answer through the live voice tool and sends it to Explore', async () => {
    const events = new EventTarget();
    const listener = vi.fn();
    events.addEventListener(VOICE_MAPPING_EVENT, listener);
    vi.stubGlobal('document', events);
    vi.stubGlobal('fetch', async (url: string) =>
      Response.json(url.includes('mapping-controls') ? published : index),
    );
    const answer = await executeVoiceTool('get_crosswalks', {
      frameworkId: 'nist-800-53-r5',
      controlId: 'AC-2',
      targetFrameworkId: 'nist-csf-v2',
      targetControlId: 'PR.AA-01',
    });
    expect(answer).toEqual(ask('Does NIST AC-2 map to CSF PR.AA-01?'));
    expect(listener.mock.calls[0][0].detail.answer).toEqual(answer);
  });
});
