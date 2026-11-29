import { describe, expect, it } from 'vitest';
import {
  markdocToPlainMarkdown,
  parseMarkdocFrontmatter,
  renderMarkdoc,
  renderMarkdocHighlighted,
} from '../markdoc';

describe('markdoc engine wrapper', () => {
  it('parses frontmatter, renders semantic HTML with heading IDs, and collects H2/H3 headings', () => {
    const src = `---
title: Static Agent API
description: Text endpoints for coding agents.
---

## Quick start

Use curl to read any endpoint.

### Examples

\`\`\`bash
curl https://myctrl.tools/SKILL.md
\`\`\`

{% callout type="tip" title="Zero auth" %}
Every endpoint works with plain HTTP GET.
{% /callout %}
`;

    const result = renderMarkdoc(src);
    expect(result.errors).toEqual([]);
    expect(result.frontmatter.title).toBe('Static Agent API');
    expect(result.headings).toEqual([
      { id: 'quick-start', text: 'Quick start', level: 2 },
      { id: 'examples', text: 'Examples', level: 3 },
    ]);
    expect(result.html).toContain('id="quick-start"');
    expect(result.html).toContain('markdoc-codeblock');
    expect(result.html).toContain('language-bash');
    expect(result.html).toContain('markdoc-callout markdoc-callout--tip');
    expect(result.html).toContain('Zero auth');
  });

  it('deduplicates repeated heading IDs and wraps tables + external links safely', () => {
    const src = `## Endpoint

| Method | Path |
| --- | --- |
| GET | \`/SKILL.md\` |

## Endpoint

[Docs](https://example.com) and [Local](/frameworks)
`;

    const result = renderMarkdoc(src);
    expect(result.headings).toEqual([
      { id: 'endpoint', text: 'Endpoint', level: 2 },
      { id: 'endpoint-2', text: 'Endpoint', level: 2 },
    ]);
    expect(result.html).toContain('class="markdoc-table-wrap"');
    expect(result.html).toContain('target="_blank"');
    expect(result.html).toContain('rel="noopener noreferrer"');
    expect(result.html).toMatch(/<a href="\/frameworks">Local<\/a>/);
  });

  it('converts Markdoc source with callouts into clean standard Markdown', () => {
    const src = `---
title: Agent Guide
description: Clean static Markdown guide.
---

{% callout type="warning" title="Scope" %}
Read-only GET endpoints only.
{% /callout %}

## Endpoints

- \`/SKILL.md\`
`;

    const md = markdocToPlainMarkdown(src);
    expect(md).toContain('# Agent Guide');
    expect(md).toContain('> Clean static Markdown guide.');
    expect(md).toContain('> **Warning — Scope:**');
    expect(md).toContain('> Read-only GET endpoints only.');
    expect(md).not.toContain('{% callout');
  });

  it('handles documents without frontmatter cleanly', () => {
    const parsed = parseMarkdocFrontmatter('## Hello\n\nWorld');
    expect(parsed.frontmatter).toEqual({});
    expect(parsed.body).toBe('## Hello\n\nWorld');
  });

  it('highlights fenced code blocks via diffs-static with copy buttons', async () => {
    const src = `## Quick start

\`\`\`bash
curl -s https://myctrl.tools/SKILL.md
\`\`\`
`;

    const result = await renderMarkdocHighlighted(src);
    expect(result.errors).toEqual([]);
    expect(result.html).toContain('markdoc-codeblock');
    expect(result.html).toContain('markdoc-codeblock-copy');
    expect(result.html).toContain('class="diffs-static"');
    expect(result.html).not.toContain('data-markdoc-fence-slot');
  });
});
