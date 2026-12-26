import { describe, expect, it } from 'vitest';
import { runSearch } from '../src/lib/api';
import { packages } from '../src/lib/catalog';
import { searchCatalog, tokenize } from '../src/lib/search';

const top = (query: string, options = {}) => runSearch(query, options).map((hit) => hit.item.slug);

describe('search', () => {
  it.each([
    ['audit my okta tenant for fedramp', 'go-go-okta-inspector'],
    ['okta', 'go-go-okta-inspector'],
    ['gcp audit', 'google-cloud-shell-audit'],
    ['github soc2', 'github-security-audit'],
    ['validate oscal', 'oscal-cli'],
    ['duo mfa', 'duo-audit'],
    ['slack', 'slack-audit'],
    ['splunk', 'splunk-audit'],
    ['azure', 'azure-cloud-shell-audit'],
    ['bedrock', 'wilma'],
    ['cisa kev', 'pi-kevin'],
    ['fips validated crypto modules', 'cmvp-tui'],
    ['emass', 'emass-skills'],
    ['drata', 'drata-cli'],
    ['istio mtls', 'mesh-security'],
    ['trust center', 'trust-me-bro-center'],
    ['gap assessment', 'selfgap'],
    ['architecture diagram', 'diagram-kit'],
    ['pqc', 'post-quantum-crypto'],
    ['terraform pull request review', 'controlbot'],
  ])('"%s" finds %s first', (query, expected) => {
    expect(top(query)[0]).toBe(expected);
  });

  it('ranks the maintained Okta auditor above its legacy predecessor', () => {
    const results = top('okta inspector');
    expect(results.indexOf('go-go-okta-inspector')).toBeLessThan(results.indexOf('okta-inspector-py'));
  });

  it('applies filters', () => {
    expect(runSearch('audit', { category: 'auditors', limit: 50 }).every((hit) => hit.item.category === 'auditors')).toBe(true);
    expect(runSearch('', { target: 'okta', limit: 50 }).map((hit) => hit.item.slug)).toContain('go-go-okta-inspector');
    expect(runSearch('', { framework: 'pci dss', limit: 50 }).every((hit) => hit.item.frameworks.includes('PCI DSS'))).toBe(true);
  });

  it('returns nothing for a query the catalog cannot answer', () => {
    expect(top('kubernetes helm chart linting for sap hana')).not.toContain('duo-audit');
    expect(top('zzzzqqq')).toEqual([]);
  });

  it('respects the limit', () => {
    expect(runSearch('fedramp', { limit: 3 })).toHaveLength(3);
  });

  it('works without README text, as it does in the browser', () => {
    const slim = packages.map(({ readme: _readme, ...rest }) => rest);
    expect(searchCatalog(slim, 'okta fedramp')[0].item.slug).toBe('go-go-okta-inspector');
  });

  it('drops filler words but keeps a query made only of them', () => {
    expect(tokenize('audit my Okta tenant for FedRAMP')).toEqual(['audit', 'okta', 'tenant', 'fedramp']);
    expect(tokenize('what can I use')).toEqual(['what', 'can', 'use']);
    expect(tokenize('NIST 800-53')).toEqual(['nist', '800-53']);
  });
});
