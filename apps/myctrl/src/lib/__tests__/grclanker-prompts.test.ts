import { describe, expect, it } from 'vitest';
import { buildGlobalGrcLankerSystemPrompt } from '../grclanker-prompts';

describe('GRCLanker prompt helpers', () => {
  it('builds a global orb prompt from page context', () => {
    const prompt = buildGlobalGrcLankerSystemPrompt({
      frameworkId: 'fedramp-rev5',
      controlId: 'AC-2',
    });
    expect(prompt).toContain('GRCLanker');
    expect(prompt).toContain('fedramp-rev5');
    expect(prompt).toContain('AC-2');
    expect(prompt).toContain('## Finding / Gap');
    expect(prompt).toContain('Do not escape markdown');
  });

  it('asks for clarification when no page context is open', () => {
    const prompt = buildGlobalGrcLankerSystemPrompt();
    expect(prompt).toContain('No page-specific control is open');
  });
});
