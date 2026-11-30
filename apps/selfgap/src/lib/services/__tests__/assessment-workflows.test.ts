import { describe, expect, it } from 'vitest';
import type { ControlStatus } from '@/lib/db';
import { partitionAutoSuggestedStatuses } from '../assessment-workflows';

function suggested(controlId: string, overrides: Partial<ControlStatus> = {}): ControlStatus {
  return {
    id: `assess-1:fedramp-rev5:${controlId}`,
    assessmentId: 'assess-1',
    frameworkId: 'fedramp-rev5',
    controlId,
    status: 'partially-implemented',
    updatedAt: 100,
    autoSuggested: true,
    autoSuggestSource: 'nist-800-53-r5',
    confidence: 'high',
    ...overrides,
  };
}

describe('clearing auto-fill suggestions', () => {
  it('deletes suggestions the user never touched', () => {
    const { deleteIds, preserve } = partitionAutoSuggestedStatuses([suggested('AC-1'), suggested('AC-2')], 500);
    expect(deleteIds).toEqual(['assess-1:fedramp-rev5:AC-1', 'assess-1:fedramp-rev5:AC-2']);
    expect(preserve).toEqual([]);
  });

  it('keeps notes, owners, and CMVP links the user added to a suggested control', () => {
    const { deleteIds, preserve } = partitionAutoSuggestedStatuses([
      suggested('AC-1', { notes: 'SSO covers this; break-glass accounts are still local.' }),
      suggested('AC-2', { owner: 'Platform' }),
      suggested('SC-13', { linkedCmvpModuleIds: ['5203'] }),
      suggested('AC-3'),
    ], 500);

    expect(deleteIds).toEqual(['assess-1:fedramp-rev5:AC-3']);
    expect(preserve.map((record) => record.controlId)).toEqual(['AC-1', 'AC-2', 'SC-13']);
    expect(preserve[0].notes).toBe('SSO covers this; break-glass accounts are still local.');
    expect(preserve[1].owner).toBe('Platform');
    expect(preserve[2].linkedCmvpModuleIds).toEqual(['5203']);
  });

  it('undoes the suggestion itself on the records it keeps', () => {
    const { preserve } = partitionAutoSuggestedStatuses([suggested('AC-2', { owner: 'Platform' })], 500);
    expect(preserve[0]).toMatchObject({
      id: 'assess-1:fedramp-rev5:AC-2',
      status: 'not-assessed',
      autoSuggested: false,
      autoSuggestSource: undefined,
      confidence: undefined,
      updatedAt: 500,
    });
  });

  it('treats whitespace-only notes and owners, and an empty link list, as untouched', () => {
    const { deleteIds, preserve } = partitionAutoSuggestedStatuses([
      suggested('AC-1', { notes: '   ', owner: '\t', linkedCmvpModuleIds: [] }),
    ], 500);
    expect(deleteIds).toEqual(['assess-1:fedramp-rev5:AC-1']);
    expect(preserve).toEqual([]);
  });

  it('does not mutate the records it was given', () => {
    const original = suggested('AC-2', { owner: 'Platform' });
    partitionAutoSuggestedStatuses([original], 500);
    expect(original.status).toBe('partially-implemented');
    expect(original.autoSuggested).toBe(true);
  });
});
