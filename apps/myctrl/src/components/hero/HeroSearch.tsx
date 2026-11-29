import * as React from 'react';
import { requestOpenAIChat } from '@/lib/ai-chat-events';
import { Mic, Search } from 'lucide-react';

export function HeroSearch() {
  const openSearchPalette = () => {
    document.dispatchEvent(new CustomEvent('open-search'));
  };

  const openVoiceCopilot = () => {
    requestOpenAIChat({
      tab: 'voice',
      voiceMode: 'copilot',
    });
  };

  return (
    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full max-w-2xl">
      <button
        type="button"
        onClick={openSearchPalette}
        className="flex-1 flex items-center justify-between gap-3 px-4 py-3 rounded-lg bg-card border border-border/70 hover:border-foreground/35 text-left transition-colors group cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <Search className="w-4 h-4 text-muted-foreground shrink-0" aria-hidden="true" />
          <span className="text-sm text-muted-foreground group-hover:text-foreground transition-colors truncate">
            Search controls...
          </span>
        </div>
        <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-mono bg-muted/70 text-muted-foreground rounded border border-border/70 shrink-0">
          <span>⌘K</span>
        </kbd>
      </button>

      <button
        type="button"
        onClick={openVoiceCopilot}
        className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-border/70 bg-card hover:bg-muted text-foreground text-sm font-medium transition-colors cursor-pointer shrink-0"
        title="Talk to GRCLanker Voice (BYOK Realtime or Browser Speech)"
      >
        <Mic className="w-4 h-4 text-muted-foreground" aria-hidden="true" />
        <span>Ask Voice</span>
      </button>
    </div>
  );
}
