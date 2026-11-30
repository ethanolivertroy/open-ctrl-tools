import { useEffect, useMemo, useState } from 'react';
import type { FileOptions } from '@pierre/diffs/react';
import type { FileContents } from '@pierre/diffs';
import {
  getPreferredHighlighter,
  shikiLanguage,
  shikiThemeForSiteTheme,
  siteThemeMode,
} from '@/lib/code-theme';
import {
  getCachedPierreDiffsReact,
  loadPierreDiffsReact,
  useSiteTheme,
} from '@/lib/diffs-client';
import { cn } from '@/lib/utils';

type DiffFileComponent = typeof import('@pierre/diffs/react').File;

interface CodeBlockProps {
  code: string;
  language: string;
  /** Show the line-number gutter (default true; turn off for one-liner commands). */
  lineNumbers?: boolean;
  /** Wrap long lines instead of horizontal scrolling (default true). */
  wrap?: boolean;
  className?: string;
  /**
   * Extra CSS injected into the block's shadow root (the library's own
   * escape hatch). Needed because outer page CSS cannot reach the code
   * lines; pass a constant so the options object stays stable.
   */
  unsafeCSS?: string;
}

const CODE_BLOCK_STYLE = {
  '--diffs-font-family': 'var(--font-mono, ui-monospace, monospace)',
  '--diffs-font-size': '12px',
  '--diffs-line-height': '18px',
  '--diffs-gap-block': '10px',
  '--diffs-bg': 'var(--ctp-mantle)',
} as React.CSSProperties;

type CodeBlockLoaderState =
  | { status: 'loading' }
  | { status: 'ready'; component: DiffFileComponent }
  | { status: 'fallback' };

/**
 * Syntax-highlighted, read-only code block rendered with @pierre/diffs.
 * Defers loading the syntax highlighter bundle until after initial hydration
 * while rendering an immediate monospace fallback.
 */
export function CodeBlock({
  code,
  language,
  lineNumbers = true,
  wrap = true,
  className = '',
  unsafeCSS,
}: CodeBlockProps) {
  const [loader, setLoader] = useState<CodeBlockLoaderState>(() => {
    const cached = getCachedPierreDiffsReact()?.File;
    return cached ? { status: 'ready', component: cached } : { status: 'loading' };
  });

  useEffect(() => {
    if (loader.status !== 'loading') return;
    let cancelled = false;
    void loadPierreDiffsReact()
      .then((mod) => {
        if (!cancelled) {
          setLoader({ status: 'ready', component: mod.File });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setLoader({ status: 'fallback' });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [loader.status]);

  const siteTheme = useSiteTheme();

  const file = useMemo<FileContents>(
    () => ({
      name: 'snippet',
      contents: code,
      lang: shikiLanguage(language),
    }),
    [code, language],
  );

  const options = useMemo<FileOptions<undefined, undefined>>(
    () => ({
      theme: shikiThemeForSiteTheme(siteTheme),
      themeType: siteThemeMode(siteTheme),
      preferredHighlighter: getPreferredHighlighter(),
      disableFileHeader: true,
      disableLineNumbers: !lineNumbers,
      overflow: wrap ? 'wrap' : 'scroll',
      unsafeCSS,
    }),
    [siteTheme, lineNumbers, wrap, unsafeCSS],
  );

  if (loader.status !== 'ready') {
    return (
      <pre
        className={cn(
          'rounded-md bg-muted/40 p-3 font-mono text-xs leading-relaxed text-foreground overflow-x-auto',
          wrap ? 'whitespace-pre-wrap break-words' : 'whitespace-pre',
          className,
        )}
      >
        <code>{code}</code>
      </pre>
    );
  }

  const DiffFile = loader.component;

  return (
    <DiffFile
      file={file}
      options={options}
      className={className}
      style={CODE_BLOCK_STYLE}
    />
  );
}
