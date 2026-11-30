import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import {
  getAllAgentConversations,
  clearAllAgentConversations,
  exportAgentConversationsAsMarkdown,
} from '@/lib/storage/agent-store';

export function GrcLankerSection() {
  const [conversationCount, setConversationCount] = useState(0);
  const [isExporting, setIsExporting] = useState(false);
  const [isClearing, setIsClearing] = useState(false);

  useEffect(() => {
    getAllAgentConversations().then(c => setConversationCount(c.length));
  }, []);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const md = await exportAgentConversationsAsMarkdown();
      const blob = new Blob([md], { type: 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `grclanker-conversations-${new Date().toISOString().slice(0, 10)}.md`;
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsExporting(false);
    }
  };

  const handleClear = async () => {
    if (!confirm('Delete all saved GRCLanker conversations? This cannot be undone.')) return;
    setIsClearing(true);
    try {
      await clearAllAgentConversations();
      setConversationCount(0);
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <section id="grc-agent" className="space-y-4">
      <h2 className="text-xl font-semibold flex items-center gap-2">
        <span className="text-primary">{'>'}</span> GRCLanker
      </h2>
      <p className="text-sm text-muted-foreground">
        Conversations saved by the earlier gap-analysis sidebar. Export or clear them here.
      </p>

      {/* Conversation data */}
      <div className="p-3 rounded-lg border border-border bg-muted/30 space-y-3">
        <p className="text-xs font-medium text-muted-foreground">
          Saved conversations: {conversationCount}
        </p>
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="outline"
            onClick={handleExport}
            disabled={conversationCount === 0 || isExporting}
            className="text-xs"
          >
            {isExporting ? 'Exporting...' : 'Export as Markdown'}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleClear}
            disabled={conversationCount === 0 || isClearing}
            className="text-xs text-destructive hover:text-destructive"
          >
            {isClearing ? 'Clearing...' : 'Clear All'}
          </Button>
        </div>
      </div>
    </section>
  );
}
