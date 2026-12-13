/**
 * Why a Mermaid diagram could not be drawn, with the line, column, and a caret
 * under the problem when the position is known. Both the native importer and
 * the Pele engine throw it, so the CLI prints one shape for either.
 */

export type MermaidErrorCode = "syntax" | "semantic" | "limit" | "unsupported-diagram";

export interface MermaidErrorPosition {
  /** 1-based line, or 0 when the problem has no position. */
  line?: number;
  /** 1-based column, or 0 when only the line is known. */
  column?: number;
  /** The source line, used to draw the caret snippet. */
  sourceLine?: string;
}

/** Longest stretch of a source line the snippet shows around the column. */
const SNIPPET_WIDTH = 100;

export class MermaidError extends Error {
  readonly code: MermaidErrorCode;
  readonly line: number;
  readonly column: number;
  /** The source line and a line with a caret under the column. Empty without a position. */
  readonly snippet: string;
  /** The message without the position prefix. */
  readonly detail: string;

  constructor(code: MermaidErrorCode, detail: string, position: MermaidErrorPosition = {}) {
    const line = position.line ?? 0;
    const column = line > 0 ? (position.column ?? 0) : 0;
    super(line > 0 ? `line ${line}${column > 0 ? `, column ${column}` : ""}: ${detail}` : detail);
    this.name = "MermaidError";
    this.code = code;
    this.line = line;
    this.column = column;
    this.detail = detail;
    this.snippet =
      line > 0 && position.sourceLine !== undefined ? caretSnippet(position.sourceLine, column) : "";
  }

  /** The same error with the source line attached, for a throw site that knew only the line. */
  withSource(sourceLine: string, column = this.column): MermaidError {
    return new MermaidError(this.code, this.detail, { line: this.line, column, sourceLine });
  }
}

/**
 * The source line, clipped to a window around the column, and a caret under
 * the column. Tabs in front of the column are kept so the caret lines up.
 */
export function caretSnippet(sourceLine: string, column: number): string {
  const at = Math.max(1, column || sourceLine.length - sourceLine.trimStart().length + 1);
  let start = 0;
  if (sourceLine.length > SNIPPET_WIDTH) start = Math.max(0, Math.min(at - 1 - SNIPPET_WIDTH / 2, sourceLine.length - SNIPPET_WIDTH));
  const head = start > 0 ? "..." : "";
  const end = start + SNIPPET_WIDTH;
  const tail = sourceLine.length > end ? "..." : "";
  const shown = `${head}${sourceLine.slice(start, end)}${tail}`;
  const pad = `${head}${sourceLine.slice(start, at - 1)}`.replace(/[^\t]/g, " ");
  return `${shown}\n${pad}^`;
}

/** The message, then the snippet indented under it, for printing. */
export function formatMermaidError(error: MermaidError): string {
  if (!error.snippet) return `${error.message} [${error.code}]`;
  const indented = error.snippet
    .split("\n")
    .map((row) => `  ${row}`)
    .join("\n");
  return `${error.message} [${error.code}]\n${indented}`;
}
