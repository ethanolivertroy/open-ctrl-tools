import { describe, expect, it } from 'vitest';
import {
  buildCoPilotWorkbenchPrompt,
  type CoPilotContext,
} from '../assessment-copilot-prompt';

function makeContext(overrides: Partial<CoPilotContext> = {}): CoPilotContext {
  return {
    controlId: overrides.controlId ?? 'AC-2',
    controlTitle: overrides.controlTitle ?? 'Account Management',
    controlDescription: overrides.controlDescription ?? 'Manage information system accounts.',
    family: overrides.family ?? 'AC',
    familyName: overrides.familyName ?? 'Access Control',
    baseline: overrides.baseline ?? 'moderate',
    status: overrides.status ?? 'partially-implemented',
    frameworkParameters: overrides.frameworkParameters,
    frameworkParametersLabel: overrides.frameworkParametersLabel,
    assessmentQuestions: overrides.assessmentQuestions,
    userNotes: overrides.userNotes,
    autoSuggestSource: overrides.autoSuggestSource,
    systemName: overrides.systemName,
    frameworkId: overrides.frameworkId ?? 'fedramp-rev5',
    evidenceItems: overrides.evidenceItems,
    application: overrides.application,
    frequency: overrides.frequency,
    linkedCmvpModules: overrides.linkedCmvpModules,
    assessmentCryptoSummary: overrides.assessmentCryptoSummary,
  };
}

describe('assessment co-pilot prompt helpers', () => {
  it('builds a generic workbench prompt when there is no source request', () => {
    const prompt = buildCoPilotWorkbenchPrompt(makeContext());

    expect(prompt).toContain('interactive assessment workbench');
    expect(prompt).toContain('AC-2');
    expect(prompt).toContain('FedRAMP Moderate assessment');
    expect(prompt).toContain('open gaps');
    expect(prompt).toContain('evidence');
  });

  it('threads the operator request into the workbench prompt', () => {
    const prompt = buildCoPilotWorkbenchPrompt(
      makeContext({ frameworkId: 'aiuc-1', application: 'Mandatory' }),
      'Show me the missing evidence and next remediation steps.',
    );

    expect(prompt).toContain('Focus on this operator request');
    expect(prompt).toContain('missing evidence and next remediation steps');
    expect(prompt).toContain('AIUC-1 assessment');
  });
});
