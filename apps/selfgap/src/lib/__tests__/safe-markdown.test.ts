import { describe, expect, it } from 'vitest';

import { renderSafeMarkdown } from '../safe-markdown';

describe('renderSafeMarkdown', () => {
  it('escapes raw HTML before applying supported markdown formatting', () => {
    const rendered = renderSafeMarkdown('<img src=x onerror="alert(1)"> **reviewed**');

    expect(rendered).not.toContain('<img');
    expect(rendered).not.toContain('onerror="alert(1)"');
    expect(rendered).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');
    expect(rendered).toContain('<strong>reviewed</strong>');
  });

  it('escapes HTML inside fenced and inline code', () => {
    const rendered = renderSafeMarkdown('```html\n<script>alert(1)</script>\n```\n`<svg onload=alert(1)>`');

    expect(rendered).not.toContain('<script>');
    expect(rendered).not.toContain('<svg');
    expect(rendered).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(rendered).toContain('&lt;svg onload=alert(1)&gt;');
  });
});
