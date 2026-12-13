import Fuse from 'fuse.js';
import { describe, expect, it } from 'vitest';
import type { FrameworkSearchEntry, SearchEntry, UnifiedSearchEntry } from '@/data/types';
import {
  CONTROL_SEARCH_FUSE_KEYS,
  CONTROL_SEARCH_FUSE_OPTIONS,
  UNIFIED_SEARCH_FUSE_KEYS,
  UNIFIED_SEARCH_FUSE_OPTIONS,
} from '../fuse-config';
import {
  matchesFrameworkEntry,
  parseRichSearchQuery,
  runControlRichSearch,
  runUnifiedRichSearch,
  tokenizeRichQuery,
} from '../rich-query';

const UNIFIED_FIXTURES: UnifiedSearchEntry[] = [
  {
    type: 'control',
    id: 'AC-2',
    title: 'Account Management',
    description: 'Manage system accounts, including establishing, activating, modifying, and reviewing accounts.',
    family: 'AC',
    frameworkId: 'nist-800-53-r5',
    href: '/frameworks/nist-800-53-r5/controls/ac-2',
    baselines: ['LOW', 'MODERATE', 'HIGH'],
    tags: [],
  },
  {
    type: 'control',
    id: 'AC-2(1)',
    title: 'Automated System Account Management',
    description: 'Support the management of system accounts using automated mechanisms.',
    family: 'AC',
    frameworkId: 'nist-800-53-r5',
    href: '/frameworks/nist-800-53-r5/controls/ac-2-1',
    baselines: ['MODERATE', 'HIGH'],
    tags: [],
  },
  {
    type: 'control',
    id: 'SC-13',
    title: 'Cryptographic Protection',
    description: 'Determine the cryptographic uses required and implement FIPS-validated encryption.',
    family: 'SC',
    frameworkId: 'fedramp-rev5',
    href: '/frameworks/fedramp-rev5/controls/sc-13',
    baselines: ['HIGH'],
    tags: [],
  },
  {
    type: 'control',
    id: 'LLM01',
    title: 'Prompt Injection',
    description: 'Manipulating a large language model through crafted inputs.',
    family: 'LLM',
    frameworkId: 'owasp-llm-top10',
    href: '/frameworks/owasp-llm-top10/controls/llm01',
    baselines: [],
    tags: [],
  },
  {
    type: 'framework',
    frameworkId: 'nist-800-53-r5',
    title: 'NIST SP 800-53 Rev 5',
    description: 'Security and Privacy Controls for Information Systems and Organizations.',
    href: '/frameworks/nist-800-53-r5',
    controlCount: 1189,
    version: 'Rev 5',
    tags: ['Federal', 'Security'],
  },
  {
    type: 'guide',
    title: 'Okta Account Management Playbook',
    description: 'Implementing automated lifecycle and account management in Okta.',
    href: '/playbooks/okta-ac-2',
    category: 'Identity',
    vendor: 'Okta',
    tags: ['Federal', 'Identity'],
  },
  {
    type: 'crosswalk',
    title: 'NIST CSF 2.0 to NIST 800-53 Rev 5',
    description: 'Mapping between CSF subcategories and 800-53 controls.',
    href: '/crosswalk/nist-csf-v2-to-nist-800-53-r5',
    fromFramework: 'nist-csf-v2',
    toFramework: 'nist-800-53-r5',
    tags: ['Federal'],
  },
  {
    type: 'page',
    title: 'About myctrl.tools',
    description: 'Open-source compliance reference for security account management and frameworks.',
    href: '/about',
    tags: ['Reference'],
  },
];

const CONTROL_FIXTURES: SearchEntry[] = UNIFIED_FIXTURES.filter(
  (e): e is Extract<UnifiedSearchEntry, { type: 'control' }> => e.type === 'control',
).map(({ id, title, family, description, baselines, href, frameworkId }) => ({
  id,
  title,
  family,
  description,
  baselines,
  href,
  frameworkId,
}));

const FRAMEWORK_OPTIONS = [
  { id: 'nist-800-53-r5', label: 'NIST SP 800-53 Rev 5' },
  { id: 'fedramp-rev5', label: 'FedRAMP Rev 5' },
  { id: 'owasp-llm-top10', label: 'OWASP LLM Top 10' },
];

const unifiedFuse = new Fuse(UNIFIED_FIXTURES, {
  ...UNIFIED_SEARCH_FUSE_OPTIONS,
  keys: [...UNIFIED_SEARCH_FUSE_KEYS],
});

const controlFuse = new Fuse(CONTROL_FIXTURES, {
  ...CONTROL_SEARCH_FUSE_OPTIONS,
  keys: [...CONTROL_SEARCH_FUSE_KEYS],
});

describe('rich-query tokenizer & parser', () => {
  it('preserves control enhancement IDs like AC-2(1) as single text tokens', () => {
    const tokens = tokenizeRichQuery('framework:nist-800-53-r5 AC-2(1)');
    const nonWs = tokens.filter((t) => t.type !== 'whitespace');
    expect(nonWs).toHaveLength(2);
    expect(nonWs[0]).toMatchObject({
      type: 'keyword',
      keywordLower: 'framework',
      innerValue: 'nist-800-53-r5',
    });
    expect(nonWs[1]).toMatchObject({
      type: 'text',
      raw: 'AC-2(1)',
      innerValue: 'AC-2(1)',
    });
  });

  it('parses operators, combinators, quoted values, and grouping delimiters', () => {
    const parsed = parseRichSearchQuery(
      '(framework:"NIST SP 800-53 Rev 5" OR framework:fedramp-rev5) AND -baseline:LOW encryption',
    );
    expect(parsed.hasStructuredFilters).toBe(true);
    expect(parsed.hasBooleanLogic).toBe(true);
    expect(parsed.hasNegation).toBe(true);
    expect(parsed.fuseQuery).toBe('encryption');
    expect(parsed.ast?.type).toBe('and');
  });

  it('tolerates incomplete mid-typing queries gracefully', () => {
    expect(() => parseRichSearchQuery('framework:')).not.toThrow();
    expect(parseRichSearchQuery('framework:').ast).toBeNull();

    const dangling = parseRichSearchQuery('(framework:nist-800-53-r5 OR ');
    expect(dangling.activeFrameworks).toEqual(['nist-800-53-r5']);
    expect(dangling.ast).not.toBeNull();
  });

  it('keeps legacy shorthand prefixes compatible (fed:ac-2, nist:ac-2, owasp:injection)', () => {
    const fed = parseRichSearchQuery('fed:ac-2');
    expect(fed.singleCategoryLabel).toBe('Federal');
    expect(fed.fuseQuery).toBe('ac-2');

    const nist = parseRichSearchQuery('nist:AC-2(1)');
    expect(nist.singleFrameworkId).toBe('nist-800-53-r5');
    expect(nist.fuseQuery).toBe('AC-2(1)');

    const owasp = parseRichSearchQuery('owasp:injection');
    expect(owasp.singleCategoryLabel).toBe('OWASP');
    expect(owasp.fuseQuery).toBe('injection');
  });
});

describe('runUnifiedRichSearch', () => {
  it('filters by framework, baseline, and family with free text', () => {
    const { candidates } = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'framework:nist-800-53-r5 baseline:HIGH family:AC automated',
      FRAMEWORK_OPTIONS,
    );
    expect(candidates.map((c) => (c.type === 'control' ? c.id : c.title))).toEqual(['AC-2(1)']);
  });

  it('supports type:playbook alias and negation (-type:page -type:control)', () => {
    const playbooks = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'type:playbook',
      FRAMEWORK_OPTIONS,
    );
    expect(playbooks.candidates).toHaveLength(1);
    expect(playbooks.candidates[0].type).toBe('guide');

    const excluded = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'account management -type:page -type:control',
      FRAMEWORK_OPTIONS,
    );
    expect(excluded.candidates.every((c) => c.type !== 'page' && c.type !== 'control')).toBe(true);
    expect(excluded.candidates.some((c) => c.type === 'guide')).toBe(true);
  });

  it('evaluates grouped OR boolean logic across frameworks and exclusions', () => {
    const { candidates } = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      '(framework:nist-800-53-r5 OR framework:fedramp-rev5) type:control -baseline:LOW',
      FRAMEWORK_OPTIONS,
    );
    expect(candidates.map((c) => (c.type === 'control' ? c.id : c.title)).sort()).toEqual([
      'AC-2(1)',
      'SC-13',
    ]);
  });

  it('evaluates OR across free-text terms with fuzzy matching', () => {
    const { candidates } = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'encryption OR injection',
      FRAMEWORK_OPTIONS,
    );
    const ids = candidates.map((c) => (c.type === 'control' ? c.id : c.title));
    expect(ids).toContain('SC-13');
    expect(ids).toContain('LLM01');
    expect(ids).not.toContain('AC-2');
  });

  it('excludes entries matching negated free-text terms', () => {
    const { candidates } = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'framework:nist-800-53-r5 type:control account -automated',
      FRAMEWORK_OPTIONS,
    );
    expect(candidates.map((c) => (c.type === 'control' ? c.id : c.title))).toEqual(['AC-2']);
  });

  it('matches framework filter against controls, frameworks, and crosswalks', () => {
    const { candidates } = runUnifiedRichSearch(
      UNIFIED_FIXTURES,
      () => unifiedFuse,
      'framework:nist-800-53-r5',
      FRAMEWORK_OPTIONS,
    );
    const types = new Set(candidates.map((c) => c.type));
    expect(types.has('control')).toBe(true);
    expect(types.has('framework')).toBe(true);
    expect(types.has('crosswalk')).toBe(true);
    expect(types.has('page')).toBe(false);
  });
});

describe('runControlRichSearch & matchesFrameworkEntry', () => {
  it('supports structured queries and legacy prefixes on control entries', () => {
    const structured = runControlRichSearch(
      CONTROL_FIXTURES,
      controlFuse,
      'category:federal baseline:HIGH -family:AC',
      FRAMEWORK_OPTIONS,
    );
    expect(structured.candidates.map((c) => c.id)).toEqual(['SC-13']);

    const legacy = runControlRichSearch(
      CONTROL_FIXTURES,
      controlFuse,
      'owasp:injection',
      FRAMEWORK_OPTIONS,
    );
    expect(legacy.candidates.map((c) => c.id)).toEqual(['LLM01']);
  });

  it('matches FrameworkSearchEntry against category and framework filters', () => {
    const fwEntry: FrameworkSearchEntry = {
      type: 'framework',
      frameworkId: 'nist-800-53-r5',
      title: 'NIST SP 800-53 Rev 5',
      description: 'Security and Privacy Controls',
      href: '/frameworks/nist-800-53-r5',
      controlCount: 1189,
      version: 'Rev 5',
      tags: ['Federal', 'Security'],
    };

    const catParsed = parseRichSearchQuery('category:federal');
    expect(matchesFrameworkEntry(catParsed.ast!, fwEntry, { frameworkOptions: FRAMEWORK_OPTIONS })).toBe(true);

    const negParsed = parseRichSearchQuery('-category:ai');
    expect(matchesFrameworkEntry(negParsed.ast!, fwEntry, { frameworkOptions: FRAMEWORK_OPTIONS })).toBe(true);

    const aiParsed = parseRichSearchQuery('category:ai');
    expect(matchesFrameworkEntry(aiParsed.ast!, fwEntry, { frameworkOptions: FRAMEWORK_OPTIONS })).toBe(false);
  });
});
