import * as React from 'react';
import {
  Bot,
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  FileJson,
  FileSpreadsheet,
  Link as LinkIcon,
  Mic,
} from 'lucide-react';
import type { FrameworkConfig } from '@/data/types';
import { useTransientFeedback } from '@/hooks/useTransientFeedback';
import { getOfficialDownloadLabel, getOfficialDownloadUrl } from '@/lib/export';
import { cn } from '@/lib/utils';

const LazyAgentDialog = React.lazy(() =>
  import('./PageActionBarAgentDialog').then((m) => ({ default: m.PageActionBarAgentDialog })),
);

const SITE_ORIGIN = 'https://myctrl.tools';

export interface PageActionBarExportConfig {
  config: FrameworkConfig;
  controlCount?: number;
  filters?: Record<string, string>;
}

export interface PageActionBarProps {
  pageTitle: string;
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  markdown?: string;
  getMarkdown?: () => Promise<string> | string;
  markdownUrl?: string;
  isExternalOnly?: boolean;
  officialUrl?: string;
  showVoice?: boolean;
  showCopyPermalink?: boolean;
  exportConfig?: PageActionBarExportConfig;
  className?: string;
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback below.
  }

  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

function resolveAbsoluteUrl(pathOrUrl: string): string {
  return pathOrUrl.startsWith('http') ? pathOrUrl : `${SITE_ORIGIN}${pathOrUrl}`;
}

const AI_DESTINATIONS = [
  { name: 'Grok', url: 'https://grok.com/?q=' },
  { name: 'Claude', url: 'https://claude.ai/new?q=' },
  { name: 'ChatGPT', url: 'https://chatgpt.com/?q=' },
  { name: 'Perplexity', url: 'https://www.perplexity.ai/search?q=' },
];

const ACTION_BUTTON_CLASS =
  'inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-md border border-border/70 bg-card/40 px-2.5 text-xs font-medium text-foreground/90 hover:text-foreground hover:bg-muted/60 transition-colors cursor-pointer whitespace-nowrap';

const MENU_ITEM_CLASS =
  'flex w-full items-center rounded-sm px-2 py-2 text-left text-xs text-popover-foreground hover:bg-muted/70 focus-visible:bg-muted/70 focus-visible:outline-none cursor-pointer transition-colors disabled:opacity-50 disabled:pointer-events-none';

/** Stripe/Vercel-inspired utility strip placed beneath documentation page titles. */
export function PageActionBar({
  pageTitle,
  frameworkId,
  controlSlug,
  controlTitle,
  markdown,
  getMarkdown,
  markdownUrl,
  isExternalOnly = false,
  officialUrl,
  showVoice = false,
  showCopyPermalink = false,
  exportConfig,
  className,
}: PageActionBarProps) {
  type ExportState =
    | { status: 'idle' }
    | { status: 'exporting'; format: 'csv' | 'json' }
    | { status: 'error'; message: string };

  const markdownCopyFeedback = useTransientFeedback<boolean>(1800);
  const promptCopyFeedback = useTransientFeedback<boolean>(1800);
  const linkCopyFeedback = useTransientFeedback<boolean>(1800);
  const [exportState, setExportState] = React.useState<ExportState>({ status: 'idle' });
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [agentOpen, setAgentOpen] = React.useState(false);

  const menuContainerRef = React.useRef<HTMLDivElement>(null);
  const triggerRef = React.useRef<HTMLButtonElement>(null);
  const copyingMarkdownRef = React.useRef(false);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  React.useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuContainerRef.current && !menuContainerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [menuOpen]);

  const markdownCopied = markdownCopyFeedback.value === true;
  const promptCopied = promptCopyFeedback.value === true;
  const linkCopied = linkCopyFeedback.value;
  const isExporting = exportState.status === 'exporting';

  const resolvedMarkdownAbsoluteUrl = markdownUrl ? resolveAbsoluteUrl(markdownUrl) : null;
  const exportOfficialUrl = exportConfig
    ? getOfficialDownloadUrl(exportConfig.config.id, exportConfig.config)
    : null;
  const exportFilterLabel = exportConfig?.filters
    ? Object.values(exportConfig.filters).filter(Boolean).join(', ')
    : null;

  const externalPrompt = isExternalOnly
    ? [
        `Help me work with ${pageTitle}${frameworkId ? ` (${frameworkId})` : ''}.`,
        'Note: verbatim standard prose is not redistributed on myctrl.tools due to publisher licensing.',
        officialUrl ? `Official publisher source: ${officialUrl}` : null,
        frameworkId
          ? `Published public-domain crosswalk & reference metadata: ${SITE_ORIGIN}/frameworks/${frameworkId}`
          : null,
        resolvedMarkdownAbsoluteUrl ? `Reference summary: ${resolvedMarkdownAbsoluteUrl}` : null,
      ]
        .filter(Boolean)
        .join('\n')
    : [
        `Read ${resolvedMarkdownAbsoluteUrl || `${SITE_ORIGIN}/llms.txt`} first before answering.`,
        `Summarize key requirements, implementation checks, and audit evidence for ${pageTitle}.`,
      ].join('\n');

  const handleCopyMarkdown = async () => {
    if (copyingMarkdownRef.current) return;
    copyingMarkdownRef.current = true;
    try {
      let text = markdown;
      if (!text && getMarkdown) {
        try {
          text = await getMarkdown();
        } catch {
          // Fallback below.
        }
      }
      if (!text && markdownUrl) {
        try {
          const res = await fetch(markdownUrl);
          if (res.ok) {
            text = await res.text();
          }
        } catch {
          // Fallback below.
        }
      }
      if (!text) {
        text =
          resolvedMarkdownAbsoluteUrl ||
          (typeof window !== 'undefined' ? window.location.href : pageTitle);
      }

      if ((await copyText(text)) && mountedRef.current) {
        markdownCopyFeedback.trigger(true);
      }
    } finally {
      copyingMarkdownRef.current = false;
    }
  };

  const handleCopyPrompt = async () => {
    if ((await copyText(externalPrompt)) && mountedRef.current) {
      promptCopyFeedback.trigger(true);
    }
  };

  const handleCopyPermalink = async () => {
    if ((await copyText(window.location.href)) && mountedRef.current) {
      linkCopyFeedback.trigger(true);
    }
  };

  const handleExport = async (format: 'csv' | 'json') => {
    if (!exportConfig || isExporting) return;
    setExportState({ status: 'exporting', format });
    try {
      const [{ loadFrameworkDataset }, { filterControlsForExport }, { exportControls }] =
        await Promise.all([
          import('@/lib/client-framework-data'),
          import('@/lib/export-filter'),
          import('@/lib/export'),
        ]);
      const dataset = await loadFrameworkDataset(exportConfig.config.id);
      const resolvedControls = filterControlsForExport(
        dataset.controls,
        exportConfig.config,
        exportConfig.filters,
      );
      exportControls(resolvedControls, exportConfig.config, format, exportConfig.filters);
      if (mountedRef.current) {
        setExportState({ status: 'idle' });
        setMenuOpen(false);
      }
    } catch (err) {
      if (mountedRef.current) {
        setExportState({
          status: 'error',
          message: err instanceof Error ? err.message : 'Export failed. Please try again.',
        });
      }
    }
  };

  const encodedPrompt = encodeURIComponent(externalPrompt);
  const showAgentApiLink = markdownUrl !== '/agent-api.md';

  return (
    <>
      <div className={cn('flex flex-wrap items-center gap-2 pt-0.5 text-xs', className)}>
        <div ref={menuContainerRef} className="relative">
          <button
            ref={triggerRef}
            type="button"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((prev) => !prev)}
            className={ACTION_BUTTON_CLASS}
          >
            <span>{controlSlug ? 'Control actions' : 'Page actions'}</span>
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </button>

          {menuOpen && (
            <div
              role="menu"
              className="absolute left-0 top-full mt-1.5 z-50 w-60 rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-lg"
            >
              <div className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
                Page &amp; Markdown
              </div>
              {markdownUrl && (
                <a href={markdownUrl} role="menuitem" className={MENU_ITEM_CLASS}>
                  <FileCode2 className="h-3.5 w-3.5 mr-2 text-muted-foreground shrink-0" aria-hidden="true" />
                  <span>View as Markdown</span>
                </a>
              )}
              {!isExternalOnly && (markdown || getMarkdown || markdownUrl) && (
                <button
                  type="button"
                  role="menuitem"
                  className={MENU_ITEM_CLASS}
                  onClick={() => void handleCopyMarkdown()}
                >
                  <Copy className="h-3.5 w-3.5 mr-2 text-muted-foreground shrink-0" aria-hidden="true" />
                  <span>{markdownCopied ? 'Markdown copied' : 'Copy Markdown'}</span>
                </button>
              )}
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => void handleCopyPrompt()}
              >
                <Copy className="h-3.5 w-3.5 mr-2 text-muted-foreground shrink-0" aria-hidden="true" />
                <span>{promptCopied ? 'Prompt copied' : 'Copy AI prompt'}</span>
              </button>
              {showCopyPermalink && (
                <button
                  type="button"
                  role="menuitem"
                  className={MENU_ITEM_CLASS}
                  onClick={() => void handleCopyPermalink()}
                >
                  {linkCopied ? (
                    <Check className="h-3.5 w-3.5 mr-2 text-emerald-700 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  ) : (
                    <LinkIcon className="h-3.5 w-3.5 mr-2 text-muted-foreground shrink-0" aria-hidden="true" />
                  )}
                  <span>{linkCopied ? 'Copied permalink' : 'Copy permalink'}</span>
                </button>
              )}
              <div className="my-1 h-px bg-border/60" role="separator" />

              {exportConfig && (
                <>
                  <div className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
                    Export Controls
                    {exportConfig.controlCount !== undefined && (
                      <span className="ml-1 font-mono font-normal">
                        ({exportConfig.controlCount}
                        {exportFilterLabel ? ` · ${exportFilterLabel}` : ''})
                      </span>
                    )}
                  </div>
                  {exportOfficialUrl ? (
                    <a
                      href={exportOfficialUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      role="menuitem"
                      className={MENU_ITEM_CLASS}
                    >
                      <Download className="h-3.5 w-3.5 mr-2 text-muted-foreground shrink-0" aria-hidden="true" />
                      <span>{getOfficialDownloadLabel(exportConfig.config.id, exportConfig.config)}</span>
                      <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground shrink-0" aria-hidden="true" />
                    </a>
                  ) : (
                    <>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM_CLASS}
                        disabled={isExporting}
                        onClick={() => void handleExport('csv')}
                      >
                        <FileSpreadsheet className="h-3.5 w-3.5 mr-2 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span>
                          {exportState.status === 'exporting' && exportState.format === 'csv'
                            ? 'Exporting CSV…'
                            : 'Export CSV'}
                        </span>
                        <span className="ml-auto text-[11px] text-muted-foreground">Sheets</span>
                      </button>
                      <button
                        type="button"
                        role="menuitem"
                        className={MENU_ITEM_CLASS}
                        disabled={isExporting}
                        onClick={() => void handleExport('json')}
                      >
                        <FileJson className="h-3.5 w-3.5 mr-2 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                        <span>
                          {exportState.status === 'exporting' && exportState.format === 'json'
                            ? 'Exporting JSON…'
                            : 'Export JSON'}
                        </span>
                        <span className="ml-auto text-[11px] text-muted-foreground">API / GRC</span>
                      </button>
                      {exportState.status === 'error' && (
                        <div className="px-2 py-1.5 text-[11px] text-destructive" role="alert">
                          {exportState.message}
                        </div>
                      )}
                    </>
                  )}
                  <div className="my-1 h-px bg-border/60" role="separator" />
                </>
              )}

              <div className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
                Open in AI
              </div>
              {AI_DESTINATIONS.map(({ name, url }) => (
                <a
                  key={name}
                  href={url + encodedPrompt}
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  className={MENU_ITEM_CLASS}
                >
                  <span>Open in {name}</span>
                  <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground shrink-0" aria-hidden="true" />
                </a>
              ))}
              <div className="my-1 h-px bg-border/60" role="separator" />
              <button
                type="button"
                role="menuitem"
                className={MENU_ITEM_CLASS}
                onClick={() => {
                  setMenuOpen(false);
                  setAgentOpen(true);
                }}
              >
                <Bot className="h-3.5 w-3.5 mr-2 text-primary shrink-0" aria-hidden="true" />
                <span>Connect agent / MCP…</span>
              </button>
              {showAgentApiLink && (
                <a href="/agent-api" role="menuitem" className={MENU_ITEM_CLASS}>
                  <span>Agent API &amp; SKILL.md</span>
                  <ExternalLink className="h-3 w-3 ml-auto text-muted-foreground shrink-0" aria-hidden="true" />
                </a>
              )}
            </div>
          )}
        </div>

        {showVoice && (
          <button
            type="button"
            className={ACTION_BUTTON_CLASS}
            data-ai-chat-trigger=""
            data-ai-tab="voice"
            data-ai-framework-id={frameworkId}
            data-ai-control-slug={controlSlug}
            data-ai-control-title={controlTitle}
          >
            <Mic className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
            <span>Voice</span>
          </button>
        )}
      </div>

      {/* External Agent Setup Dialog — lazy-loaded on demand */}
      {agentOpen && (
        <React.Suspense fallback={null}>
          <LazyAgentDialog
            open={agentOpen}
            onOpenChange={setAgentOpen}
            markdownUrl={markdownUrl}
          />
        </React.Suspense>
      )}
    </>
  );
}
