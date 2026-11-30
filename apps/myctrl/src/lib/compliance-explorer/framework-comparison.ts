import type { ParsedComposerState } from './types';

export const MAX_COMPARISON_FRAMEWORKS = 3;

export function frameworkComparisonHash(ids: string[]): string {
  return ['#compare', ...ids.map(encodeURIComponent)].join('/');
}

export function frameworkComparisonUrl(ids: string[]): string {
  return `/explore/${frameworkComparisonHash(ids)}`;
}

export const FRAMEWORK_COMPARISON_URL = frameworkComparisonUrl([]);

export function comparisonIdsFromHash(hash: string): string[] | null {
  const [view, ...ids] = hash.split('/');
  return view === '#compare' ? [...new Set(ids.filter(Boolean))] : null;
}

export function isComparisonQuestion(text: string): boolean {
  return /\b(?:compar(?:e|ing|ison)|versus|vs\.?|differences?|differ(?:s)?|side[ -]by[ -]side)\b/i.test(text);
}

// A mixed or control-only comparison belongs to the existing entity explorer.
export function frameworkComparisonIds(parsed: ParsedComposerState): string[] | null {
  if (parsed.command ? parsed.command !== 'compare' : !isComparisonQuestion(parsed.plainText)) return null;
  if (!parsed.entities.length) {
    return /^\/?compare(?:\s+frameworks)?[?!.]?$/i.test(parsed.plainText) ? [] : null;
  }
  const ids: string[] = [];
  for (const entity of parsed.entities) {
    if (entity.kind !== 'framework') return null;
    ids.push(entity.frameworkId);
  }
  return ids;
}

export const VOICE_FRAMEWORK_COMPARISON_EVENT = 'myctrl:voice-framework-comparison';

export interface SpokenFrameworkComparison {
  question: string;
  respond: (summary: string) => void;
}

export function askExplorerToCompare(question: string): string | undefined {
  let answer: string | undefined;
  document.dispatchEvent(new CustomEvent<SpokenFrameworkComparison>(VOICE_FRAMEWORK_COMPARISON_EVENT, {
    detail: { question, respond: (summary) => { answer = summary; } },
  }));
  return answer;
}
