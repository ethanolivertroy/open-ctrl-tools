import { describe, expect, it } from 'vitest';
import type { Assessment } from '@/lib/db';
import { syncActiveAssessment } from '../useAssessmentDashboardState';

function makeAssessment(overrides: Partial<Assessment> = {}): Assessment {
  return {
    id: 'assess-1',
    projectId: 'proj-1',
    name: 'FedRAMP Moderate',
    targetFrameworks: ['fedramp-rev5'],
    createdAt: 100,
    updatedAt: 100,
    ...overrides,
  };
}

describe('syncActiveAssessment', () => {
  it('swaps the open assessment for the reloaded record', () => {
    const open = makeAssessment();
    const reloaded = makeAssessment({
      updatedAt: 200,
      crosswalkSources: [{ frameworkId: 'nist-800-53-r5', complianceLevel: 'full' }],
    });

    const synced = syncActiveAssessment(open, [makeAssessment({ id: 'other' }), reloaded]);

    // The freshly recorded source is visible, so a second auto-fill appends to it
    // instead of replacing it.
    expect(synced).toBe(reloaded);
    expect(synced?.crosswalkSources).toHaveLength(1);
  });

  it('keeps the open assessment when the reload does not contain it', () => {
    const open = makeAssessment();
    expect(syncActiveAssessment(open, [makeAssessment({ id: 'other' })])).toBe(open);
    expect(syncActiveAssessment(open, [])).toBe(open);
  });

  it('stays on the list when nothing is open', () => {
    expect(syncActiveAssessment(null, [makeAssessment()])).toBeNull();
  });
});
