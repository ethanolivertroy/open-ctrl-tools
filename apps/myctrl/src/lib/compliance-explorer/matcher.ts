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
    hint: 'Compare KSIs or FRMR processes side by side',
    description: 'Compare overlapping 800-53 controls, glossary terms, and validation tooling',
  },
  {
    id: 'requirements',
    label: 'requirements',
    hint: 'Filter MUST / SHOULD / MAY FRMR clauses',
    description: 'Inspect RFC 2119 requirement statements linked to the selected entities',
  },
  {
    id: 'evidence',
    label: 'evidence',
    hint: 'Show CLI validation queries & Trust Center artifacts',
    description: 'Focus programmatic verification commands and Trust Center evidence cards',
  },
  {
    id: 'crosswalk',
    label: 'crosswalk',
    hint: 'Map to NIST SP 800-53 Rev 5 controls',
    description: 'Highlight related NIST 800-53 Rev 5 controls and cross-framework coverage',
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
