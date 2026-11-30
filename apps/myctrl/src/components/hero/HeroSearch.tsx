import { Mic, Search } from 'lucide-react';
import { requestOpenAIChat } from '@/lib/ai-chat-events';

export function HeroSearch() {
  return (
    <div className="hero-search flex min-w-0 items-center rounded-xl bg-card px-1.5 py-1">
      <button
        type="button"
        aria-haspopup="dialog"
        className="hero-action flex min-w-0 flex-1 items-center gap-3 px-3 text-left"
        onClick={() => document.dispatchEvent(new CustomEvent('open-search'))}
      >
        <Search className="size-[1.125rem] shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="text-[0.9375rem] font-medium">Search controls</span>
        <kbd aria-hidden="true" className="ml-auto hidden rounded border border-border/60 px-1.5 font-mono text-xs text-muted-foreground md:block">/</kbd>
      </button>
      <span aria-hidden="true" className="mx-1 h-5 w-px shrink-0 bg-border/70" />
      <button
        type="button"
        aria-label="Ask by voice"
        title="Ask by voice"
        className="hero-action inline-flex shrink-0 items-center justify-center gap-2 px-3 text-sm text-muted-foreground"
        onClick={() => requestOpenAIChat({ tab: 'voice', voiceMode: 'copilot' })}
      >
        <Mic className="size-[1.125rem]" aria-hidden="true" />
        <span className="hidden sm:inline">Voice</span>
      </button>
    </div>
  );
}
