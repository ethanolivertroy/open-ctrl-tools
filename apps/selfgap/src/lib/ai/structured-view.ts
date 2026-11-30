import { ViewSchema, type View } from '@/lib/json-render/catalog';
import { parseStreamedResponse } from './parse-stream';

export interface StructuredViewParseResult {
  view: View | null;
  error: string | null;
}

function formatValidationError(error: ReturnType<typeof ViewSchema.safeParse> extends { success: false; error: infer T } ? T : never): string {
  const firstIssue = error.issues[0];
  if (!firstIssue) {
    return 'Generated view has invalid structure';
  }

  const path = firstIssue.path.length > 0 ? firstIssue.path.join('.') : 'view';
  return `Generated view has invalid structure at ${path}: ${firstIssue.message}`;
}

export function validateStructuredView(candidate: unknown): StructuredViewParseResult {
  const validated = ViewSchema.safeParse(candidate);
  if (validated.success) {
    return {
      view: validated.data,
      error: null,
    };
  }

  return {
    view: null,
    error: formatValidationError(validated.error),
  };
}

export function parseStructuredViewResponse(content: string): StructuredViewParseResult {
  const parsed = parseStreamedResponse(content);
  if (!parsed) {
    return {
      view: null,
      error: 'Failed to parse AI response',
    };
  }

  return validateStructuredView(parsed);
}
