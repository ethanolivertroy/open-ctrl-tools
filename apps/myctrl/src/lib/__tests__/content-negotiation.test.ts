import { describe, expect, it } from 'vitest';
import { getControlMarkdownRewritePath, prefersMarkdown } from '../content-negotiation';

describe('content negotiation helpers', () => {
  it('detects Accept: text/markdown without hijacking browser requests', () => {
    expect(prefersMarkdown('text/markdown')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/plain;q=0.9, text/html;q=0.5')).toBe(true);
    expect(prefersMarkdown('text/markdown, text/html')).toBe(true);

    expect(prefersMarkdown(null)).toBe(false);
    expect(prefersMarkdown('')).toBe(false);
    expect(prefersMarkdown('*/*')).toBe(false);
    expect(
      prefersMarkdown(
        'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      ),
    ).toBe(false);
    expect(prefersMarkdown('text/html, text/markdown;q=0.5')).toBe(false);
    expect(prefersMarkdown('text/markdown;q=0')).toBe(false);
  });

  it('rewrites two-segment control routes while skipping assets and nested routes', () => {
    expect(getControlMarkdownRewritePath('/frameworks/nist-800-53-r5/ac-2')).toBe(
      '/frameworks/nist-800-53-r5/ac-2.md',
    );
    expect(getControlMarkdownRewritePath('/frameworks/nist-800-53-r5/ac-2/')).toBe(
      '/frameworks/nist-800-53-r5/ac-2.md',
    );

    expect(getControlMarkdownRewritePath('/frameworks/nist-800-53-r5/ac-2.md')).toBeNull();
    expect(getControlMarkdownRewritePath('/frameworks/nist-800-53-r5')).toBeNull();
    expect(getControlMarkdownRewritePath('/frameworks/nist-800-53-r5/family/ac')).toBeNull();
    expect(getControlMarkdownRewritePath('/mcp')).toBeNull();
  });
});
