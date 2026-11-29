import Markdoc, {
  type Config,
  type RenderableTreeNode,
  type Schema,
  type ValidateError,
} from '@markdoc/markdoc';

const { Tag, nodes: defaultNodes } = Markdoc;

export interface MarkdocHeading {
  id: string;
  text: string;
  level: number;
}

export interface MarkdocFrontmatter {
  title?: string;
  description?: string;
  [key: string]: string | undefined;
}

export interface RenderedMarkdocDocument {
  html: string;
  headings: MarkdocHeading[];
  frontmatter: MarkdocFrontmatter;
  errors: ValidateError[];
}

export function slugifyHeading(text: string): string {
  return (
    text
      .toLowerCase()
      .trim()
      .replace(/[`'"()[\]{}]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'section'
  );
}

export function parseMarkdocFrontmatter(source: string): {
  frontmatter: MarkdocFrontmatter;
  body: string;
} {
  const normalized = source.replace(/\r\n/g, '\n');
  const match = normalized.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) {
    return { frontmatter: {}, body: normalized };
  }

  const rawHeader = match[1];
  const body = match[2] ?? '';
  const frontmatter: MarkdocFrontmatter = {};

  for (const line of rawHeader.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const colonIdx = trimmed.indexOf(':');
    if (colonIdx === -1) continue;
    const key = trimmed.slice(0, colonIdx).trim();
    let val = trimmed.slice(colonIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (key) {
      frontmatter[key] = val;
    }
  }

  return { frontmatter, body };
}

function extractPlainText(node: RenderableTreeNode | RenderableTreeNode[]): string {
  if (node == null || typeof node === 'boolean') return '';
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map((item) => extractPlainText(item)).join('');
  if (Tag.isTag(node)) {
    return node.children.map((item) => extractPlainText(item)).join('');
  }
  return '';
}

const CALLOUT_LABELS: Record<string, string> = {
  note: 'Note',
  tip: 'Tip',
  warning: 'Warning',
  caution: 'Caution',
};

const calloutSchema: Schema = {
  children: ['paragraph', 'heading', 'list', 'fence', 'blockquote', 'table', 'hr'],
  attributes: {
    type: {
      type: String,
      default: 'note',
      matches: ['note', 'tip', 'warning', 'caution'],
    },
    title: {
      type: String,
    },
  },
  transform(node, config) {
    const attrs = node.transformAttributes(config);
    const rawType = typeof attrs.type === 'string' ? attrs.type : 'note';
    const type = rawType in CALLOUT_LABELS ? rawType : 'note';
    const title = typeof attrs.title === 'string' && attrs.title.trim() ? attrs.title.trim() : CALLOUT_LABELS[type];
    const children = node.transformChildren(config);

    return new Tag(
      'aside',
      {
        class: `markdoc-callout markdoc-callout--${type}`,
        'data-callout-type': type,
      },
      [
        new Tag('p', { class: 'markdoc-callout-title' }, [title]),
        new Tag('div', { class: 'markdoc-callout-body' }, children),
      ],
    );
  },
};

const stepsSchema: Schema = {
  children: ['list', 'heading', 'paragraph', 'fence', 'tag'],
  transform(node, config) {
    return new Tag('div', { class: 'markdoc-steps' }, node.transformChildren(config));
  },
};

interface FenceSlot {
  code: string;
  language: string;
}

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function createMarkdocConfig(headingsCollector: MarkdocHeading[], fenceSlots?: FenceSlot[]): Config {
  const seenIds = new Map<string, number>();

  return {
    nodes: {
      heading: {
        ...defaultNodes.heading,
        transform(node, config) {
          const level = Number(node.attributes.level ?? 2);
          const children = node.transformChildren(config);
          if (!Number.isInteger(level) || level < 1 || level > 6) {
            return children;
          }

          const attrs = node.transformAttributes(config);
          const text = extractPlainText(children).trim();
          const baseId =
            typeof attrs.id === 'string' && attrs.id.trim()
              ? attrs.id.trim()
              : slugifyHeading(text);

          const count = seenIds.get(baseId) ?? 0;
          seenIds.set(baseId, count + 1);
          const id = count === 0 ? baseId : `${baseId}-${count + 1}`;

          if (level >= 2 && level <= 3 && text) {
            headingsCollector.push({ id, text, level });
          }

          return new Tag(
            `h${level}`,
            {
              ...attrs,
              id,
              class: `markdoc-heading scroll-mt-32`,
            },
            children,
          );
        },
      },
      fence: {
        ...defaultNodes.fence,
        transform(node, config) {
          const attrs = node.transformAttributes(config);
          const language =
            typeof attrs['data-language'] === 'string' ? attrs['data-language'].trim() : '';
          const rawCode = String(node.attributes.content ?? '').replace(/\n+$/, '');
          const headerTag = new Tag('div', { class: 'markdoc-codeblock-header' }, [
            new Tag('span', { class: 'markdoc-codeblock-lang' }, [language || 'text']),
            new Tag(
              'button',
              {
                type: 'button',
                class: 'markdoc-codeblock-copy copy-btn',
                'data-copy': rawCode,
                'aria-label': `Copy ${language || 'code'} snippet`,
              },
              ['Copy'],
            ),
          ]);

          const bodyTag = fenceSlots
            ? (() => {
                const slot = fenceSlots.length;
                fenceSlots.push({ code: rawCode, language });
                return new Tag('div', { 'data-markdoc-fence-slot': String(slot) }, []);
              })()
            : new Tag('pre', attrs, [
                new Tag(
                  'code',
                  language ? { class: `language-${language}` } : {},
                  [rawCode],
                ),
              ]);

          return new Tag('div', { class: 'markdoc-codeblock' }, [headerTag, bodyTag]);
        },
      },
      table: {
        ...defaultNodes.table,
        transform(node, config) {
          const attrs = node.transformAttributes(config);
          return new Tag('div', { class: 'markdoc-table-wrap' }, [
            new Tag('table', attrs, node.transformChildren(config)),
          ]);
        },
      },
      link: {
        ...defaultNodes.link,
        transform(node, config) {
          const attrs = node.transformAttributes(config);
          const href = typeof attrs.href === 'string' ? attrs.href : '';
          const isExternal = href.startsWith('http://') || href.startsWith('https://');
          return new Tag(
            'a',
            {
              ...attrs,
              ...(isExternal
                ? { target: '_blank', rel: 'noopener noreferrer' }
                : {}),
            },
            node.transformChildren(config),
          );
        },
      },
    },
    tags: {
      callout: calloutSchema,
      steps: stepsSchema,
    },
  };
}

/**
 * Render a Markdoc string to semantic HTML + heading TOC metadata.
 * Powered by `@markdoc/markdoc` (Stripe's Markdoc engine) for structured docs pages.
 */
export function renderMarkdoc(source: string): RenderedMarkdocDocument {
  const { frontmatter, body } = parseMarkdocFrontmatter(source);
  const headings: MarkdocHeading[] = [];
  const config = createMarkdocConfig(headings);

  const ast = Markdoc.parse(body);
  const errors = Markdoc.validate(ast, config);
  const renderable = Markdoc.transform(ast, config);
  const html = Markdoc.renderers.html(renderable);

  return {
    html,
    headings,
    frontmatter,
    errors,
  };
}

/**
 * Render Markdoc to semantic HTML with build-time `@pierre/diffs` syntax highlighting
 * for fenced code blocks. Dynamically loads highlighter modules so `.md` API routes
 * calling `markdocToPlainMarkdown` stay dependency-free.
 */
export async function renderMarkdocHighlighted(source: string): Promise<RenderedMarkdocDocument> {
  const { frontmatter, body } = parseMarkdocFrontmatter(source);
  const headings: MarkdocHeading[] = [];
  const fenceSlots: FenceSlot[] = [];
  const config = createMarkdocConfig(headings, fenceSlots);

  const ast = Markdoc.parse(body);
  const errors = Markdoc.validate(ast, config);
  const renderable = Markdoc.transform(ast, config);
  let html = Markdoc.renderers.html(renderable);

  if (fenceSlots.length > 0) {
    const [{ FileRenderer }, { STATIC_CODE_THEMES, getPreferredHighlighter, shikiLanguage }] = await Promise.all([
      import('@pierre/diffs'),
      import('./code-theme'),
    ]);

    const preferredHighlighter = getPreferredHighlighter();
    const renderedFences = await Promise.all(
      fenceSlots.map(async (fence) => {
        const renderer = new FileRenderer();
        renderer.setOptions({
          theme: STATIC_CODE_THEMES,
          preferredHighlighter,
          disableFileHeader: true,
          disableLineNumbers: true,
          overflow: 'scroll',
        });
        const result = await renderer.asyncRender({
          name: 'snippet',
          contents: fence.code,
          lang: shikiLanguage(fence.language),
        });
        return {
          themeStyles: result.themeStyles,
          highlightedHtml: renderer.renderFullHTML(result),
        };
      }),
    );

    for (let slot = 0; slot < renderedFences.length; slot++) {
      const { themeStyles, highlightedHtml } = renderedFences[slot];
      html = html.replace(
        `<div data-markdoc-fence-slot="${slot}"></div>`,
        `<div class="diffs-static" style="${escapeHtmlAttr(themeStyles)}">${highlightedHtml}</div>`,
      );
    }
  }

  return {
    html,
    headings,
    frontmatter,
    errors,
  };
}

/**
 * Convert a Markdoc source string into clean standard Markdown for `.md` API endpoints.
 * Ensures human HTML pages and agent `.md` pages share one canonical source of truth.
 */
export function markdocToPlainMarkdown(source: string): string {
  const { frontmatter, body } = parseMarkdocFrontmatter(source);
  const headerLines: string[] = [];

  if (frontmatter.title && !body.trimStart().startsWith('# ')) {
    headerLines.push(`# ${frontmatter.title}`, '');
    if (frontmatter.description) {
      headerLines.push(`> ${frontmatter.description}`, '');
    }
  }

  // Convert {% callout ... %}...{% /callout %} blocks into standard blockquotes
  let normalizedBody = body.replace(
    /\{%\s*callout([^%]*?)%\}\s*([\s\S]*?)\{%\s*\/callout\s*%\}/g,
    (_match, rawAttrs: string, inner: string) => {
      const typeMatch = rawAttrs.match(/\btype=["']([^"']+)["']/);
      const titleMatch = rawAttrs.match(/\btitle=["']([^"']+)["']/);
      const label = CALLOUT_LABELS[typeMatch?.[1] ?? 'note'] ?? 'Note';
      const title = titleMatch?.[1]?.trim();
      const heading = title ? `**${label} — ${title}:**` : `**${label}:**`;
      const contentLines = inner.trim().split('\n');
      return [`> ${heading}`, ...contentLines.map((line) => (line ? `> ${line}` : '>'))].join('\n');
    },
  );

  // Strip wrapper tags such as {% steps %} and {% /steps %}
  normalizedBody = normalizedBody.replace(/\{%\s*\/?steps[^%]*%\}\s*/g, '');

  return [...headerLines, normalizedBody.trim(), ''].join('\n');
}
