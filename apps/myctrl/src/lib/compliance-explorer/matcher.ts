import type { Token, TokenInputValue } from '@ui-sdk/core/token-input';
import type { GlossaryTerm } from '@/data/fedramp-20x-glossary';
import type {
  AutoTokenMatch,
  ExplorerCommandDef,
  ExplorerCommandId,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
  HighlightSection,
  ParsedComposerState,
  TopicMatch,
} from './types';

export const SLASH_COMMANDS: ExplorerCommandDef[] = [
  {
    id: 'compare',
    label: 'compare',
    hint: 'Compare frameworks, controls, or KSIs side by side',
    description: 'Compare overlapping controls, families, and verification tooling',
  },
  {
    id: 'requirements',
    label: 'requirements',
    hint: 'Filter controls, clauses, or MUST / SHOULD / MAY rules',
    description: 'Inspect requirement statements and control descriptions for selected items',
  },
  {
    id: 'evidence',
    label: 'evidence',
    hint: 'Show CLI validation queries & hardening checks',
    description: 'Focus programmatic verification commands and evidence panels',
  },
  {
    id: 'crosswalk',
    label: 'crosswalk',
    hint: 'Map related controls & framework crosswalks',
    description: 'Highlight cross-framework control mappings and shared coverage',
  },
  {
    id: 'glossary',
    label: 'glossary',
    hint: 'Expand official FRD 20x defined terms',
    description: 'Surface exact FedRAMP FRD definitions referenced in your prompt or entities',
  },
];

const COMMAND_IDS = new Set<string>(SLASH_COMMANDS.map((cmd) => cmd.id));

const IDENTIFIER_CHAR_RE = /[A-Za-z0-9_-]/;
const DELIMITER_AFTER_RE = /[\s.,;:?!)\]"'/]/;

function isWordBoundaryBefore(text: string, index: number): boolean {
  if (index <= 0) return true;
  return !IDENTIFIER_CHAR_RE.test(text[index - 1] || '');
}

function isDelimiterAfter(
  text: string,
  endIndex: number,
  includeTrailingEnd: boolean,
): boolean {
  if (endIndex >= text.length) {
    return includeTrailingEnd;
  }
  const nextChar = text[endIndex] || '';
  if (IDENTIFIER_CHAR_RE.test(nextChar)) return false;
  return DELIMITER_AFTER_RE.test(nextChar) || /\s/.test(nextChar);
}

function isTopicBoundaryAfter(text: string, endIndex: number): boolean {
  if (endIndex >= text.length) return true;
  return !IDENTIFIER_CHAR_RE.test(text[endIndex] || '');
}

function overlapsExisting(
  occupied: Array<{ start: number; end: number }>,
  start: number,
  end: number,
): boolean {
  for (const span of occupied) {
    if (start < span.end && end > span.start) {
      return true;
    }
  }
  return false;
}

export interface FindAutoTokenOptions {
  suppressed?: ReadonlySet<string>;
  includeTrailingEnd?: boolean;
}

/**
 * Find non-overlapping FedRAMP 20x entity matches inside a plain-text segment.
 * During live typing (`includeTrailingEnd: false`), a trailing delimiter (space
 * or punctuation) is required so partially typed IDs like `KSI-IAM` are never
 * converted mid-word.
 */
export function findAutoTokenMatches(
  text: string,
  index: FedRamp20xExplorerIndex,
  options: FindAutoTokenOptions = {},
): AutoTokenMatch[] {
  if (!text) return [];

  const suppressed = options.suppressed;
  const includeTrailingEnd = options.includeTrailingEnd ?? false;
  const lowerText = text.toLowerCase();
  const matches: AutoTokenMatch[] = [];

  for (const rule of index.autoTokenRules) {
    const needle = rule.caseSensitive ? rule.phrase : rule.phrase.toLowerCase();
    const haystack = rule.caseSensitive ? text : lowerText;
    let searchFrom = 0;

    while (searchFrom <= haystack.length - needle.length) {
      const foundAt = haystack.indexOf(needle, searchFrom);
      if (foundAt === -1) break;

      const endAt = foundAt + needle.length;
      searchFrom = foundAt + 1;

      if (!isWordBoundaryBefore(text, foundAt)) continue;
      if (!isDelimiterAfter(text, endAt, includeTrailingEnd)) continue;
      if (overlapsExisting(matches, foundAt, endAt)) continue;

      const matchedSlice = text.slice(foundAt, endAt);
      const entity = index.byId.get(rule.entityId);
      if (!entity) continue;

      if (
        suppressed &&
        (suppressed.has(matchedSlice.toLowerCase()) ||
          suppressed.has(entity.code.toLowerCase()) ||
          suppressed.has(entity.id.toLowerCase()))
      ) {
        continue;
      }

      matches.push({
        entityId: rule.entityId,
        phrase: matchedSlice,
        start: foundAt,
        end: endAt,
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

export function createEntityToken(entity: ExplorerEntity): Token {
  return {
    type: 'entity',
    value: entity.id,
    label: entity.code,
    data: {
      kind: entity.kind,
      accent: entity.accent,
      title: entity.title,
    },
  };
}

export function createCommandToken(command: ExplorerCommandId): Token {
  return {
    type: 'command',
    value: command,
    label: command,
  };
}

/**
 * Replace any matching plain-text entity references in a `TokenInputValue` with
 * atomic entity tokens, returning `{ value, changed, insertedTokens }`.
 */
export function autoTokenizeValue(
  value: TokenInputValue,
  index: FedRamp20xExplorerIndex,
  options: FindAutoTokenOptions = {},
): {
  value: TokenInputValue;
  changed: boolean;
  insertedTokens: Token[];
} {
  const next: TokenInputValue = [];
  const insertedTokens: Token[] = [];
  let changed = false;

  for (const segment of value) {
    if (typeof segment !== 'string') {
      next.push(segment);
      continue;
    }

    const matches = findAutoTokenMatches(segment, index, options);
    if (matches.length === 0) {
      next.push(segment);
      continue;
    }

    changed = true;
    let cursor = 0;
    for (const match of matches) {
      if (match.start > cursor) {
        next.push(segment.slice(cursor, match.start));
      }
      const entity = index.byId.get(match.entityId);
      if (entity) {
        const token = createEntityToken(entity);
        next.push(token);
        insertedTokens.push(token);
      } else {
        next.push(segment.slice(match.start, match.end));
      }
      cursor = match.end;
    }
    if (cursor < segment.length) {
      next.push(segment.slice(cursor));
    }
  }

  return {
    value: changed ? next : value,
    changed,
    insertedTokens,
  };
}

/**
 * Find non-overlapping FedRAMP 20x glossary terms and compliance topics in a
 * single plain-text segment.
 */
export function findTopicMatches(
  text: string,
  index: FedRamp20xExplorerIndex,
): TopicMatch[] {
  if (!text.trim()) return [];

  const lowerText = text.toLowerCase();
  const matches: TopicMatch[] = [];

  for (const rule of index.topicRules) {
    const needle = rule.caseSensitive ? rule.phrase : rule.phrase.toLowerCase();
    const haystack = rule.caseSensitive ? text : lowerText;
    let searchFrom = 0;

    while (searchFrom <= haystack.length - needle.length) {
      const foundAt = haystack.indexOf(needle, searchFrom);
      if (foundAt === -1) break;

      const endAt = foundAt + needle.length;
      searchFrom = foundAt + 1;

      if (!isWordBoundaryBefore(text, foundAt)) continue;
      if (!isTopicBoundaryAfter(text, endAt)) continue;
      if (overlapsExisting(matches, foundAt, endAt)) continue;

      matches.push({
        key: rule.key,
        label: rule.label,
        matchedText: text.slice(foundAt, endAt),
        start: foundAt,
        end: endAt,
        category: rule.category,
        highlightSections: rule.highlightSections,
        glossaryTerm: rule.glossaryTerm,
      });
    }
  }

  matches.sort((a, b) => a.start - b.start);
  return matches;
}

export function resolveEntityFromToken(
  token: Token,
  index: FedRamp20xExplorerIndex,
): ExplorerEntity | undefined {
  if (token.type !== 'entity') return undefined;
  return index.byId.get(token.value) || index.byCode.get(token.value.toLowerCase());
}

/**
 * Parse a `TokenInputValue` into active slash command, deduplicated entities,
 * underlined topics, matched glossary terms, and highlighted card sections.
 */
export function parseComposerValue(
  value: TokenInputValue,
  index: FedRamp20xExplorerIndex,
): ParsedComposerState {
  let command: ExplorerCommandId | null = null;
  const entities: ExplorerEntity[] = [];
  const seenEntityIds = new Set<string>();
  const topics: TopicMatch[] = [];
  const highlightedSections = new Set<HighlightSection>();
  const glossaryMap = new Map<string, GlossaryTerm>();
  const plainParts: string[] = [];

  let offsetCursor = 0;

  for (const segment of value) {
    if (typeof segment !== 'string') {
      if (segment.type === 'command' && !command && COMMAND_IDS.has(segment.value)) {
        command = segment.value as ExplorerCommandId;
      } else if (segment.type === 'entity') {
        const entity = resolveEntityFromToken(segment, index);
        if (entity && !seenEntityIds.has(entity.id)) {
          seenEntityIds.add(entity.id);
          entities.push(entity);
        }
      }
      plainParts.push(segment.type === 'command' ? `/${segment.label}` : segment.label);
      offsetCursor += 1;
      continue;
    }

    plainParts.push(segment);
    const segmentTopics = findTopicMatches(segment, index);
    for (const topic of segmentTopics) {
      topics.push({
        ...topic,
        start: topic.start + offsetCursor,
        end: topic.end + offsetCursor,
      });
      for (const section of topic.highlightSections) {
        highlightedSections.add(section);
      }
      if (topic.glossaryTerm) {
        glossaryMap.set(topic.glossaryTerm.id, topic.glossaryTerm);
      }
    }
    offsetCursor += segment.length;
  }

  if (command === 'evidence') highlightedSections.add('evidence');
  if (command === 'crosswalk' || command === 'requirements') highlightedSections.add('metrics');
  if (command === 'glossary') highlightedSections.add('glossary');

  // If `/glossary` is active or a single entity defines FRD terms and no inline term matched yet,
  // include entity glossary terms when `/glossary` is explicitly chosen.
  if (command === 'glossary') {
    for (const entity of entities) {
      for (const term of entity.glossaryTerms) {
        glossaryMap.set(term.id, term);
      }
    }
  }

  const plainText = plainParts.join('').replace(/\s+/g, ' ').trim();
  const hasContent = plainText.length > 0 || entities.length > 0 || command !== null;

  return {
    command,
    entities,
    entityIds: entities.map((e) => e.id),
    topics,
    highlightedSections,
    glossaryTerms: Array.from(glossaryMap.values()),
    plainText,
    hasContent,
  };
}

export interface InlineAutocompleteResult {
  query: string;
  start: number;
  end: number;
  items: ExplorerEntity[];
}

const INLINE_STOP_WORDS = new Set([
  'vs',
  'and',
  'or',
  'in',
  'on',
  'for',
  'to',
  'with',
  'of',
  'the',
  'a',
  'an',
  'what',
  'how',
  'does',
  'do',
  'is',
  'are',
  'compare',
  'check',
  'show',
  'list',
  'between',
  'about',
  'my',
  'our',
  'this',
  'that',
  'these',
  'those',
  'require',
  'requires',
  'from',
  'by',
  'at',
  'into',
  'as',
  'be',
  'can',
  'we',
]);

const ENTITY_KIND_RANK: Record<ExplorerEntity['kind'], number> = {
  framework: 0,
  playbook: 1,
  ksi: 2,
  'frmr-process': 3,
  family: 4,
  control: 5,
};

const aliasCache = new WeakMap<FedRamp20xExplorerIndex, Map<string, string[]>>();

function getEntityAliasMap(index: FedRamp20xExplorerIndex): Map<string, string[]> {
  const cached = aliasCache.get(index);
  if (cached) return cached;

  const map = new Map<string, Set<string>>();
  for (const rule of index.autoTokenRules) {
    const phrase = rule.phrase.trim().toLowerCase();
    if (!phrase) continue;
    let set = map.get(rule.entityId);
    if (!set) {
      set = new Set<string>();
      map.set(rule.entityId, set);
    }
    set.add(phrase);
  }

  const out = new Map<string, string[]>();
  for (const [id, set] of map.entries()) {
    out.set(id, Array.from(set));
  }
  aliasCache.set(index, out);
  return out;
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function scoreEntityForAutocomplete(
  q: string,
  entity: ExplorerEntity,
  aliases: string[],
  allowLowSignal: boolean,
): number {
  const codeLower = entity.code.toLowerCase();
  const titleLower = entity.title.toLowerCase();

  if (codeLower === q) return 120;
  for (const alias of aliases) {
    if (alias === q) return 110;
  }
  if (codeLower.startsWith(q)) return 90;
  for (const alias of aliases) {
    if (alias.startsWith(q)) return 80;
  }
  if (titleLower === q) return 75;
  if (titleLower.startsWith(q)) return 65;

  const extraIds: string[] = [];
  if (entity.kind === 'framework') extraIds.push(entity.frameworkId.toLowerCase());
  else if (entity.kind === 'playbook') {
    extraIds.push(entity.playbookId.toLowerCase());
    if (entity.vendor) extraIds.push(entity.vendor.toLowerCase());
  } else if (entity.kind === 'ksi' && entity.fka) {
    extraIds.push(entity.fka.toLowerCase());
  }

  for (const extra of extraIds) {
    if (extra === q) return 105;
    if (extra.startsWith(q)) return 55;
  }

  if (codeLower.includes(q)) return 50;
  if (q.length >= 2) {
    for (const extra of extraIds) {
      if (extra.includes(q)) return 45;
    }
  }
  if (q.length >= 3) {
    for (const alias of aliases) {
      if (alias.includes(q)) return 42;
    }
  }

  if (titleLower.includes(q)) {
    const wordRe = new RegExp(`(?:^|[^a-z0-9])${escapeRegExp(q)}`);
    if (wordRe.test(titleLower)) return 40;
    if (q.length >= 3) return 30;
  }

  if (allowLowSignal) {
    if (entity.subtitle.toLowerCase().includes(q)) return 15;
    if (entity.kind === 'framework' && entity.tags.some((t) => t.toLowerCase().includes(q))) {
      return 15;
    }
  }

  return 0;
}

/**
 * Search indexed GRC entities with weighted exact/prefix/alias ranking.
 */
export function searchExplorerEntities(
  query: string,
  index: FedRamp20xExplorerIndex,
  options?: {
    limit?: number;
    excludeIds?: ReadonlySet<string>;
    minScore?: number;
  },
): ExplorerEntity[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const limit = options?.limit ?? 8;
  const excludeIds = options?.excludeIds;
  const minScore = options?.minScore ?? 1;
  const allowLowSignal = minScore < 30;
  const aliasMap = getEntityAliasMap(index);

  const scored: Array<{ entity: ExplorerEntity; score: number }> = [];
  for (const entity of index.entities) {
    if (excludeIds?.has(entity.id)) continue;
    const aliases = aliasMap.get(entity.id) ?? [];
    const score = scoreEntityForAutocomplete(q, entity, aliases, allowLowSignal);
    if (score >= minScore) {
      scored.push({ entity, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const kindDiff = ENTITY_KIND_RANK[a.entity.kind] - ENTITY_KIND_RANK[b.entity.kind];
    if (kindDiff !== 0) return kindDiff;
    if (a.entity.code.length !== b.entity.code.length) {
      return a.entity.code.length - b.entity.code.length;
    }
    return a.entity.code.localeCompare(b.entity.code);
  });

  return scored.slice(0, limit).map((item) => item.entity);
}

/**
 * Inspect text before the caret (outside `@` and `/` trigger matches) and
 * return matching inline entity autocomplete suggestions for bare typing.
 */
export function findInlineAutocomplete(
  textBeforeCaret: string,
  baseOffset: number,
  index: FedRamp20xExplorerIndex,
  options?: {
    limit?: number;
    excludeIds?: ReadonlySet<string>;
  },
): InlineAutocompleteResult | null {
  if (!textBeforeCaret || /\s$/.test(textBeforeCaret)) return null;

  const lastBreak = Math.max(
    textBeforeCaret.lastIndexOf('\uFFFC'),
    textBeforeCaret.lastIndexOf('\n'),
  );
  const tailOffset = lastBreak >= 0 ? lastBreak + 1 : 0;
  const tail = textBeforeCaret.slice(tailOffset);
  if (!tail || !tail.trim()) return null;

  const words: Array<{ text: string; start: number; end: number }> = [];
  const wordRe = /\S+/g;
  let match: RegExpExecArray | null;
  while ((match = wordRe.exec(tail)) !== null) {
    words.push({
      text: match[0],
      start: baseOffset + tailOffset + match.index,
      end: baseOffset + tailOffset + match.index + match[0].length,
    });
  }

  if (words.length === 0) return null;
  const lastWord = words[words.length - 1];
  if (lastWord.text.startsWith('/') || lastWord.text.startsWith('@')) {
    return null;
  }
  const lastLower = lastWord.text.toLowerCase();
  if (INLINE_STOP_WORDS.has(lastLower)) {
    return null;
  }

  const maxSpan = Math.min(3, words.length);
  const endPos = lastWord.end;

  for (let count = maxSpan; count >= 1; count--) {
    const startIdx = words.length - count;
    const slice = words.slice(startIdx);
    const firstText = slice[0].text;
    if (firstText.startsWith('/') || firstText.startsWith('@')) {
      continue;
    }
    if (INLINE_STOP_WORDS.has(firstText.toLowerCase())) {
      continue;
    }
    const query = slice.map((w) => w.text).join(' ');
    if (query.length < 2) {
      continue;
    }

    const items = searchExplorerEntities(query, index, {
      limit: options?.limit ?? 8,
      excludeIds: options?.excludeIds,
      minScore: 30,
    });
    if (items.length > 0) {
      return {
        query,
        start: slice[0].start,
        end: endPos,
        items,
      };
    }
  }

  return null;
}
