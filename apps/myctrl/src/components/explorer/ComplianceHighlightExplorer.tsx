import * as React from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  Popover,
  PopoverContent,
  createPopoverController,
} from '@/components/ui/popover';
import {
  TokenInput,
  TokenInputEditor,
  TokenInputToken,
  TokenInputTokenRemove,
  createTokenInputController,
  type Token,
  type TokenInputValue,
  type TokenInputValueChangeDetails,
} from '@/components/ui/token-input';
import {
  TriggerMenu,
  TriggerMenuContent,
  TriggerMenuEmpty,
  TriggerMenuGroup,
  TriggerMenuGroupLabel,
  TriggerMenuItem,
  TriggerMenuItemIcon,
  TriggerMenuList,
  type TriggerDefinition,
  type TriggerMenuContentState,
  type TriggerMenuDataGroup,
  type TriggerMenuDataItem,
} from '@/components/ui/trigger-menu';
import { Toolbar, ToolbarButton } from '@/components/ui/toolbar';
import { getFedRamp20xExplorerIndex } from '@/lib/compliance-explorer/fedramp-20x-index';
import {
  SLASH_COMMANDS,
  autoTokenizeValue,
  createEntityToken,
  findAutoTokenMatches,
  findTopicMatches,
  parseComposerValue,
  resolveEntityFromToken,
} from '@/lib/compliance-explorer/matcher';
import {
  EXAMPLE_PROMPTS,
  buildDeterministicBrief,
  getRelatedEntitySuggestions,
} from '@/lib/compliance-explorer/brief-builder';
import type {
  DeterministicBrief,
  ExplorerCommandId,
  ExplorerEntity,
  FedRamp20xExplorerIndex,
} from '@/lib/compliance-explorer/types';
import { getAccentStyle } from './accent-styles';
import { EntityPreviewStage } from './EntityPreviewStage';
import { DeterministicBriefCard } from './DeterministicBriefCard';
import {
  ArrowLeftRight,
  ArrowUp,
  ArrowUpRight,
  AtSign,
  BookOpen,
  FileText,
  GitBranch,
  RotateCcw,
  Shield,
  Slash,
  Sparkles,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import { cn } from '@/lib/utils';

interface ComplianceHighlightExplorerProps {
  variant?: 'full' | 'embedded';
  initialPromptIndex?: number;
}

interface TopicRectBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface TokenPopoverPayload {
  tokenId: string;
  entity: ExplorerEntity;
}

interface PendingAutoToken {
  entityId: string;
  start: number;
  end: number;
  trailingChar: string;
}

interface SubmittedBriefState {
  brief: DeterministicBrief;
  primaryEntity?: ExplorerEntity;
}

function CommandIcon({ command }: { command: ExplorerCommandId }) {
  switch (command) {
    case 'compare':
      return <ArrowLeftRight className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'requirements':
      return <FileText className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'evidence':
      return <Terminal className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'crosswalk':
      return <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />;
    case 'glossary':
      return <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />;
  }
}

function findOffsetAt(
  chunks: Array<{ node: Text; text: string }>,
  targetOffset: number,
): { node: Text; offset: number } | null {
  let cursor = 0;
  for (const chunk of chunks) {
    const end = cursor + chunk.text.length;
    if (targetOffset <= end) {
      return {
        node: chunk.node,
        offset: Math.max(0, targetOffset - cursor),
      };
    }
    cursor = end;
  }
  const last = chunks[chunks.length - 1];
  return last ? { node: last.node, offset: last.text.length } : null;
}

function findFirstAutoMatchInValue(
  value: TokenInputValue,
  index: FedRamp20xExplorerIndex,
  suppressed: ReadonlySet<string>,
): PendingAutoToken | null {
  let offset = 0;
  for (const segment of value) {
    if (typeof segment !== 'string') {
      offset += 1;
      continue;
    }
    const matches = findAutoTokenMatches(segment, index, {
      suppressed,
      includeTrailingEnd: false,
    });
    if (matches.length > 0) {
      const first = matches[0];
      const trailingChar = segment[first.end] || '';
      if (trailingChar) {
        return {
          entityId: first.entityId,
          start: offset + first.start,
          end: offset + first.end + 1,
          trailingChar,
        };
      }
    }
    offset += segment.length;
  }
  return null;
}

export function ComplianceHighlightExplorer({
  variant = 'full',
  initialPromptIndex,
}: ComplianceHighlightExplorerProps) {
  const index = React.useMemo(() => getFedRamp20xExplorerIndex(), []);

  const [value, setValue] = React.useState<TokenInputValue>(() => {
    if (
      typeof initialPromptIndex === 'number' &&
      EXAMPLE_PROMPTS[initialPromptIndex]
    ) {
      return EXAMPLE_PROMPTS[initialPromptIndex].createValue(index);
    }
    return [];
  });
  const [submittedBrief, setSubmittedBrief] = React.useState<SubmittedBriefState | null>(null);
  const [underlineBoxes, setUnderlineBoxes] = React.useState<TopicRectBox[]>([]);

  const composerRef = React.useRef<HTMLDivElement | null>(null);
  const overlayRef = React.useRef<HTMLDivElement | null>(null);
  const suppressedRef = React.useRef<Set<string>>(new Set());
  const pendingAutoTokenRef = React.useRef<PendingAutoToken | null>(null);

  const tokenController = React.useMemo(() => createTokenInputController(), []);
  const popoverController = React.useMemo(
    () => createPopoverController<TokenPopoverPayload>(),
    [],
  );

  const parsed = React.useMemo(
    () => parseComposerValue(value, index),
    [index, value],
  );

  const slashItems = React.useMemo<TriggerMenuDataItem<string>[]>(
    () =>
      SLASH_COMMANDS.map((cmd) => ({
        value: cmd.id,
        label: cmd.label,
        keywords: [cmd.hint, cmd.description],
      })),
    [],
  );

  const entityGroups = React.useMemo<TriggerMenuDataGroup<string>[]>(() => {
    const procItems: TriggerMenuDataItem<string>[] = index.processes.map((proc) => ({
      value: proc.id,
      label: proc.code,
      keywords: [proc.title, proc.subtitle, `FRR-${proc.code}`],
    }));

    const familyItems: TriggerMenuDataItem<string>[] = index.families.map((fam) => ({
      value: fam.id,
      label: fam.code,
      keywords: [fam.title, fam.subtitle],
    }));

    const ksiItems: TriggerMenuDataItem<string>[] = index.ksis.map((ksi) => ({
      value: ksi.id,
      label: ksi.code,
      keywords: [
        ksi.title,
        ksi.familyName,
        ...(ksi.fka ? [ksi.fka] : []),
        ...ksi.relatedControls,
      ],
    }));

    return [
      { type: 'group', label: 'FRMR Processes (11)', items: procItems },
      { type: 'group', label: 'KSI Families (10)', items: familyItems },
      { type: 'group', label: 'FedRAMP 20x KSIs (46)', items: ksiItems },
    ];
  }, [index]);

  const triggers = React.useMemo<TriggerDefinition<string>[]>(
    () => [
      {
        char: '/',
        boundary: 'word',
        type: 'command',
        items: slashItems,
        filter: 'contains',
        insert: (item) => ({
          type: 'command',
          value: String(item.value),
          label: item.label,
        }),
      },
      {
        char: '@',
        boundary: 'word',
        spaces: 2,
        type: 'entity',
        items: entityGroups,
        filter: 'contains',
        insert: (item) => {
          const entity = index.byId.get(String(item.value));
          return {
            type: 'entity',
            value: String(item.value),
            label: entity ? entity.code : item.label,
            data: entity
              ? { kind: entity.kind, accent: entity.accent, title: entity.title }
              : undefined,
          };
        },
      },
    ],
    [entityGroups, index, slashItems],
  );

  // Commit deferred auto-tokenization right after controlled value renders
  React.useEffect(() => {
    const pending = pendingAutoTokenRef.current;
    if (!pending) return;
    pendingAutoTokenRef.current = null;

    const entity = index.byId.get(pending.entityId);
    if (!entity) return;

    tokenController.insert(
      [createEntityToken(entity), pending.trailingChar],
      { at: { start: pending.start, end: pending.end }, reason: 'imperative' },
    );
  }, [index, tokenController, value]);

  // Measure pixel positions of matched topics/glossary terms inside TokenInputEditor
  const measureUnderlines = React.useCallback(() => {
    if (typeof document === 'undefined') return;
    const composerEl = composerRef.current;
    if (!composerEl) {
      setUnderlineBoxes([]);
      return;
    }

    const editorEl = composerEl.querySelector('[data-slot="token-input-editor"]') as HTMLElement | null;
    if (!editorEl) {
      setUnderlineBoxes([]);
      return;
    }

    // Defer measuring until @ui-sdk/react's <Tokens> portal has mounted non-zero chip widths
    // into every token host so text runs are not measured before chips claim layout width.
    const tokenHosts = editorEl.querySelectorAll('[data-slot="token-input-host"], [data-token-id]');
    for (let i = 0; i < tokenHosts.length; i++) {
      if (tokenHosts[i].getBoundingClientRect().width === 0) {
        return;
      }
    }

    type TextRun = Array<{ node: Text; text: string }>;
    const runs: TextRun[] = [];
    let currentRun: TextRun = [];

    const flushRun = () => {
      if (currentRun.length > 0) {
        runs.push(currentRun);
        currentRun = [];
      }
    };

    const visit = (node: Node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent || '';
        if (text.length > 0) {
          currentRun.push({ node: node as Text, text });
        }
        return;
      }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as Element;
      if (el.getAttribute('data-slot') === 'token-input-host' || el.hasAttribute('data-token-id')) {
        flushRun();
        return;
      }
      if (el.tagName === 'BR') {
        flushRun();
        return;
      }
      const isBlock = el !== editorEl && (el.tagName === 'DIV' || el.tagName === 'P');
      if (isBlock) flushRun();
      for (let i = 0; i < el.childNodes.length; i++) {
        visit(el.childNodes[i]);
      }
      if (isBlock) flushRun();
    };

    visit(editorEl);
    flushRun();

    const originRect = (overlayRef.current ?? composerEl).getBoundingClientRect();
    const boxes: TopicRectBox[] = [];

    for (const run of runs) {
      const runText = run.map((chunk) => chunk.text).join('');
      const topicMatches = findTopicMatches(runText, index);
      if (topicMatches.length === 0) continue;

      for (const match of topicMatches) {
        const startPos = findOffsetAt(run, match.start);
        const endPos = findOffsetAt(run, match.end);
        if (!startPos || !endPos) continue;

        try {
          const range = document.createRange();
          range.setStart(startPos.node, startPos.offset);
          range.setEnd(endPos.node, endPos.offset);
          const rects = range.getClientRects();
          for (let i = 0; i < rects.length; i++) {
            const rect = rects[i];
            if (rect.width < 6 || rect.height <= 0) continue;
            boxes.push({
              left: rect.left - originRect.left,
              top: rect.top - originRect.top,
              width: rect.width,
              height: rect.height,
            });
          }
        } catch {
          // Ignore transient DOM range errors during concurrent edits.
        }
      }
    }

    setUnderlineBoxes((prev) => {
      if (
        prev.length === boxes.length &&
        prev.every((box, i) => {
          const next = boxes[i];
          return (
            Math.abs(box.left - next.left) < 0.5 &&
            Math.abs(box.top - next.top) < 0.5 &&
            Math.abs(box.width - next.width) < 0.5 &&
            Math.abs(box.height - next.height) < 0.5
          );
        })
      ) {
        return prev;
      }
      return boxes;
    });
  }, [index]);

  React.useLayoutEffect(() => {
    measureUnderlines();
    if (typeof window === 'undefined') return;
    const raf = window.requestAnimationFrame(() => measureUnderlines());
    return () => window.cancelAnimationFrame(raf);
  }, [measureUnderlines, value]);

  React.useEffect(() => {
    if (typeof window === 'undefined') return;
    const composerEl = composerRef.current;
    if (!composerEl) return;

    let cancelled = false;
    let rafId: number | null = null;
    const scheduleMeasure = () => {
      if (cancelled || rafId !== null) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = null;
        if (!cancelled) measureUnderlines();
      });
    };

    const editorEl = composerEl.querySelector('[data-slot="token-input-editor"]');
    const resizeObserver =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(scheduleMeasure)
        : null;
    resizeObserver?.observe(composerEl);
    if (editorEl) {
      resizeObserver?.observe(editorEl);
      editorEl.addEventListener('scroll', scheduleMeasure, { passive: true });
    }

    const mutationObserver =
      editorEl && typeof MutationObserver !== 'undefined'
        ? new MutationObserver(scheduleMeasure)
        : null;
    if (editorEl && mutationObserver) {
      mutationObserver.observe(editorEl, {
        childList: true,
        subtree: true,
        characterData: true,
      });
    }

    window.addEventListener('resize', scheduleMeasure);
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(scheduleMeasure);
    }

    return () => {
      cancelled = true;
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
      }
      mutationObserver?.disconnect();
      resizeObserver?.disconnect();
      if (editorEl) {
        editorEl.removeEventListener('scroll', scheduleMeasure);
      }
      window.removeEventListener('resize', scheduleMeasure);
    };
  }, [measureUnderlines]);

  const handleValueChange = React.useCallback(
    (nextValue: TokenInputValue, details: TokenInputValueChangeDetails) => {
      if (nextValue.length === 0) {
        suppressedRef.current.clear();
        setSubmittedBrief(null);
      }

      if (details.removed.length > 0) {
        for (const removed of details.removed) {
          suppressedRef.current.add(removed.label.toLowerCase());
          suppressedRef.current.add(removed.value.toLowerCase());
        }
      }

      if (details.reason === 'paste') {
        const tokenized = autoTokenizeValue(nextValue, index, {
          suppressed: suppressedRef.current,
          includeTrailingEnd: true,
        });
        setValue(tokenized.value);
        return;
      }

      if (details.reason === 'input-change') {
        const pending = findFirstAutoMatchInValue(nextValue, index, suppressedRef.current);
        if (pending) {
          pendingAutoTokenRef.current = pending;
        }
      }

      setValue(nextValue);
    },
    [index],
  );

  const handleSubmit = React.useCallback(
    (submitValue?: TokenInputValue) => {
      const rawValue = submitValue ?? value;
      const tokenized = autoTokenizeValue(rawValue, index, {
        suppressed: suppressedRef.current,
        includeTrailingEnd: true,
      });
      const targetValue = tokenized.value;
      if (tokenized.changed) {
        pendingAutoTokenRef.current = null;
        setValue(targetValue);
      }
      const targetParsed = parseComposerValue(targetValue, index);
      if (!targetParsed.hasContent) return;
      popoverController.close();
      setSubmittedBrief({
        brief: buildDeterministicBrief(targetParsed, index),
        primaryEntity: targetParsed.entities[0],
      });
    },
    [index, popoverController, value],
  );

  const applyPrompt = React.useCallback(
    (nextValue: TokenInputValue, autoSubmit = false) => {
      suppressedRef.current.clear();
      pendingAutoTokenRef.current = null;
      popoverController.close();
      setValue(nextValue);
      if (autoSubmit) {
        const targetParsed = parseComposerValue(nextValue, index);
        setSubmittedBrief({
          brief: buildDeterministicBrief(targetParsed, index),
          primaryEntity: targetParsed.entities[0],
        });
      } else {
        setSubmittedBrief(null);
      }
      tokenController.focus({ at: 'end' });
    },
    [index, popoverController, tokenController],
  );

  const insertEntity = React.useCallback(
    (entity: ExplorerEntity) => {
      suppressedRef.current.delete(entity.code.toLowerCase());
      suppressedRef.current.delete(entity.id.toLowerCase());
      if (parsed.entityIds.includes(entity.id)) {
        tokenController.focus({ at: 'end' });
        return;
      }
      tokenController.insert(createEntityToken(entity), { at: 'end', reason: 'imperative' });
      tokenController.focus({ at: 'end' });
    },
    [parsed.entityIds, tokenController],
  );

  const handleClear = React.useCallback(() => {
    suppressedRef.current.clear();
    pendingAutoTokenRef.current = null;
    popoverController.close();
    setSubmittedBrief(null);
    setValue([]);
    tokenController.focus({ at: 'start' });
  }, [popoverController, tokenController]);

  const renderToken = React.useCallback(
    (token: Token) => {
      if (token.type === 'command') {
        return (
          <TokenInputToken className="border-primary/40 bg-primary/15 px-2 py-0.5 font-mono text-xs font-semibold text-primary">
            <span>/{token.label}</span>
            <TokenInputTokenRemove aria-label={`Remove /${token.label}`}>
              <X className="h-3 w-3" />
            </TokenInputTokenRemove>
          </TokenInputToken>
        );
      }

      const entity = resolveEntityFromToken(token, index);
      const accent = getAccentStyle(entity?.accent ?? 'blue');

      return (
        <TokenInputToken
          className={cn('cursor-pointer px-2 py-0.5 font-mono text-xs font-semibold', accent.pill)}
          onClick={(event: React.MouseEvent<HTMLSpanElement>) => {
            if (!entity || !token.id) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('[data-slot="token-input-token-remove"]')) return;
            event.preventDefault();
            popoverController.open({
              payload: { tokenId: token.id, entity },
              anchor: event.currentTarget,
            });
          }}
          title={entity ? `${entity.title} — click to inspect or swap` : token.label}
        >
          <Shield className="h-3 w-3 shrink-0 opacity-85" aria-hidden="true" />
          <span>{token.label}</span>
          <TokenInputTokenRemove aria-label={`Remove ${token.label}`}>
            <X className="h-3 w-3" />
          </TokenInputTokenRemove>
        </TokenInputToken>
      );
    },
    [index, popoverController],
  );

  const renderTriggerMenuList = React.useCallback(
    (state: TriggerMenuContentState) => {
      if (state.trigger === '/') {
        return state.items.map((entry) => {
          if (typeof entry === 'string' || ('type' in entry && entry.type !== undefined)) {
            return null;
          }
          const cmd = SLASH_COMMANDS.find((c) => c.id === entry.value);
          return (
            <TriggerMenuItem
              key={String(entry.value)}
              value={String(entry.value)}
              label={entry.label}
              keywords={entry.keywords}
            >
              <TriggerMenuItemIcon>
                {cmd ? <CommandIcon command={cmd.id} /> : <Slash className="h-3.5 w-3.5" />}
              </TriggerMenuItemIcon>
              <div className="flex min-w-0 flex-1 items-baseline justify-between gap-2">
                <span className="font-mono text-xs font-semibold text-foreground">
                  /{entry.label}
                </span>
                {cmd && (
                  <span className="truncate text-xs text-muted-foreground">{cmd.hint}</span>
                )}
              </div>
            </TriggerMenuItem>
          );
        });
      }

      return state.items.map((entry, idx) => {
        if (typeof entry === 'object' && 'type' in entry && entry.type === 'group') {
          return (
            <TriggerMenuGroup key={entry.label ?? `group-${idx}`}>
              {entry.label && <TriggerMenuGroupLabel>{entry.label}</TriggerMenuGroupLabel>}
              {entry.items.map((child) => {
                if (typeof child === 'string') return null;
                const entity = index.byId.get(String(child.value));
                const accent = getAccentStyle(entity?.accent ?? 'blue');
                return (
                  <TriggerMenuItem
                    key={String(child.value)}
                    value={String(child.value)}
                    label={child.label}
                    keywords={child.keywords}
                  >
                    <span
                      className={cn(
                        'inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                        accent.badge,
                      )}
                    >
                      {child.label}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {entity?.title ?? ''}
                    </span>
                  </TriggerMenuItem>
                );
              })}
            </TriggerMenuGroup>
          );
        }
        return null;
      });
    },
    [index],
  );

  const isEmpty = !parsed.hasContent;
  const showCompareHint = parsed.command === 'compare' && parsed.entities.length < 2;
  const showStage =
    parsed.entities.length > 0 ||
    parsed.glossaryTerms.length > 0 ||
    parsed.topics.length > 0;

  return (
    <div className={cn('space-y-5', variant === 'embedded' && 'rounded-xl border border-border/70 bg-card/40 p-4 sm:p-5')}>
      {variant === 'embedded' && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-primary" aria-hidden="true" />
              <h2 className="text-sm font-semibold text-foreground">
                Interactive FedRAMP 20x Explorer
              </h2>
              <Badge variant="outline" className="font-mono text-[10px]">
                $0 local preview
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Type a KSI ID (e.g. <code className="font-mono text-foreground">KSI-IAM-APM</code>), FRMR process (<code className="font-mono text-foreground">VDR</code>, <code className="font-mono text-foreground">PVA</code>), <kbd className="font-mono">/</kbd> command, or <kbd className="font-mono">@</kbd> mention.
            </p>
          </div>
          <a
            href="/explore"
            className="inline-flex items-center gap-1 text-xs font-mono text-primary hover:underline"
          >
            <span>Open full explorer</span>
            <ArrowUpRight className="h-3.5 w-3.5" />
          </a>
        </div>
      )}

      {/* Composer Box */}
      <div className="space-y-2.5">
        <div
          ref={composerRef}
          className={cn(
            'relative flex items-end gap-2 rounded-2xl border border-border bg-card shadow-sm transition-all',
            'focus-within:border-primary/70 focus-within:ring-2 focus-within:ring-primary/15',
          )}
        >
          {/* Floating topic underline/tint layer behind the editor text */}
          <div ref={overlayRef} className="explorer-topic-underlines" aria-hidden="true">
            {underlineBoxes.map((box, idx) => (
              <React.Fragment key={idx}>
                <span
                  className="explorer-topic-underline-tint"
                  style={{
                    left: box.left - 1,
                    top: box.top,
                    width: box.width + 2,
                    height: box.height,
                  }}
                />
                <span
                  className="explorer-topic-underline-bar"
                  style={{
                    left: box.left,
                    top: box.top + box.height - 2,
                    width: box.width,
                  }}
                />
              </React.Fragment>
            ))}
          </div>

          <div className="relative z-10 min-w-0 flex-1">
            <TokenInput
              value={value}
              onValueChange={handleValueChange}
              onSubmit={(submitVal) => handleSubmit(submitVal)}
              controller={tokenController}
              tokenDeletion="revert"
              copy="label"
              renderToken={renderToken}
            >
              <TokenInputEditor
                aria-label="Explore FedRAMP 20x KSIs, FRMR requirements, and defined terms"
                placeholder="Ask about KSI-IAM-APM, VDR, persistent validation, or type /compare..."
                className="min-h-[56px] max-h-56 overflow-y-auto px-4 py-3.5 text-[15px] leading-6"
              />
              <TriggerMenu triggers={triggers} autoHighlight>
                <TriggerMenuContent sideOffset={8}>
                  <TriggerMenuEmpty>No matching FedRAMP 20x control or command</TriggerMenuEmpty>
                  <TriggerMenuList>{renderTriggerMenuList}</TriggerMenuList>
                </TriggerMenuContent>
              </TriggerMenu>
            </TokenInput>
          </div>

          <div className="relative z-10 flex items-center gap-1.5 pb-2.5 pr-2.5 shrink-0">
            {!isEmpty && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleClear}
                aria-label="Clear query"
                title="Clear"
                className="h-8 w-8 rounded-full text-muted-foreground hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </Button>
            )}
            <Button
              type="button"
              size="icon"
              disabled={isEmpty}
              onClick={() => handleSubmit()}
              aria-label="Generate local compliance brief"
              title="Generate instant local brief (Enter)"
              className="h-8 w-8 rounded-full shrink-0"
            >
              <ArrowUp className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Helpful contextual status or hint */}
        {showCompareHint ? (
          <p className="text-xs text-muted-foreground pl-1" role="status">
            {parsed.entities.length === 0
              ? 'Add two KSIs or FRMR processes to compare — type @ or e.g. KSI-IAM-APM vs KSI-IAM-JIT.'
              : 'Add one more KSI or FRMR process to compare side by side.'}
          </p>
        ) : null}

        {/* Empty-state example chips & keyboard tip */}
        {isEmpty && (
          <div className="space-y-2.5 pt-1">
            <Toolbar aria-label="Example FedRAMP 20x compliance queries" className="flex-wrap">
              {EXAMPLE_PROMPTS.map((example) => (
                <ToolbarButton
                  key={example.id}
                  type="button"
                  onClick={() => applyPrompt(example.createValue(index))}
                >
                  <span>{example.label}</span>
                </ToolbarButton>
              ))}
            </Toolbar>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground pl-0.5">
              <span className="inline-flex items-center gap-1">
                <Slash className="h-3 w-3 text-primary" />
                Type <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">/</kbd> for <code className="font-mono text-foreground">/compare</code>, <code className="font-mono text-foreground">/evidence</code>, <code className="font-mono text-foreground">/requirements</code>
              </span>
              <span className="inline-flex items-center gap-1">
                <AtSign className="h-3 w-3 text-primary" />
                Type <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10px]">@</kbd> to insert any of the 46 KSIs or 11 FRMR processes
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Token Inspector Popover */}
      <Popover controller={popoverController}>
        <PopoverContent<TokenPopoverPayload>
          side="bottom"
          align="start"
          sideOffset={8}
          className="w-80 space-y-3"
        >
          {(state) => {
            const payload = state.payload;
            if (!payload) return null;
            const { tokenId, entity } = payload;
            const accent = getAccentStyle(entity.accent);
            const related = getRelatedEntitySuggestions(entity, index, 3);

            return (
              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'inline-flex items-center rounded border px-1.5 py-0.5 font-mono text-[11px] font-semibold',
                        accent.badge,
                      )}
                    >
                      {entity.code}
                    </span>
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {entity.subtitle}
                    </span>
                  </div>
                  <h4 className="text-sm font-semibold text-foreground leading-snug">
                    {entity.title}
                  </h4>
                  <p className="text-xs text-muted-foreground line-clamp-3 leading-relaxed">
                    {entity.description}
                  </p>
                </div>

                {related.length > 0 && (
                  <div className="space-y-1.5 border-t border-border/60 pt-2">
                    <div className="text-[11px] font-medium text-muted-foreground">
                      Swap with related
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {related.map((alt) => (
                        <button
                          key={alt.id}
                          type="button"
                          onClick={() => {
                            const nextVal = value.map((seg) =>
                              typeof seg !== 'string' && seg.id === tokenId
                                ? createEntityToken(alt)
                                : seg,
                            );
                            setValue(nextVal);
                            popoverController.close();
                          }}
                          className="cursor-pointer rounded border border-border/70 bg-background px-2 py-0.5 font-mono text-[11px] text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                          title={alt.title}
                        >
                          {alt.code}
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2">
                  <a
                    href={entity.url}
                    className="inline-flex items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs font-medium text-foreground hover:border-primary/50 hover:text-primary transition-colors"
                  >
                    <span>Open page</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      suppressedRef.current.add(entity.code.toLowerCase());
                      suppressedRef.current.add(entity.id.toLowerCase());
                      const nextVal = value.map((seg) =>
                        typeof seg !== 'string' && seg.id === tokenId ? entity.code : seg,
                      );
                      setValue(nextVal);
                      popoverController.close();
                    }}
                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground hover:text-foreground transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Plain text</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      tokenController.removeToken(tokenId, { reason: 'remove-press' });
                      popoverController.close();
                    }}
                    className="ml-auto inline-flex cursor-pointer items-center gap-1 rounded-md border border-border/70 bg-background px-2 py-1 text-xs text-muted-foreground hover:border-destructive/50 hover:text-destructive transition-colors"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            );
          }}
        </PopoverContent>
      </Popover>

      {/* Submitted Deterministic Brief (with BYOK/Grok/Ollama/Clipboard handoff) */}
      {submittedBrief && (
        <DeterministicBriefCard
          brief={submittedBrief.brief}
          primaryEntity={submittedBrief.primaryEntity}
          onDismiss={() => setSubmittedBrief(null)}
        />
      )}

      {/* Live Reactive Bento Preview Stage */}
      {showStage && (
        <EntityPreviewStage
          parsed={parsed}
          index={index}
          onApplyPrompt={(nextVal) => applyPrompt(nextVal)}
          onInsertEntity={insertEntity}
        />
      )}
    </div>
  );
}
