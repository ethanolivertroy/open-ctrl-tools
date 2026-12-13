import type Fuse from 'fuse.js';
import type {
  FrameworkSearchEntry,
  SearchEntry,
  SearchEntryType,
  UnifiedSearchEntry,
} from '@/data/types';
import {
  CATEGORY_LABELS,
  CATEGORY_PREFIX_MAP,
  FRAMEWORK_LABELS,
  PREFIX_MAP,
} from '@/lib/search-constants';
import type { FrameworkOption } from './build-artifacts';

export const RICH_SEARCH_OPERATORS = ['-'] as const;
export const RICH_SEARCH_COMBINATORS = ['AND', 'OR'] as const;
export const RICH_SEARCH_DELIMITERS = ['()'] as const;

export const RICH_SEARCH_OPERATORS_ATTR = '-';
export const RICH_SEARCH_COMBINATORS_ATTR = 'AND OR';
export const RICH_SEARCH_DELIMITERS_ATTR = '()';

export const CANONICAL_KEYWORDS = [
  'framework',
  'category',
  'type',
  'baseline',
  'family',
  'tag',
] as const;

export type CanonicalKeyword = (typeof CANONICAL_KEYWORDS)[number];

const KEYWORD_ALIASES: Record<string, CanonicalKeyword> = {
  framework: 'framework',
  fw: 'framework',
  category: 'category',
  cat: 'category',
  type: 'type',
  baseline: 'baseline',
  base: 'baseline',
  family: 'family',
  fam: 'family',
  tag: 'tag',
};

const TYPE_ALIASES: Record<string, SearchEntryType> = {
  control: 'control',
  controls: 'control',
  framework: 'framework',
  frameworks: 'framework',
  guide: 'guide',
  guides: 'guide',
  playbook: 'guide',
  playbooks: 'guide',
  crosswalk: 'crosswalk',
  crosswalks: 'crosswalk',
  page: 'page',
  pages: 'page',
};

export interface RichSearchToken {
  type: 'whitespace' | 'delimiter' | 'combinator' | 'keyword' | 'text';
  raw: string;
  start: number;
  end: number;
  operator?: string | null;
  delimiter?: string;
  role?: 'open' | 'close';
  combinator?: 'AND' | 'OR';
  keyword?: string;
  keywordLower?: string;
  innerValue?: string;
  quoted?: boolean;
}

export type QueryNode =
  | { type: 'and'; children: QueryNode[] }
  | { type: 'or'; children: QueryNode[] }
  | { type: 'not'; child: QueryNode }
  | { type: 'keyword'; keyword: CanonicalKeyword; value: string; rawKeyword: string }
  | { type: 'text'; value: string; quoted: boolean };

export interface ParsedRichQuery {
  raw: string;
  tokens: RichSearchToken[];
  ast: QueryNode | null;
  hasStructuredFilters: boolean;
  hasNegation: boolean;
  hasBooleanLogic: boolean;
  hasOrText: boolean;
  fuseQuery: string;
  textTerms: string[];
  activeFrameworks: string[];
  activeCategories: string[];
  activeTypes: SearchEntryType[];
  /** Legacy-compatible single framework filter (when exactly one positive top-level framework is active and no OR/negation). */
  singleFrameworkId: string | null;
  /** Legacy-compatible category framework IDs (when a single positive category filter is active and no OR/negation). */
  singleCategoryLabel: string | null;
  singleCategoryFrameworks: string[] | null;
}

export interface RichMatchOptions {
  frameworkOptions?: readonly FrameworkOption[];
  /** When true, free-text nodes inside positive branches are assumed already matched by Fuse (unless negated or inside OR). */
  skipPositiveTextMatch?: boolean;
  /** Optional per-term Fuse match sets (keyed by lowercased term) so OR queries retain fuzzy matching. */
  fuzzyTermMatches?: ReadonlyMap<string, ReadonlySet<unknown>>;
}

function isWhitespace(ch: string): boolean {
  return /\s/.test(ch);
}

/**
 * Tokenize a query string compatibly with `<rich-input>` while preserving
 * control enhancement IDs like `AC-2(1)` or `SC-7(3)` as single text tokens.
 */
export function tokenizeRichQuery(input: string): RichSearchToken[] {
  if (!input) return [];

  const rawTokens: RichSearchToken[] = [];
  const len = input.length;
  let i = 0;

  while (i < len) {
    // 1. Whitespace
    if (isWhitespace(input[i])) {
      const wsStart = i;
      while (i < len && isWhitespace(input[i])) i++;
      rawTokens.push({
        type: 'whitespace',
        raw: input.slice(wsStart, i),
        start: wsStart,
        end: i,
      });
      continue;
    }

    // 2. Grouping delimiters '(' and ')'
    if (input[i] === '(' || input[i] === ')') {
      const ch = input[i];
      rawTokens.push({
        type: 'delimiter',
        delimiter: ch,
        role: ch === '(' ? 'open' : 'close',
        raw: ch,
        start: i,
        end: i + 1,
      });
      i++;
      continue;
    }

    const tokenStart = i;
    const remaining = input.slice(i);

    // 3. Standalone negated group prefix `-(...)`
    if (input[i] === '-' && i + 1 < len && input[i + 1] === '(') {
      rawTokens.push({
        type: 'text',
        raw: '-',
        operator: '-',
        start: i,
        end: i + 1,
      });
      i++;
      continue;
    }

    // 4. Quoted standalone text phrase (optional leading `-`)
    const hasNegPrefix = input[i] === '-';
    const quoteIdx = hasNegPrefix ? i + 1 : i;
    if (quoteIdx < len && (input[quoteIdx] === '"' || input[quoteIdx] === "'")) {
      const quoteChar = input[quoteIdx];
      i = quoteIdx + 1;
      const innerStart = i;
      while (i < len && input[i] !== quoteChar) i++;
      const innerEnd = i;
      if (i < len && input[i] === quoteChar) i++;
      rawTokens.push({
        type: 'text',
        raw: input.slice(tokenStart, i),
        innerValue: input.slice(innerStart, innerEnd),
        operator: hasNegPrefix ? '-' : null,
        quoted: true,
        start: tokenStart,
        end: i,
      });
      continue;
    }

    // 5. Optional `-` operator followed by keyword pattern `[a-zA-Z0-9][a-zA-Z0-9_-]*:`
    let colonMatch: RegExpMatchArray | null = null;
    let operator: string | null = null;

    if (hasNegPrefix) {
      const afterOp = remaining.slice(1);
      const m = afterOp.match(/^([a-zA-Z0-9][a-zA-Z0-9_-]*):/);
      if (m) {
        colonMatch = m;
        operator = '-';
      }
    } else {
      colonMatch = remaining.match(/^([a-zA-Z0-9][a-zA-Z0-9_-]*):/);
    }

    if (colonMatch) {
      const keyword = colonMatch[1];
      const opLen = operator ? 1 : 0;
      i = tokenStart + opLen + keyword.length + 1;

      let quoted = false;
      let innerStart = i;
      let innerEnd = i;

      if (i < len && (input[i] === '"' || input[i] === "'")) {
        quoted = true;
        const quoteChar = input[i];
        i++;
        innerStart = i;
        while (i < len && input[i] !== quoteChar) i++;
        innerEnd = i;
        if (i < len && input[i] === quoteChar) i++;
      } else {
        innerStart = i;
        while (i < len && !isWhitespace(input[i]) && input[i] !== '(' && input[i] !== ')') {
          i++;
        }
        // Preserve enhancement suffix inside unquoted keyword value like `nist:AC-2(1)`
        if (
          i < len &&
          input[i] === '(' &&
          i > innerStart
        ) {
          const closeIdx = input.indexOf(')', i + 1);
          if (closeIdx > i + 1) {
            const inside = input.slice(i + 1, closeIdx);
            if (/^[a-zA-Z0-9._-]+$/.test(inside)) {
              i = closeIdx + 1;
            }
          }
        }
        innerEnd = i;
      }

      rawTokens.push({
        type: 'keyword',
        raw: input.slice(tokenStart, i),
        start: tokenStart,
        end: i,
        operator,
        keyword,
        keywordLower: keyword.toLowerCase(),
        innerValue: input.slice(innerStart, innerEnd),
        quoted,
      });
      continue;
    }

    // 6. Standalone word (combinator or plain text)
    while (i < len && !isWhitespace(input[i]) && input[i] !== '(' && input[i] !== ')') {
      i++;
    }
    const raw = input.slice(tokenStart, i);

    if (raw === 'AND' || raw === 'OR') {
      rawTokens.push({
        type: 'combinator',
        combinator: raw,
        raw,
        start: tokenStart,
        end: i,
      });
    } else {
      const textOp = raw.startsWith('-') && raw.length > 1 ? '-' : null;
      rawTokens.push({
        type: 'text',
        raw,
        operator: textOp,
        innerValue: textOp ? raw.slice(1) : raw,
        quoted: false,
        start: tokenStart,
        end: i,
      });
    }
  }

  // Merge adjacent control enhancement patterns like `AC-2` + `(` + `1` + `)` -> `AC-2(1)`
  const merged: RichSearchToken[] = [];
  for (let idx = 0; idx < rawTokens.length; idx++) {
    const cur = rawTokens[idx];
    const next1 = rawTokens[idx + 1];
    const next2 = rawTokens[idx + 2];
    const next3 = rawTokens[idx + 3];

    if (
      cur.type === 'text' &&
      !cur.quoted &&
      cur.raw !== '-' &&
      next1?.type === 'delimiter' &&
      next1.role === 'open' &&
      next1.start === cur.end &&
      next2?.type === 'text' &&
      !next2.quoted &&
      /^[a-zA-Z0-9._-]+$/.test(next2.raw) &&
      next2.start === next1.end &&
      next3?.type === 'delimiter' &&
      next3.role === 'close' &&
      next3.start === next2.end
    ) {
      const combinedRaw = input.slice(cur.start, next3.end);
      merged.push({
        type: 'text',
        raw: combinedRaw,
        operator: cur.operator ?? null,
        innerValue: cur.operator ? combinedRaw.slice(cur.operator.length) : combinedRaw,
        quoted: false,
        start: cur.start,
        end: next3.end,
      });
      idx += 3;
      continue;
    }

    merged.push(cur);
  }

  return merged;
}

/**
 * Resolve a user-supplied framework value (ID, short prefix, or display label)
 * into a canonical framework ID when recognized, or lowercase string otherwise.
 */
export function resolveFrameworkValue(
  rawValue: string,
  frameworkOptions?: readonly FrameworkOption[],
): string {
  const trimmed = rawValue.trim();
  if (!trimmed) return '';
  const lower = trimmed.toLowerCase();

  if (PREFIX_MAP[lower]) {
    return PREFIX_MAP[lower];
  }

  // Check exact frameworkId match in FRAMEWORK_LABELS keys
  for (const id of Object.keys(FRAMEWORK_LABELS)) {
    if (id.toLowerCase() === lower) return id;
  }

  // Check display label match in FRAMEWORK_LABELS
  for (const [id, label] of Object.entries(FRAMEWORK_LABELS)) {
    if (label.toLowerCase() === lower) return id;
  }

  // Check dynamic frameworkOptions (id or label)
  if (frameworkOptions) {
    for (const opt of frameworkOptions) {
      if (opt.id.toLowerCase() === lower || opt.label.toLowerCase() === lower) {
        return opt.id;
      }
    }
  }

  return lower;
}

/**
 * Resolve a category keyword value (e.g., `federal`, `fed`, `privacy`, `priv`)
 * to a canonical key in `CATEGORY_PREFIX_MAP` and its display label.
 */
export function resolveCategoryValue(rawValue: string): {
  key: string;
  label: string;
  frameworkIds: string[];
} | null {
  const lower = rawValue.trim().toLowerCase();
  if (!lower) return null;

  const frameworkIds = CATEGORY_PREFIX_MAP[lower];
  if (frameworkIds) {
    return {
      key: lower,
      label: CATEGORY_LABELS[lower] || rawValue.trim(),
      frameworkIds,
    };
  }

  // Match against display label (e.g. "Federal" -> "fed")
  for (const [k, label] of Object.entries(CATEGORY_LABELS)) {
    if (label.toLowerCase() === lower && CATEGORY_PREFIX_MAP[k]) {
      return {
        key: k,
        label,
        frameworkIds: CATEGORY_PREFIX_MAP[k],
      };
    }
  }

  return null;
}

export function resolveTypeValue(rawValue: string): SearchEntryType | null {
  const lower = rawValue.trim().toLowerCase();
  return TYPE_ALIASES[lower] ?? null;
}

function buildKeywordNode(token: RichSearchToken): QueryNode | null {
  const kwLower = token.keywordLower ?? '';
  const value = (token.innerValue ?? '').trim();
  const negated = token.operator === '-';

  const canonical = KEYWORD_ALIASES[kwLower];
  if (canonical) {
    // Ignore incomplete `keyword:` while the user is picking a value
    if (!value) return null;
    const node: QueryNode = {
      type: 'keyword',
      keyword: canonical,
      value,
      rawKeyword: token.keyword ?? kwLower,
    };
    return negated ? { type: 'not', child: node } : node;
  }

  // Backwards-compatible shorthand category prefix (e.g. `fed:ac-2`, `owasp:injection`, `ai:`)
  if (CATEGORY_PREFIX_MAP[kwLower]) {
    const catNode: QueryNode = {
      type: 'keyword',
      keyword: 'category',
      value: kwLower,
      rawKeyword: token.keyword ?? kwLower,
    };
    const scopedCat: QueryNode = negated ? { type: 'not', child: catNode } : catNode;
    if (!value) return scopedCat;
    return {
      type: 'and',
      children: [scopedCat, { type: 'text', value, quoted: Boolean(token.quoted) }],
    };
  }

  // Backwards-compatible shorthand framework prefix (e.g. `nist:ac-2`, `cmmc:3.1`)
  if (PREFIX_MAP[kwLower]) {
    const fwNode: QueryNode = {
      type: 'keyword',
      keyword: 'framework',
      value: PREFIX_MAP[kwLower],
      rawKeyword: token.keyword ?? kwLower,
    };
    const scopedFw: QueryNode = negated ? { type: 'not', child: fwNode } : fwNode;
    if (!value) return scopedFw;
    return {
      type: 'and',
      children: [scopedFw, { type: 'text', value, quoted: Boolean(token.quoted) }],
    };
  }

  // Unknown `foo:bar` -> fall back to plain text search
  const fallbackRaw = negated ? token.raw.slice(1) : token.raw;
  if (!fallbackRaw) return null;
  const textNode: QueryNode = { type: 'text', value: fallbackRaw, quoted: false };
  return negated ? { type: 'not', child: textNode } : textNode;
}

function parseTokensToAst(tokens: RichSearchToken[]): QueryNode | null {
  const significant = tokens.filter((t) => t.type !== 'whitespace');
  if (significant.length === 0) return null;

  let pos = 0;

  function peek(): RichSearchToken | undefined {
    return significant[pos];
  }

  function consume(): RichSearchToken {
    return significant[pos++];
  }

  function parseOr(): QueryNode | null {
    const branches: QueryNode[] = [];
    const first = parseAnd();
    if (first) branches.push(first);

    while (peek()?.type === 'combinator' && peek()?.combinator === 'OR') {
      consume(); // consume OR
      const right = parseAnd();
      if (right) branches.push(right);
    }

    if (branches.length === 0) return null;
    if (branches.length === 1) return branches[0];
    return { type: 'or', children: branches };
  }

  function parseAnd(): QueryNode | null {
    const parts: QueryNode[] = [];

    while (pos < significant.length) {
      const tok = peek();
      if (!tok) break;
      if (tok.type === 'delimiter' && tok.role === 'close') break;
      if (tok.type === 'combinator' && tok.combinator === 'OR') break;
      if (tok.type === 'combinator' && tok.combinator === 'AND') {
        consume();
        continue;
      }

      const item = parseUnary();
      if (item) {
        parts.push(item);
      }
    }

    if (parts.length === 0) return null;
    if (parts.length === 1) return parts[0];
    return { type: 'and', children: parts };
  }

  function parseUnary(): QueryNode | null {
    const tok = peek();
    if (!tok) return null;

    // Handle `-(...)`
    if (
      tok.type === 'text' &&
      tok.raw === '-' &&
      significant[pos + 1]?.type === 'delimiter' &&
      significant[pos + 1]?.role === 'open'
    ) {
      consume(); // consume '-'
      const group = parsePrimary();
      return group ? { type: 'not', child: group } : null;
    }

    return parsePrimary();
  }

  function parsePrimary(): QueryNode | null {
    const tok = peek();
    if (!tok) return null;

    if (tok.type === 'delimiter' && tok.role === 'open') {
      consume(); // consume '('
      const inner = parseOr();
      if (peek()?.type === 'delimiter' && peek()?.role === 'close') {
        consume(); // consume ')'
      }
      return inner;
    }

    if (tok.type === 'delimiter' && tok.role === 'close') {
      // Stray closing paren — skip gracefully
      consume();
      return null;
    }

    consume();

    if (tok.type === 'keyword') {
      return buildKeywordNode(tok);
    }

    if (tok.type === 'text') {
      const val = (tok.innerValue ?? tok.raw).trim();
      if (!val || tok.raw === '-') return null;
      const textNode: QueryNode = {
        type: 'text',
        value: val,
        quoted: Boolean(tok.quoted),
      };
      return tok.operator === '-' ? { type: 'not', child: textNode } : textNode;
    }

    return null;
  }

  const rootParts: QueryNode[] = [];
  while (pos < significant.length) {
    const node = parseOr();
    if (node) {
      rootParts.push(node);
    } else if (pos < significant.length) {
      // Advance past any stray closing paren or empty combinator
      pos++;
    }
  }

  if (rootParts.length === 0) return null;
  if (rootParts.length === 1) return rootParts[0];
  return { type: 'and', children: rootParts };
}

function inspectAst(ast: QueryNode | null): {
  hasStructuredFilters: boolean;
  hasNegation: boolean;
  hasBooleanLogic: boolean;
  hasOrText: boolean;
  positiveTextTerms: string[];
  activeFrameworks: string[];
  activeCategories: string[];
  activeTypes: SearchEntryType[];
} {
  let hasStructuredFilters = false;
  let hasNegation = false;
  let hasBooleanLogic = false;
  let hasOrText = false;
  const positiveTextTerms: string[] = [];
  const activeFrameworks: string[] = [];
  const activeCategories: string[] = [];
  const activeTypes: SearchEntryType[] = [];

  function containsText(node: QueryNode): boolean {
    switch (node.type) {
      case 'text':
        return true;
      case 'keyword':
        return false;
      case 'not':
        return containsText(node.child);
      case 'and':
      case 'or':
        return node.children.some(containsText);
    }
  }

  function walk(node: QueryNode, negated: boolean, underOr: boolean) {
    switch (node.type) {
      case 'keyword':
        hasStructuredFilters = true;
        if (!negated) {
          if (node.keyword === 'framework') {
            const resolved = resolveFrameworkValue(node.value);
            if (resolved && !activeFrameworks.includes(resolved)) {
              activeFrameworks.push(resolved);
            }
          } else if (node.keyword === 'category') {
            const cat = resolveCategoryValue(node.value);
            if (cat && !activeCategories.includes(cat.key)) {
              activeCategories.push(cat.key);
            }
          } else if (node.keyword === 'type') {
            const t = resolveTypeValue(node.value);
            if (t && !activeTypes.includes(t)) {
              activeTypes.push(t);
            }
          }
        }
        break;
      case 'text':
        if (!negated) {
          if (underOr) {
            hasOrText = true;
          }
          positiveTextTerms.push(node.value);
        } else {
          hasStructuredFilters = true;
        }
        break;
      case 'not':
        hasNegation = true;
        hasStructuredFilters = true;
        walk(node.child, !negated, underOr);
        break;
      case 'and':
        for (const child of node.children) {
          walk(child, negated, underOr);
        }
        break;
      case 'or':
        hasBooleanLogic = true;
        hasStructuredFilters = true;
        if (node.children.some(containsText)) {
          hasOrText = true;
        }
        for (const child of node.children) {
          walk(child, negated, true);
        }
        break;
    }
  }

  if (ast) {
    walk(ast, false, false);
  }

  return {
    hasStructuredFilters,
    hasNegation,
    hasBooleanLogic,
    hasOrText,
    positiveTextTerms,
    activeFrameworks,
    activeCategories,
    activeTypes,
  };
}

/**
 * Parse a `<rich-input>` search string into tokens, a boolean AST, and metadata
 * used by both FullPageSearch and CommandSearch.
 */
export function parseRichSearchQuery(raw: string): ParsedRichQuery {
  const tokens = tokenizeRichQuery(raw);
  const ast = parseTokensToAst(tokens);
  const info = inspectAst(ast);

  const singleFrameworkId =
    !info.hasBooleanLogic &&
    !info.hasNegation &&
    info.activeFrameworks.length === 1 &&
    info.activeCategories.length === 0
      ? info.activeFrameworks[0]
      : null;

  let singleCategoryLabel: string | null = null;
  let singleCategoryFrameworks: string[] | null = null;
  if (
    !info.hasBooleanLogic &&
    !info.hasNegation &&
    info.activeCategories.length === 1 &&
    info.activeFrameworks.length === 0
  ) {
    const resolved = resolveCategoryValue(info.activeCategories[0]);
    if (resolved) {
      singleCategoryLabel = resolved.label;
      singleCategoryFrameworks = resolved.frameworkIds;
    }
  }

  return {
    raw,
    tokens,
    ast,
    hasStructuredFilters: info.hasStructuredFilters,
    hasNegation: info.hasNegation,
    hasBooleanLogic: info.hasBooleanLogic,
    hasOrText: info.hasOrText,
    fuseQuery: info.hasOrText ? '' : info.positiveTextTerms.join(' ').trim(),
    textTerms: info.positiveTextTerms,
    activeFrameworks: info.activeFrameworks,
    activeCategories: info.activeCategories,
    activeTypes: info.activeTypes,
    singleFrameworkId,
    singleCategoryLabel,
    singleCategoryFrameworks,
  };
}

function matchesBaseline(baselines: readonly string[], queryValue: string): boolean {
  const target = queryValue.trim().toLowerCase();
  if (!target || baselines.length === 0) return false;
  return baselines.some((b) => {
    const lower = b.toLowerCase();
    return lower === target || lower.includes(target);
  });
}

function matchesFamily(family: string, controlId: string | undefined, queryValue: string): boolean {
  const target = queryValue.trim().toLowerCase();
  if (!target) return false;
  const famLower = (family || '').toLowerCase();
  if (famLower === target || famLower.includes(target)) return true;
  if (controlId) {
    const idLower = controlId.toLowerCase();
    if (idLower.startsWith(`${target}-`) || idLower.startsWith(`${target}.`)) {
      return true;
    }
  }
  return false;
}

function matchesFrameworkId(
  entryFrameworkIds: readonly string[],
  rawValue: string,
  frameworkOptions?: readonly FrameworkOption[],
  entryTitle?: string,
): boolean {
  const targetId = resolveFrameworkValue(rawValue, frameworkOptions);
  const rawLower = rawValue.trim().toLowerCase();
  if (!targetId && !rawLower) return false;

  for (const fwId of entryFrameworkIds) {
    const fwLower = fwId.toLowerCase();
    if (fwLower === targetId || fwLower === rawLower) return true;
    const label = FRAMEWORK_LABELS[fwId]?.toLowerCase();
    if (label && (label === rawLower || label === targetId)) return true;
    if (frameworkOptions) {
      const opt = frameworkOptions.find((o) => o.id === fwId);
      if (opt && opt.label.toLowerCase() === rawLower) return true;
    }
  }

  if (entryTitle && entryTitle.toLowerCase() === rawLower) {
    return true;
  }

  return false;
}

function matchesCategoryUnified(entry: UnifiedSearchEntry, rawValue: string): boolean {
  const resolved = resolveCategoryValue(rawValue);
  if (!resolved) {
    const lower = rawValue.trim().toLowerCase();
    return entry.tags.some((t) => t.toLowerCase() === lower || t.toLowerCase().includes(lower));
  }

  if (entry.type === 'control') {
    return resolved.frameworkIds.includes(entry.frameworkId);
  }
  if (entry.type === 'framework') {
    if (resolved.frameworkIds.includes(entry.frameworkId)) return true;
  }
  if (entry.type === 'crosswalk') {
    if (
      resolved.frameworkIds.includes(entry.fromFramework) ||
      resolved.frameworkIds.includes(entry.toFramework)
    ) {
      return true;
    }
  }

  return entry.tags.some((tag) => tag.toLowerCase() === resolved.label.toLowerCase());
}

function unifiedEntryTextHaystack(entry: UnifiedSearchEntry): string {
  switch (entry.type) {
    case 'control':
      return `${entry.id} ${entry.title} ${entry.description} ${entry.family} ${entry.frameworkId} ${entry.baselines.join(' ')}`.toLowerCase();
    case 'framework':
      return `${entry.frameworkId} ${entry.title} ${entry.description} ${entry.version} ${entry.tags.join(' ')}`.toLowerCase();
    case 'guide':
      return `${entry.title} ${entry.description} ${entry.category} ${entry.vendor ?? ''} ${entry.tags.join(' ')}`.toLowerCase();
    case 'crosswalk':
      return `${entry.title} ${entry.description} ${entry.fromFramework} ${entry.toFramework} ${entry.tags.join(' ')}`.toLowerCase();
    case 'page':
      return `${entry.title} ${entry.description} ${entry.tags.join(' ')}`.toLowerCase();
  }
}

function controlEntryTextHaystack(entry: SearchEntry): string {
  return `${entry.id} ${entry.title} ${entry.description} ${entry.family} ${entry.frameworkId} ${entry.baselines.join(' ')}`.toLowerCase();
}

function frameworkEntryTextHaystack(entry: FrameworkSearchEntry): string {
  return `${entry.frameworkId} ${entry.title} ${entry.description} ${entry.version} ${entry.tags.join(' ')}`.toLowerCase();
}

function normalizeCompact(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function matchesTextTerm(haystack: string, id: string | undefined, value: string): boolean {
  const lower = value.trim().toLowerCase();
  if (!lower) return true;
  if (haystack.includes(lower)) return true;
  if (id) {
    const compactId = normalizeCompact(id);
    const compactQuery = normalizeCompact(lower);
    if (compactQuery.length >= 2 && compactId.includes(compactQuery)) {
      return true;
    }
  }
  return false;
}

/**
 * Evaluate a parsed query AST against a UnifiedSearchEntry (used by FullPageSearch & worker).
 */
export function matchesUnifiedEntry(
  ast: QueryNode,
  entry: UnifiedSearchEntry,
  options: RichMatchOptions = {},
): boolean {
  let cachedHaystack: string | null = null;
  const getHaystack = () => {
    if (cachedHaystack === null) cachedHaystack = unifiedEntryTextHaystack(entry);
    return cachedHaystack;
  };

  function evalNode(node: QueryNode, negatedContext: boolean, underOr: boolean): boolean {
    switch (node.type) {
      case 'and':
        return node.children.every((child) => evalNode(child, negatedContext, underOr));
      case 'or':
        return node.children.some((child) => evalNode(child, negatedContext, true));
      case 'not':
        return !evalNode(node.child, !negatedContext, underOr);
      case 'text':
        if (options.skipPositiveTextMatch && !negatedContext && !underOr && !node.quoted) {
          return true;
        }
        if (
          !negatedContext &&
          !node.quoted &&
          options.fuzzyTermMatches?.get(node.value.toLowerCase())?.has(entry)
        ) {
          return true;
        }
        return matchesTextTerm(
          getHaystack(),
          entry.type === 'control' ? entry.id : undefined,
          node.value,
        );
      case 'keyword': {
        switch (node.keyword) {
          case 'type': {
            const target = resolveTypeValue(node.value);
            return target !== null ? entry.type === target : false;
          }
          case 'framework': {
            if (entry.type === 'control') {
              return matchesFrameworkId([entry.frameworkId], node.value, options.frameworkOptions);
            }
            if (entry.type === 'framework') {
              return matchesFrameworkId(
                [entry.frameworkId],
                node.value,
                options.frameworkOptions,
                entry.title,
              );
            }
            if (entry.type === 'crosswalk') {
              return matchesFrameworkId(
                [entry.fromFramework, entry.toFramework],
                node.value,
                options.frameworkOptions,
              );
            }
            return false;
          }
          case 'category':
            return matchesCategoryUnified(entry, node.value);
          case 'baseline':
            return entry.type === 'control'
              ? matchesBaseline(entry.baselines, node.value)
              : false;
          case 'family':
            return entry.type === 'control'
              ? matchesFamily(entry.family, entry.id, node.value)
              : false;
          case 'tag': {
            const target = node.value.trim().toLowerCase();
            if (!target) return false;
            return entry.tags.some(
              (t) => t.toLowerCase() === target || t.toLowerCase().includes(target),
            );
          }
        }
      }
    }
  }

  return evalNode(ast, false, false);
}

/**
 * Evaluate a parsed query AST against a Control SearchEntry (used by CommandSearch).
 */
export function matchesControlEntry(
  ast: QueryNode,
  entry: SearchEntry,
  options: RichMatchOptions = {},
): boolean {
  let cachedHaystack: string | null = null;
  const getHaystack = () => {
    if (cachedHaystack === null) cachedHaystack = controlEntryTextHaystack(entry);
    return cachedHaystack;
  };

  function evalNode(node: QueryNode, negatedContext: boolean, underOr: boolean): boolean {
    switch (node.type) {
      case 'and':
        return node.children.every((child) => evalNode(child, negatedContext, underOr));
      case 'or':
        return node.children.some((child) => evalNode(child, negatedContext, true));
      case 'not':
        return !evalNode(node.child, !negatedContext, underOr);
      case 'text':
        if (options.skipPositiveTextMatch && !negatedContext && !underOr && !node.quoted) {
          return true;
        }
        if (
          !negatedContext &&
          !node.quoted &&
          options.fuzzyTermMatches?.get(node.value.toLowerCase())?.has(entry)
        ) {
          return true;
        }
        return matchesTextTerm(getHaystack(), entry.id, node.value);
      case 'keyword': {
        switch (node.keyword) {
          case 'type': {
            const target = resolveTypeValue(node.value);
            return target === 'control';
          }
          case 'framework':
            return matchesFrameworkId([entry.frameworkId], node.value, options.frameworkOptions);
          case 'category': {
            const resolved = resolveCategoryValue(node.value);
            return resolved ? resolved.frameworkIds.includes(entry.frameworkId) : false;
          }
          case 'baseline':
            return matchesBaseline(entry.baselines, node.value);
          case 'family':
            return matchesFamily(entry.family, entry.id, node.value);
          case 'tag':
            return false;
        }
      }
    }
  }

  return evalNode(ast, false, false);
}

/**
 * Evaluate a parsed query AST against a FrameworkSearchEntry (used by CommandSearch).
 */
export function matchesFrameworkEntry(
  ast: QueryNode,
  entry: FrameworkSearchEntry,
  options: RichMatchOptions = {},
): boolean {
  let cachedHaystack: string | null = null;
  const getHaystack = () => {
    if (cachedHaystack === null) cachedHaystack = frameworkEntryTextHaystack(entry);
    return cachedHaystack;
  };

  function evalNode(node: QueryNode, negatedContext: boolean, underOr: boolean): boolean {
    switch (node.type) {
      case 'and':
        return node.children.every((child) => evalNode(child, negatedContext, underOr));
      case 'or':
        return node.children.some((child) => evalNode(child, negatedContext, true));
      case 'not':
        return !evalNode(node.child, !negatedContext, underOr);
      case 'text':
        if (options.skipPositiveTextMatch && !negatedContext && !underOr && !node.quoted) {
          return true;
        }
        return matchesTextTerm(getHaystack(), entry.frameworkId, node.value);
      case 'keyword': {
        switch (node.keyword) {
          case 'type': {
            const target = resolveTypeValue(node.value);
            return target === 'framework';
          }
          case 'framework':
            return matchesFrameworkId(
              [entry.frameworkId],
              node.value,
              options.frameworkOptions,
              entry.title,
            );
          case 'category': {
            const resolved = resolveCategoryValue(node.value);
            if (!resolved) return false;
            return (
              resolved.frameworkIds.includes(entry.frameworkId) ||
              entry.tags.some((t) => t.toLowerCase() === resolved.label.toLowerCase())
            );
          }
          case 'baseline':
          case 'family':
            return false;
          case 'tag': {
            const target = node.value.trim().toLowerCase();
            return entry.tags.some(
              (t) => t.toLowerCase() === target || t.toLowerCase().includes(target),
            );
          }
        }
      }
    }
  }

  return evalNode(ast, false, false);
}

function now(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/**
 * Run a rich structured search over UnifiedSearchEntry items using Fuse.js for
 * fuzzy ranking and the parsed AST for structured / boolean / negation filtering.
 */
export function runUnifiedRichSearch(
  entries: UnifiedSearchEntry[],
  getFuse: () => Fuse<UnifiedSearchEntry>,
  rawQuery: string,
  frameworkOptions?: readonly FrameworkOption[],
): {
  candidates: UnifiedSearchEntry[];
  searchTimeMs: number | null;
  parsed: ParsedRichQuery;
} {
  const parsed = parseRichSearchQuery(rawQuery);
  const trimmed = rawQuery.trim();

  if (!trimmed || !parsed.ast) {
    return { candidates: entries, searchTimeMs: null, parsed };
  }

  const start = now();
  let pool: UnifiedSearchEntry[];
  let skipPositiveTextMatch = false;
  let fuzzyTermMatches: Map<string, Set<unknown>> | undefined;

  if (!parsed.hasOrText && parsed.fuseQuery) {
    pool = getFuse().search(parsed.fuseQuery).map((m) => m.item);
    skipPositiveTextMatch = true;
  } else if (parsed.hasOrText && parsed.textTerms.length > 0) {
    const scored = new Map<UnifiedSearchEntry, number>();
    fuzzyTermMatches = new Map();
    const fuse = getFuse();
    for (const term of parsed.textTerms) {
      const key = term.toLowerCase();
      if (fuzzyTermMatches.has(key)) continue;
      const hitSet = new Set<unknown>();
      fuzzyTermMatches.set(key, hitSet);
      for (const hit of fuse.search(term)) {
        hitSet.add(hit.item);
        const score = hit.score ?? 1;
        const prev = scored.get(hit.item);
        if (prev === undefined || score < prev) {
          scored.set(hit.item, score);
        }
      }
    }
    const rankedHits = Array.from(scored.entries())
      .sort((a, b) => a[1] - b[1])
      .map(([item]) => item);
    const hitSet = new Set(rankedHits);
    const rest = entries.filter((e) => !hitSet.has(e));
    pool = [...rankedHits, ...rest];
  } else {
    pool = entries;
  }

  const candidates = parsed.hasStructuredFilters || parsed.hasOrText
    ? pool.filter((entry) =>
        matchesUnifiedEntry(parsed.ast!, entry, {
          frameworkOptions,
          skipPositiveTextMatch,
          fuzzyTermMatches,
        }),
      )
    : pool;

  const searchTimeMs = now() - start;
  return { candidates, searchTimeMs, parsed };
}

/**
 * Run a rich structured search over Control SearchEntry items for CommandSearch.
 */
export function runControlRichSearch(
  entries: SearchEntry[],
  fuse: Fuse<SearchEntry>,
  rawQuery: string,
  frameworkOptions?: readonly FrameworkOption[],
): {
  candidates: SearchEntry[];
  searchTimeMs: number | null;
  parsed: ParsedRichQuery;
} {
  const parsed = parseRichSearchQuery(rawQuery);
  const trimmed = rawQuery.trim();

  if (!trimmed || !parsed.ast) {
    return { candidates: entries, searchTimeMs: null, parsed };
  }

  const start = now();
  let pool: SearchEntry[];
  let skipPositiveTextMatch = false;
  let fuzzyTermMatches: Map<string, Set<unknown>> | undefined;

  if (!parsed.hasOrText && parsed.fuseQuery) {
    pool = fuse.search(parsed.fuseQuery).map((m) => m.item);
    skipPositiveTextMatch = true;
  } else if (parsed.hasOrText && parsed.textTerms.length > 0) {
    const scored = new Map<SearchEntry, number>();
    fuzzyTermMatches = new Map();
    for (const term of parsed.textTerms) {
      const key = term.toLowerCase();
      if (fuzzyTermMatches.has(key)) continue;
      const hitSet = new Set<unknown>();
      fuzzyTermMatches.set(key, hitSet);
      for (const hit of fuse.search(term)) {
        hitSet.add(hit.item);
        const score = hit.score ?? 1;
        const prev = scored.get(hit.item);
        if (prev === undefined || score < prev) {
          scored.set(hit.item, score);
        }
      }
    }
    const rankedHits = Array.from(scored.entries())
      .sort((a, b) => a[1] - b[1])
      .map(([item]) => item);
    const hitSet = new Set(rankedHits);
    const rest = entries.filter((e) => !hitSet.has(e));
    pool = [...rankedHits, ...rest];
  } else {
    pool = entries;
  }

  const candidates = parsed.hasStructuredFilters || parsed.hasOrText
    ? pool.filter((entry) =>
        matchesControlEntry(parsed.ast!, entry, {
          frameworkOptions,
          skipPositiveTextMatch,
          fuzzyTermMatches,
        }),
      )
    : pool;

  const searchTimeMs = now() - start;
  return { candidates, searchTimeMs, parsed };
}
