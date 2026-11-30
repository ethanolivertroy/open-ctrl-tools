import { useEffect, useMemo, useState } from 'react';
import type { DiffLineAnnotation, FileContents } from '@pierre/diffs';
import type { FileDiffOptions } from '@pierre/diffs/react';
import { CodeBlock } from '@/components/ui/CodeBlock';
import { useTransientFeedback } from '@/hooks/useTransientFeedback';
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
import {
  extractDiffComparisonData,
  type DiffAnnotationSpec,
  type DiffTransitionData,
} from './good-bad-parser';

type MultiFileDiffComponent = typeof import('@pierre/diffs/react').MultiFileDiff;

interface GoodBadComparisonProps {
  code: string;
  language: string;
  title?: string;
  discussion?: string;
  source?: string;
  sourceUrl?: string;
}

const DIFF_VIEW_STYLE = {
  '--diffs-font-family': 'var(--font-mono, ui-monospace, monospace)',
  '--diffs-font-size': '12.5px',
  '--diffs-line-height': '20px',
  '--diffs-gap-block': '8px',
  '--diffs-bg': 'var(--ctp-mantle)',
} as React.CSSProperties;

const EXT_BY_LANGUAGE: Record<string, string> = {
  bash: 'sh',
  yaml: 'yml',
  json: 'json',
  jsonc: 'jsonc',
  hcl: 'hcl',
  terraform: 'tf',
  xml: 'xml',
  html: 'html',
  ini: 'ini',
  toml: 'toml',
  powershell: 'ps1',
  javascript: 'js',
  typescript: 'ts',
  python: 'py',
};

function makeVirtualFile(
  stem: string,
  contents: string,
  language: string,
): FileContents {
  const lang = shikiLanguage(language);
  const ext = EXT_BY_LANGUAGE[lang] ?? 'txt';
  return {
    name: `${stem}.${ext}`,
    contents,
    lang,
  };
}

/**
 * Renders comparable BAD/GOOD(/BETTER) hardening examples as an interactive
 * `@pierre/diffs` MultiFileDiff with bar diff indicators, word-level change
 * highlights, Unified/Split layout switching, and inline rationale annotations.
 */
export function GoodBadComparison({
  code,
  language,
  title,
  discussion,
  source,
  sourceUrl,
}: GoodBadComparisonProps) {
  const comparison = useMemo(
    () => extractDiffComparisonData(code, { discussion, source, sourceUrl }),
    [code, discussion, source, sourceUrl],
  );

  const [viewerState, setViewerState] = useState<
    | { status: 'loading'; component: null }
    | { status: 'ready'; component: MultiFileDiffComponent }
    | { status: 'fallback'; component: null }
  >(() => {
    const cached = getCachedPierreDiffsReact()?.MultiFileDiff;
    return cached
      ? { status: 'ready', component: cached }
      : { status: 'loading', component: null };
  });
  const DiffViewer = viewerState.component;

  const [tierSelection, setTierSelection] = useState<{ code: string; tier: 'primary' | 'enhanced' }>({
    code,
    tier: 'primary',
  });
  const activeTier = tierSelection.code === code ? tierSelection.tier : 'primary';
  const setActiveTier = (tier: 'primary' | 'enhanced') => setTierSelection({ code, tier });
  const [diffStyle, setDiffStyle] = useState<'unified' | 'split'>('unified');
  const copyFeedback = useTransientFeedback<boolean>(1800);
  const copied = Boolean(copyFeedback.value);

  useEffect(() => {
    if (!comparison || viewerState.status === 'ready') return;
    let cancelled = false;
    void loadPierreDiffsReact()
      .then((mod) => {
        if (!cancelled) {
          setViewerState({ status: 'ready', component: mod.MultiFileDiff });
        }
      })
      .catch(() => {
        if (!cancelled) {
          setViewerState({ status: 'fallback', component: null });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [comparison, viewerState.status]);

  const siteTheme = useSiteTheme();

  const activeDiff: DiffTransitionData | null = comparison
    ? activeTier === 'enhanced' && comparison.enhanced
      ? comparison.enhanced
      : comparison.primary
    : null;

  const oldFile = useMemo(
    () =>
      activeDiff
        ? makeVirtualFile(activeDiff.fromLabel.toLowerCase(), activeDiff.oldCode, language)
        : null,
    [activeDiff, language],
  );

  const newFile = useMemo(
    () =>
      activeDiff
        ? makeVirtualFile(activeDiff.toLabel.toLowerCase(), activeDiff.newCode, language)
        : null,
    [activeDiff, language],
  );

  const diffOptions = useMemo<FileDiffOptions<DiffAnnotationSpec, undefined>>(
    () => ({
      theme: shikiThemeForSiteTheme(siteTheme),
      themeType: siteThemeMode(siteTheme),
      preferredHighlighter: getPreferredHighlighter(),
      diffStyle,
      diffIndicators: 'bars',
      lineDiffType: 'word-alt',
      disableFileHeader: true,
      overflow: 'scroll',
    }),
    [siteTheme, diffStyle],
  );

  const lineAnnotations = useMemo<DiffLineAnnotation<DiffAnnotationSpec>[]>(
    () =>
      activeDiff?.annotation
        ? [
            {
              side: activeDiff.annotation.side,
              lineNumber: activeDiff.annotation.lineNumber,
              metadata: activeDiff.annotation,
            },
          ]
        : [],
    [activeDiff],
  );

  if (!comparison || !activeDiff || !oldFile || !newFile) {
    return <CodeBlock code={code} language={language} />;
  }

  const handleCopyFix = async () => {
    const text = activeDiff.copyCode;
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      document.body.appendChild(textArea);
      textArea.select();
      ok = document.execCommand('copy');
      document.body.removeChild(textArea);
    }
    if (ok) {
      copyFeedback.trigger(true);
    }
  };

  return (
    <div className="space-y-2.5">
      {title && (
        <div className="text-xs font-medium text-muted-foreground">{title}</div>
      )}

      {comparison.sharedPrelude && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Shared setup
          </div>
          <div className="rounded-lg border border-border/70 bg-card overflow-hidden">
            <CodeBlock code={comparison.sharedPrelude} language={language} />
          </div>
        </div>
      )}

      <div className="rounded-lg border border-border/70 bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 bg-muted/35 border-b border-border/55">
          <div className="flex items-center gap-2 min-w-0">
            {comparison.enhanced ? (
              <div
                className="inline-flex items-center rounded-md border border-border/70 bg-background/70 p-0.5"
                role="group"
                aria-label="Hardening comparison tier"
              >
                <button
                  type="button"
                  onClick={() => setActiveTier('primary')}
                  aria-pressed={activeTier === 'primary'}
                  className={cn(
                    'px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer',
                    activeTier === 'primary'
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Bad → Good
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTier('enhanced')}
                  aria-pressed={activeTier === 'enhanced'}
                  className={cn(
                    'px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer',
                    activeTier === 'enhanced'
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Good → Better
                </button>
              </div>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                <span className="text-red-600 dark:text-red-400">
                  {activeDiff.fromLabel}
                </span>
                <span aria-hidden="true">→</span>
                <span className="text-emerald-700 dark:text-emerald-400">
                  {activeDiff.toLabel}
                </span>
              </span>
            )}
            <span className="text-[11px] font-mono text-muted-foreground/80">
              {language.toLowerCase()}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {viewerState.status === 'ready' && (
              <div
                className="inline-flex items-center rounded-md border border-border/70 bg-background/70 p-0.5"
                role="group"
                aria-label="Diff view layout"
              >
                <button
                  type="button"
                  onClick={() => setDiffStyle('unified')}
                  aria-pressed={diffStyle === 'unified'}
                  className={cn(
                    'px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer',
                    diffStyle === 'unified'
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Unified
                </button>
                <button
                  type="button"
                  onClick={() => setDiffStyle('split')}
                  aria-pressed={diffStyle === 'split'}
                  className={cn(
                    'px-2 py-0.5 rounded text-[11px] font-mono transition-colors cursor-pointer',
                    diffStyle === 'split'
                      ? 'bg-muted text-foreground font-medium'
                      : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  Split
                </button>
              </div>
            )}

            <button
              type="button"
              onClick={handleCopyFix}
              className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background/70 px-2 py-1 text-[11px] font-mono text-muted-foreground hover:text-foreground hover:border-border transition-colors cursor-pointer"
              title={`Copy ${activeDiff.toLabel} snippet`}
              aria-label={`Copy ${activeDiff.toLabel} configuration`}
            >
              {copied ? (
                <>
                  <CheckIcon className="w-3 h-3 text-emerald-500" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <CopyIcon className="w-3 h-3" />
                  <span>Copy fix</span>
                </>
              )}
            </button>
          </div>
        </div>

        {DiffViewer ? (
          <DiffViewer
            oldFile={oldFile}
            newFile={newFile}
            options={diffOptions}
            lineAnnotations={lineAnnotations}
            renderAnnotation={(annotation) => (
              <DiffAnnotationCard metadata={annotation.metadata} />
            )}
            style={DIFF_VIEW_STYLE}
          />
        ) : (
          <div>
            <pre className="p-3.5 font-mono text-xs leading-relaxed text-foreground overflow-x-auto bg-[var(--ctp-mantle)] whitespace-pre">
              <code>{activeDiff.newCode}</code>
            </pre>
            {activeDiff.annotation && (
              <div className="border-t border-border/50 bg-muted/20">
                <DiffAnnotationCard metadata={activeDiff.annotation} />
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function DiffAnnotationCard({ metadata }: { metadata: DiffAnnotationSpec }) {
  const isPrimaryHardening = metadata.fromLabel === 'BAD';
  const fromBadgeLabel = isPrimaryHardening ? 'Risk' : 'Baseline';
  const toBadgeLabel = metadata.toLabel === 'BETTER' ? 'Stricter' : 'Fix';

  return (
    <div className="px-3 py-2.5 font-sans whitespace-normal break-words">
      <div className="rounded-lg border border-border/80 bg-card px-3.5 py-2.5 text-xs leading-relaxed text-foreground shadow-sm space-y-1.5 max-w-3xl">
        {metadata.fromNote && (
          <p className="leading-5">
            <span
              className={cn(
                'inline-block mr-2 font-mono text-[11px] font-medium uppercase tracking-wide',
                isPrimaryHardening
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-muted-foreground',
              )}
            >
              {fromBadgeLabel}
            </span>
            <span className="text-muted-foreground">{metadata.fromNote}</span>
          </p>
        )}

        {metadata.toNote && (
          <p className="leading-5">
            <span
              className={cn(
                'inline-block mr-2 font-mono text-[11px] font-medium uppercase tracking-wide',
                metadata.toLabel === 'BETTER'
                  ? 'text-primary'
                  : 'text-emerald-700 dark:text-emerald-400',
              )}
            >
              {toBadgeLabel}
            </span>
            <span className="text-foreground">{metadata.toNote}</span>
          </p>
        )}

        {metadata.rationale && (
          <p className="text-muted-foreground leading-5 pt-0.5">
            {metadata.rationale}
          </p>
        )}
      </div>
    </div>
  );
}

function CopyIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M15.666 3.888A2.25 2.25 0 0013.5 2.25h-3c-1.03 0-1.9.693-2.166 1.638m7.332 0c.055.194.084.4.084.612v0a.75.75 0 01-.75.75H9a.75.75 0 01-.75-.75v0c0-.212.03-.418.084-.612m7.332 0c.646.049 1.288.11 1.927.184 1.1.128 1.907 1.077 1.907 2.185V19.5a2.25 2.25 0 01-2.25 2.25H6.75A2.25 2.25 0 014.5 19.5V6.257c0-1.108.806-2.057 1.907-2.185a48.208 48.208 0 011.927-.184" />
    </svg>
  );
}

function CheckIcon({ className }: { className?: string }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
      <path strokeLinecap="round" strokeLinejoin="round" d="M4.5 12.75l6 6 9-13.5" />
    </svg>
  );
}
