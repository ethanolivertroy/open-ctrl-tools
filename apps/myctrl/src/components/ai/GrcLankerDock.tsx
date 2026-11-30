import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  consumePendingAIChatRequest,
  consumePendingAISettingsRequest,
  consumePendingAIToggleRequest,
  OPEN_AI_CHAT_EVENT,
  OPEN_AI_SETTINGS_EVENT,
  TOGGLE_AI_CHAT_EVENT,
  type OpenAIChatDetail,
} from '@/lib/ai-chat-events';
import { clipConversationHistory, type ConversationTurn } from '@/lib/ai/conversation';
import { FRAMEWORK_CONFIGS } from '@/data/framework-configs';
import type { AIContext } from '@/lib/ai-data-context';
import type { VoiceMode } from '@/lib/voice/protocol';
import { useAIProviderState } from './useAIProviderState';
import { useAITextGeneration } from './useAITextGeneration';
import { GrcLankerMarkdown } from './GrcLankerMarkdown';
import { ProviderVault } from './ProviderVault';
import { VoiceSessionView } from './VoiceSessionView';
import { FileText, MessageSquare, MessageSquarePlus, Mic, Send, Settings, Sparkles, X } from 'lucide-react';

interface GrcLankerDockProps {
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  initialSettingsOpen?: boolean;
}

const QUICK_PROMPTS = [
  'Explain this control and key audit evidence needed',
  'Suggest Terraform/cloud verification commands',
  'Summarize cross-framework equivalents',
];

interface DockPromptScope {
  frameworkId?: string;
  frameworkName?: string;
  controlId?: string;
  controlTitle?: string;
}

function buildDockSystemPrompt(scope?: DockPromptScope): string {
  const label = scope?.frameworkId
    ? `Framework: ${scope.frameworkName || scope.frameworkId}${scope.controlId ? `, Control: ${scope.controlId}` : ''}${scope.controlTitle ? ` (${scope.controlTitle})` : ''}.`
    : 'General myctrl.tools security compliance workspace.';

  return [
    'You are GRCLanker, a concise, authoritative security compliance engineering assistant.',
    label,
    'Provide accurate implementation guidance, audit evidence expectations, and verification commands without fluff.',
  ].join('\n');
}

export function GrcLankerDock({
  frameworkId,
  controlSlug,
  controlTitle,
  assessmentQuestions,
  initialSettingsOpen = false,
}: GrcLankerDockProps) {
  const [open, setOpen] = React.useState(false);
  const [isDesktop, setIsDesktop] = React.useState(false);
  const [activeTab, setActiveTab] = React.useState<'chat' | 'voice'>('chat');
  const [voiceMode, setVoiceMode] = React.useState<VoiceMode>('copilot');
  const [ctxOverride, setCtxOverride] = React.useState<OpenAIChatDetail | null>(null);
  const [messages, setMessages] = React.useState<ConversationTurn[]>([]);
  const [draft, setDraft] = React.useState('');
  const [pendingPrompt, setPendingPrompt] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(min-width: 1024px)');
    const sync = () => setIsDesktop(mq.matches);
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    if (open && isDesktop) {
      document.documentElement.setAttribute('data-ai-dock-open', 'true');
    } else {
      document.documentElement.removeAttribute('data-ai-dock-open');
    }
    return () => {
      document.documentElement.removeAttribute('data-ai-dock-open');
    };
  }, [open, isDesktop]);

  const [sheetBounds, setSheetBounds] = React.useState<React.CSSProperties>();
  React.useEffect(() => {
    const viewport = window.visualViewport;
    if (!open || isDesktop || !viewport) return;
    // iOS shrinks the visual viewport when typing while fixed containers keep their layout height.
    const fitKeyboard = () => {
      setSheetBounds({ maxHeight: viewport.height, top: viewport.offsetTop });
    };
    fitKeyboard();
    viewport.addEventListener('resize', fitKeyboard);
    viewport.addEventListener('scroll', fitKeyboard);
    return () => {
      viewport.removeEventListener('resize', fitKeyboard);
      viewport.removeEventListener('scroll', fitKeyboard);
      setSheetBounds(undefined);
    };
  }, [open, isDesktop]);

  const effectiveFrameworkId = ctxOverride?.frameworkId ?? frameworkId;
  const effectiveControlSlug = ctxOverride?.controlSlug ?? controlSlug;
  const effectiveControlTitle = ctxOverride?.controlTitle ?? controlTitle;
  const effectiveQuestions = ctxOverride?.assessmentQuestions ?? assessmentQuestions;

  const aiContext = React.useMemo<AIContext | undefined>(() => {
    if (!effectiveFrameworkId) return undefined;
    return {
      frameworkId: effectiveFrameworkId,
      controlId: effectiveControlSlug,
    };
  }, [effectiveControlSlug, effectiveFrameworkId]);

  const systemPrompt = React.useMemo(
    () =>
      buildDockSystemPrompt(
        effectiveFrameworkId
          ? {
              frameworkId: effectiveFrameworkId,
              frameworkName: FRAMEWORK_CONFIGS[effectiveFrameworkId]?.name || effectiveFrameworkId,
              controlId: effectiveControlSlug,
              controlTitle: effectiveControlTitle,
            }
          : undefined,
      ),
    [effectiveControlSlug, effectiveControlTitle, effectiveFrameworkId],
  );

  const {
    hasProvider,
    activeProvider,
    isVaultOpen,
    setIsVaultOpen,
    refreshProviderState,
  } = useAIProviderState({ initialHasProvider: null });

  const {
    streamStatus,
    response,
    error,
    stopStreaming,
    clearOutput,
    requestText,
  } = useAITextGeneration({
    activeProvider,
    systemPrompt,
    context: aiContext,
  });

  const applyChatDetail = React.useCallback(
    (detail: OpenAIChatDetail | undefined) => {
      setOpen(true);
      if (detail) {
        setCtxOverride(detail);
        if (detail.tab) {
          setActiveTab(detail.tab);
        } else if (detail.voiceMode) {
          setActiveTab('voice');
        }
        if (detail.voiceMode) {
          setVoiceMode(detail.voiceMode);
        }
        if (detail.newThread) {
          setMessages([]);
          clearOutput();
        }
        if (detail.prompt) {
          setActiveTab('chat');
          setPendingPrompt(detail.prompt);
        }
      }
    },
    [clearOutput],
  );

  const initialSettingsConsumedRef = React.useRef(false);
  const openRef = React.useRef(open);
  openRef.current = open;

  React.useEffect(() => {
    const pendingToggle = consumePendingAIToggleRequest();
    const pendingChat = consumePendingAIChatRequest();
    if (pendingToggle) {
      applyChatDetail(pendingChat && pendingChat !== true ? pendingChat : undefined);
    } else if (pendingChat !== undefined) {
      applyChatDetail(pendingChat === true ? undefined : pendingChat);
    }
    if (consumePendingAISettingsRequest() || (initialSettingsOpen && !initialSettingsConsumedRef.current)) {
      initialSettingsConsumedRef.current = true;
      setIsVaultOpen(true);
    }
  }, [applyChatDetail, initialSettingsOpen, setIsVaultOpen]);

  React.useEffect(() => {
    const onChat = (event: Event) => {
      const detail = (event as CustomEvent<OpenAIChatDetail | undefined>).detail;
      consumePendingAIChatRequest();
      applyChatDetail(detail);
    };
    const onToggle = (event: Event) => {
      const detail = (event as CustomEvent<OpenAIChatDetail | undefined>).detail;
      consumePendingAIToggleRequest();
      consumePendingAIChatRequest();
      if (openRef.current) {
        setOpen(false);
      } else {
        applyChatDetail(detail);
      }
    };
    const onSettings = () => {
      consumePendingAISettingsRequest();
      setIsVaultOpen(true);
    };
    document.addEventListener(OPEN_AI_CHAT_EVENT, onChat);
    document.addEventListener(TOGGLE_AI_CHAT_EVENT, onToggle);
    document.addEventListener(OPEN_AI_SETTINGS_EVENT, onSettings);
    return () => {
      document.removeEventListener(OPEN_AI_CHAT_EVENT, onChat);
      document.removeEventListener(TOGGLE_AI_CHAT_EVENT, onToggle);
      document.removeEventListener(OPEN_AI_SETTINGS_EVENT, onSettings);
    };
  }, [applyChatDetail, setIsVaultOpen]);

  const send = React.useCallback(
    async (prompt: string, options?: { clearDraftOnSend?: boolean }) => {
      const trimmed = prompt.trim();
      if (!trimmed || streamStatus === 'streaming') return;
      if (hasProvider === null) {
        // Still hydrating provider state from IndexedDB; queue prompt until hydration resolves.
        setPendingPrompt(trimmed);
        return;
      }
      if (!hasProvider) {
        setIsVaultOpen(true);
        return;
      }

      if (options?.clearDraftOnSend) {
        setDraft('');
      }
      const conversation = clipConversationHistory(messages);
      const full = await requestText(trimmed, { conversation });
      if (!full) return;
      setMessages((current) => [
        ...current,
        { role: 'user', content: trimmed },
        { role: 'assistant', content: full },
      ]);
    },
    [hasProvider, messages, requestText, setIsVaultOpen, streamStatus],
  );

  React.useEffect(() => {
    if (!pendingPrompt) return;
    // Wait for IndexedDB provider hydration and any active stream before dispatching.
    if (hasProvider === null || streamStatus === 'streaming') return;
    const next = pendingPrompt;
    setPendingPrompt(null);
    void send(next);
  }, [hasProvider, pendingPrompt, send, streamStatus]);

  const subtitle = effectiveControlTitle
    ? `${effectiveControlSlug ? `${effectiveControlSlug.toUpperCase()} · ` : ''}${effectiveControlTitle}`
    : effectiveFrameworkId
      ? FRAMEWORK_CONFIGS[effectiveFrameworkId]?.name || effectiveFrameworkId
      : 'Compliance Chat & Live Voice';

  const panelInner = (
    <Tabs
      value={activeTab}
      onValueChange={(v) => setActiveTab(v === 'voice' ? 'voice' : 'chat')}
      className="flex flex-col flex-1 min-h-0"
    >
      <div className="px-4 py-2 border-b border-border/60 shrink-0 bg-muted/20">
        <TabsList className="grid w-full grid-cols-2 h-12 sm:h-9">
          <TabsTrigger value="chat" className="min-h-11 text-xs gap-1.5 py-1 sm:min-h-0">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Chat</span>
          </TabsTrigger>
          <TabsTrigger value="voice" className="min-h-11 text-xs gap-1.5 py-1 sm:min-h-0">
            <Mic className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Voice</span>
          </TabsTrigger>
        </TabsList>
      </div>

      <TabsContent value="chat" className="mt-0 flex-1 flex flex-col min-h-0">
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4 scrollbar-thin">
          {hasProvider === false && (
            <div className="rounded-md border border-border bg-muted/40 p-3 text-xs text-muted-foreground flex items-center justify-between gap-2">
              <span>Connect an AI provider to start chatting.</span>
              <Button type="button" size="sm" variant="outline" onClick={() => setIsVaultOpen(true)}>
                Configure
              </Button>
            </div>
          )}

          {messages.map((message, index) => (
            <div
              key={`${message.role}-${index}`}
              className={`text-sm ${message.role === 'user' ? 'rounded-md bg-primary/10 px-3 py-2' : ''}`}
            >
              <div className="mb-1 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                {message.role === 'user' ? 'You' : 'GRCLanker'}
              </div>
              {message.role === 'assistant' ? (
                <GrcLankerMarkdown content={message.content} />
              ) : (
                <div className="text-[13px] leading-relaxed">{message.content}</div>
              )}
            </div>
          ))}

          {streamStatus === 'streaming' && (
            <div>
              <div className="mb-1 text-[11px] font-mono uppercase tracking-wider text-muted-foreground">
                GRCLanker
              </div>
              <GrcLankerMarkdown content={response || 'Thinking...'} />
              <button
                type="button"
                className="mt-2 text-xs text-muted-foreground hover:text-foreground"
                onClick={stopStreaming}
              >
                Stop generating
              </button>
            </div>
          )}

          {error && <p className="text-xs text-destructive">{error}</p>}

          {messages.length === 0 && streamStatus === 'idle' && (
            <div className="space-y-3 pt-2">
              <div className="flex flex-wrap gap-1.5">
                {QUICK_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="rounded-md border border-border/70 bg-card/50 px-2.5 py-1.5 text-left text-xs text-foreground/90 hover:border-primary/40 hover:bg-card transition-colors cursor-pointer"
                    onClick={() => void send(prompt)}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
              <p className="text-[11px] text-muted-foreground/80 leading-relaxed">
                Tip: toggle this pane anytime with{' '}
                <kbd className="rounded border border-border/70 bg-muted px-1 py-0.5 font-mono text-[10px]">
                  ⌘I
                </kbd>{' '}
                or{' '}
                <kbd className="rounded border border-border/70 bg-muted px-1 py-0.5 font-mono text-[10px]">
                  ⌘J
                </kbd>
              </p>
            </div>
          )}
        </div>

        {(effectiveControlTitle || effectiveFrameworkId) && (
          <div className="px-3 pt-2 border-t border-border/50 shrink-0">
            <div className="inline-flex items-center gap-1.5 rounded-md border border-border/70 bg-muted/40 px-2.5 py-1 text-xs text-muted-foreground max-w-full">
              <FileText className="h-3.5 w-3.5 text-primary/80 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {effectiveControlTitle
                  ? `${effectiveControlSlug ? `${effectiveControlSlug.toUpperCase()} · ` : ''}${effectiveControlTitle}`
                  : FRAMEWORK_CONFIGS[effectiveFrameworkId!]?.name || effectiveFrameworkId}
              </span>
            </div>
          </div>
        )}

        <form
          className={`flex items-end gap-2 p-3 shrink-0 ${
            effectiveControlTitle || effectiveFrameworkId ? '' : 'border-t border-border'
          }`}
          onSubmit={(event) => {
            event.preventDefault();
            void send(draft, { clearDraftOnSend: true });
          }}
        >
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="Ask a question about this page..."
            aria-label="Ask GRCLanker"
            className="min-h-[44px] w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 text-sm outline-none focus:ring-1 focus:ring-primary"
            rows={2}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                void send(draft, { clearDraftOnSend: true });
              }
            }}
          />
          <Button
            type="submit"
            size="sm"
            className="h-10 w-10 p-0 shrink-0"
            aria-label="Send message"
            disabled={streamStatus === 'streaming' || !draft.trim()}
          >
            <Send className="h-4 w-4" aria-hidden="true" />
          </Button>
        </form>
      </TabsContent>

      <TabsContent value="voice" className="mt-0 flex-1 flex flex-col min-h-0">
        <VoiceSessionView
          key={JSON.stringify([effectiveFrameworkId, effectiveControlSlug, voiceMode])}
          onOpenChat={() => setActiveTab('chat')}
          frameworkId={effectiveFrameworkId}
          controlSlug={effectiveControlSlug}
          controlTitle={effectiveControlTitle}
          assessmentQuestions={effectiveQuestions}
          requestedMode={voiceMode}
          onOpenSettings={() => setIsVaultOpen(true)}
        />
      </TabsContent>
    </Tabs>
  );

  return (
    <>
      {/* Desktop: Stripe-style fixed right push rail without backdrop */}
      {isDesktop && open && (
        <aside
          aria-label="Ask AI docked assistant"
          className="fixed top-0 right-0 bottom-0 z-40 w-[var(--ai-dock-width)] border-l border-border/70 bg-background flex flex-col shadow-xl"
        >
          <div className="px-4 py-3 border-b border-border/60 shrink-0 flex items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                <span>GRCLanker</span>
              </div>
              <p className="text-xs text-muted-foreground truncate mt-0.5">{subtitle}</p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              {activeTab === 'chat' && (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="h-7 w-7 p-0"
                  title="New chat thread"
                  aria-label="New chat thread"
                  onClick={() => {
                    setMessages([]);
                    clearOutput();
                  }}
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                title="Provider settings"
                aria-label="Provider settings"
                onClick={() => setIsVaultOpen(true)}
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="h-7 w-7 p-0"
                title="Close AI pane (⌘I)"
                aria-label="Close AI pane"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>
          </div>
          {panelInner}
        </aside>
      )}

      {/* Mobile / Tablet: slide-over sheet overlay */}
      {!isDesktop && (
        <Sheet side="right" open={open} onOpenChange={setOpen}>
          <SheetContent
            style={sheetBounds}
            side="right"
            showCloseButton={true}
            className="w-full sm:max-w-lg p-0 flex flex-col bg-background"
          >
            <SheetHeader className="px-4 py-3 border-b border-border shrink-0 pr-12">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <SheetTitle className="text-sm font-semibold flex items-center gap-1.5">
                    <Sparkles className="h-3.5 w-3.5 text-primary shrink-0" aria-hidden="true" />
                    <span>GRCLanker</span>
                  </SheetTitle>
                  <SheetDescription className="text-xs truncate">{subtitle}</SheetDescription>
                </div>
                <div className="flex items-center gap-1">
                  {activeTab === 'chat' && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="h-7 w-7 p-0"
                      title="New chat thread"
                      aria-label="New chat thread"
                      onClick={() => {
                        setMessages([]);
                        clearOutput();
                      }}
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 w-7 p-0"
                    title="Provider settings"
                    aria-label="Provider settings"
                    onClick={() => setIsVaultOpen(true)}
                  >
                    <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            </SheetHeader>
            {panelInner}
          </SheetContent>
        </Sheet>
      )}

      {isVaultOpen && (
        <ProviderVault
          isOpen={isVaultOpen}
          onClose={() => setIsVaultOpen(false)}
          onProvidersChanged={refreshProviderState}
        />
      )}
    </>
  );
}
