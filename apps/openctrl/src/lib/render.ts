// Build-time Markdown -> HTML for package READMEs and the agents page. Not used by the Worker.

import { Marked, type Tokens } from 'marked';

import { iconSvg } from './icons';

export function escapeHtml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * One line of catalog text as HTML: `code` marks become code, and identifiers such as 800-53 stay on one line.
 * Deliberately not full Markdown: these lines contain file globs and placeholders that Markdown would eat.
 */
export function inlineHtml(text: string): string {
  return text
    .split(/(`[^`]+`)/)
    .map((part) =>
      /^`[^`]+`$/.test(part)
        ? `<code${part.length <= 34 ? ' class="nb"' : ''}>${escapeHtml(part.slice(1, -1))}</code>`
        : escapeHtml(part).replace(/\b\d{3}-\d{2,3}[A-Z]?\b/g, '<span class="nb">$&</span>'),
    )
    .join('');
}

/** Command text as HTML. A flag stays whole when its line wraps: `--` at the end of one line and `skill` on the next is hard to read. */
function commandHtml(code: string): string {
  return escapeHtml(code).replace(/(?<=\s)--?[A-Za-z][\w-]*/g, '<span class="nb">$&</span>');
}

/** The one code-block markup used everywhere, so the copy handler has a single shape to look for. */
export function codeBlockHtml(code: string, lang = '', label?: string): string {
  const title = label ?? (lang && lang !== 'text' ? lang : 'text');
  return (
    `<div class="code"><div class="code-head"><span>${escapeHtml(title)}</span>` +
    `<button type="button" class="copy" data-copy aria-label="Copy to clipboard">${iconSvg('copy')}<span>Copy</span></button></div>` +
    // Prose-like blocks (prompts) wrap; commands and config keep their lines and scroll.
    `<pre tabindex="0"${title === 'text' ? ' class="wrap-lines"' : ''}><code>${commandHtml(code.replace(/\s+$/, ''))}</code></pre></div>`
  );
}

/** GitHub-style heading slugs, so in-README anchor links keep working. */
function createSlugger() {
  const seen = new Map<string, number>();
  return (text: string) => {
    const base = text
      .toLowerCase()
      .replace(/<[^>]+>/g, '')
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .replace(/\s/g, '-');
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base}-${count}`;
  };
}

export function renderMarkdown(markdown: string, options: { headingOffset?: number } = {}): string {
  const slug = createSlugger();
  const offset = options.headingOffset ?? 0;
  const marked = new Marked({
    gfm: true,
    renderer: {
      code({ text, lang }: Tokens.Code) {
        return codeBlockHtml(text, (lang ?? '').trim().split(/\s+/)[0]);
      },
      heading({ tokens, depth }: Tokens.Heading) {
        const inner = this.parser.parseInline(tokens);
        const level = Math.min(6, depth + offset);
        return `<h${level} id="${slug(inner)}">${inner}</h${level}>\n`;
      },
    },
  });
  const html = marked.parse(markdown, { async: false }) as string;
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<table>/g, '<div class="table-scroll"><table>')
    .replace(/<\/table>/g, '</table></div>')
    .replace(/<a href="(https?:\/\/)/g, '<a rel="noopener" href="$1');
}
