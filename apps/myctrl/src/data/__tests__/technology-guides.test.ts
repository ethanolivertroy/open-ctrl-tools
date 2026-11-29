import { describe, expect, it } from 'vitest';
import { renderPlaybooksMarkdown } from '@/lib/markdown-renderer';
import {
  getAllTechnologyGuides,
  getTechnologiesForControl,
  getTechnologyById,
  getTechnologyPath,
} from '@/data/technology-guides';
import { generateUnifiedSearchIndex } from '@/data/unified-search';

describe('technology playbooks integration', () => {
  it('loads technology guides and resolves canonical paths', () => {
    const okta = getTechnologyById('okta');
    expect(okta).toBeDefined();
    expect(okta?.name).toBe('Okta');
    expect(okta?.category).toBe('identity');
    expect(getTechnologyPath(okta!)).toBe('/playbooks/okta');

    const githubActions = getTechnologyById('github-actions');
    expect(githubActions?.playbook).toBeDefined();
    expect(githubActions?.commands.length).toBeGreaterThan(0);
    expect(githubActions?.tools?.length).toBeGreaterThan(0);

    expect(getAllTechnologyGuides().length).toBeGreaterThan(10);
  });

  it('excludes the retired nist-cmvp-api playbook', () => {
    expect(getTechnologyById('nist-cmvp-api')).toBeUndefined();
  });

  it('indexes active playbooks without retired developer/CMVP routes', () => {
    const index = generateUnifiedSearchIndex();
    const oktaEntry = index.find(
      (candidate) =>
        candidate.type === 'guide' &&
        candidate.title === 'Okta' &&
        candidate.href === '/playbooks/okta',
    );
    expect(oktaEntry).toBeDefined();

    const retiredHrefs = new Set(['/developers', '/developers/api', '/playbooks/nist-cmvp-api', '/meta']);
    expect(index.some((entry) => retiredHrefs.has(entry.href))).toBe(false);
  });

  it('maps playbooks to controls across frameworks', () => {
    expect(
      getTechnologiesForControl('AC-2', 'nist-800-53-r5').some(
        (guide) => guide.id === 'okta',
      ),
    ).toBe(true);
  });

  it('renders playbooks markdown without retired entries', () => {
    const markdown = renderPlaybooksMarkdown();
    expect(markdown).toContain('**Okta** (Okta, Inc.):');
    expect(markdown).not.toContain('NIST CMVP API');
  });
});
