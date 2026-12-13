/**
 * Just enough of a DOT lexer to edit a graph's source without parsing it:
 * find the root graph's braces and rewrite attribute values, skipping
 * comments, quoted strings, and HTML strings.
 */

interface Token {
  kind: "id" | "string" | "html" | "punct";
  /** Unquoted text for ids and strings; the raw text otherwise. */
  value: string;
  start: number;
  end: number;
}

export class DotSyntaxError extends Error {}

function lineOf(source: string, index: number): number {
  return source.slice(0, index).split("\n").length;
}

export function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  let lineStart = true;
  while (i < source.length) {
    const ch = source[i]!;
    if (ch === "\n") {
      lineStart = true;
      i++;
      continue;
    }
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    // A line starting with `#` is C preprocessor output, which DOT ignores.
    if (lineStart && ch === "#") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    lineStart = false;
    if (ch === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && source[i + 1] === "*") {
      const close = source.indexOf("*/", i + 2);
      if (close < 0) throw new DotSyntaxError(`unclosed comment starting on line ${lineOf(source, i)}`);
      i = close + 2;
      continue;
    }
    if (ch === '"') {
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== '"') {
        if (source[j] === "\\" && j + 1 < source.length) {
          // `\"` is a quote; a backslash before a newline continues the line. Other escapes are label escapes.
          if (source[j + 1] === '"') text += '"';
          else if (source[j + 1] !== "\n") text += source.slice(j, j + 2);
          j += 2;
          continue;
        }
        text += source[j];
        j++;
      }
      if (j >= source.length) throw new DotSyntaxError(`unclosed string starting on line ${lineOf(source, i)}`);
      tokens.push({ kind: "string", value: text, start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    if (ch === "<") {
      let depth = 0;
      let j = i;
      for (; j < source.length; j++) {
        if (source[j] === "<") depth++;
        else if (source[j] === ">") {
          depth--;
          if (depth === 0) break;
        }
      }
      if (j >= source.length) throw new DotSyntaxError(`unclosed HTML label starting on line ${lineOf(source, i)}`);
      tokens.push({ kind: "html", value: source.slice(i, j + 1), start: i, end: j + 1 });
      i = j + 1;
      continue;
    }
    const word = /^(?:[A-Za-z_\u0080-\uffff][\w\u0080-\uffff]*|-?(?:\.\d+|\d+(?:\.\d*)?))/.exec(source.slice(i, i + 4096));
    if (word) {
      tokens.push({ kind: "id", value: word[0], start: i, end: i + word[0].length });
      i += word[0].length;
      continue;
    }
    const arrow = source.startsWith("->", i) || source.startsWith("--", i) ? 2 : 1;
    tokens.push({ kind: "punct", value: source.slice(i, i + arrow), start: i, end: i + arrow });
    i += arrow;
  }
  return tokens;
}

export interface DotOutline {
  directed: boolean;
  /** Top-level graphs in the file. Graphviz draws only the first. */
  graphCount: number;
  /** Index just after the root graph's `{`. */
  bodyStart: number;
  /** Index of the root graph's closing `}`. */
  bodyEnd: number;
}

export function outline(source: string, tokens = tokenize(source)): DotOutline {
  let depth = 0;
  let graphCount = 0;
  let directed = false;
  let bodyStart = -1;
  let bodyEnd = -1;
  for (const token of tokens) {
    if (token.kind === "id" && depth === 0 && /^(?:di)?graph$/i.test(token.value)) {
      graphCount++;
      if (graphCount === 1) directed = token.value.toLowerCase() === "digraph";
    }
    if (token.kind !== "punct") continue;
    if (token.value === "{") {
      if (depth === 0 && bodyStart < 0) bodyStart = token.end;
      depth++;
    } else if (token.value === "}") {
      depth--;
      if (depth < 0) throw new DotSyntaxError(`unmatched } on line ${lineOf(source, token.start)}`);
      if (depth === 0 && bodyEnd < 0) bodyEnd = token.start;
    }
  }
  if (graphCount === 0 || bodyStart < 0) throw new DotSyntaxError("no graph or digraph found");
  if (bodyEnd < 0) throw new DotSyntaxError("the graph has no closing }");
  return { directed, graphCount, bodyStart, bodyEnd };
}

/**
 * Replaces the value of every `name = value` assignment. A value written as
 * concatenated strings (`"a" + "b"`) is replaced as a whole.
 */
export function rewriteAttribute(
  source: string,
  name: string,
  replace: (value: string) => string,
  tokens = tokenize(source),
): string {
  const edits: { start: number; end: number; text: string }[] = [];
  for (let i = 0; i + 2 < tokens.length; i++) {
    const key = tokens[i]!;
    if ((key.kind !== "id" && key.kind !== "string") || key.value !== name) continue;
    if (tokens[i + 1]!.kind !== "punct" || tokens[i + 1]!.value !== "=") continue;
    const first = tokens[i + 2]!;
    if (first.kind === "punct") continue;
    let last = first;
    let value = first.value;
    let j = i + 3;
    while (first.kind === "string" && tokens[j]?.value === "+" && tokens[j + 1]?.kind === "string") {
      last = tokens[j + 1]!;
      value += last.value;
      j += 2;
    }
    edits.push({ start: first.start, end: last.end, text: replace(value) });
    i = j - 1;
  }
  let out = source;
  for (const edit of edits.reverse()) out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  return out;
}

/** Rewrites the text of every HTML string (`<...>` label). */
export function rewriteHtml(source: string, replace: (html: string) => string, tokens = tokenize(source)): string {
  let out = source;
  for (const token of tokens.filter((t) => t.kind === "html").reverse())
    out = out.slice(0, token.start) + replace(token.value) + out.slice(token.end);
  return out;
}

export function quoteId(value: string): string {
  return `"${value.replaceAll('"', '\\"')}"`;
}
