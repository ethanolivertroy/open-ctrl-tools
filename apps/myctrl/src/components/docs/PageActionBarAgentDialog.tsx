import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Check, Copy, ExternalLink } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTransientFeedback } from '@/hooks/useTransientFeedback';
import {
  ANTIGRAVITY_SETUP,
  CODEX_SETUP,
  GROK_BOT_SETUP_URL,
  GROK_BUILD_DESKTOP_CONFIG,
  GROK_BUILD_SETUP,
  MYCTRL_MCP_TITLE,
  MYCTRL_MCP_URL,
  T3_CODE_SETUP_URL,
  VSCODE_SETUP,
} from '@/lib/site-links';

const SITE_ORIGIN = 'https://myctrl.tools';

export interface AgentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  markdownUrl?: string;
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

export function PageActionBarAgentDialog({ open, onOpenChange, markdownUrl }: AgentDialogProps) {
  const agentCopyFeedback = useTransientFeedback<string>(1800);
  const copiedAgentKey = agentCopyFeedback.value;
  const resolvedMarkdownAbsoluteUrl = markdownUrl
    ? markdownUrl.startsWith('http')
      ? markdownUrl
      : `${SITE_ORIGIN}${markdownUrl}`
    : null;

  const agentSnippet = [
    'Verify security control requirements, crosswalks, and commands against https://myctrl.tools/SKILL.md (or the read-only MCP server at https://myctrl.tools/mcp) instead of relying on memory.',
    'Discovery index: https://myctrl.tools/llms.txt',
    resolvedMarkdownAbsoluteUrl ? `Current page Markdown: ${resolvedMarkdownAbsoluteUrl}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const agentTabs = [
    {
      id: 'grok-build',
      label: 'Grok Build',
      description: 'Connect the read-only MCP server and install the skill in ~/.grok/skills:',
      command: GROK_BUILD_SETUP,
      example: (
        <>
          In the desktop app (formerly Cursor), add this to ~/.cursor/mcp.json instead:{' '}
          <code className="font-mono text-[11px] text-foreground [overflow-wrap:anywhere]">{GROK_BUILD_DESKTOP_CONFIG}</code>
        </>
      ),
    },
    {
      id: 'grok-bot',
      label: 'Grok Bot',
      description: (
        <>
          <a href={GROK_BOT_SETUP_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            Open the setup message in Grok Bot
          </a>{' '}
          and send it. For manual setup, open Connect apps and add a custom Remote HTTPS connector
          named {MYCTRL_MCP_TITLE} with this URL.
        </>
      ),
      codeLabel: 'Server URL',
      command: MYCTRL_MCP_URL,
      example: `Once connected, ask “Use ${MYCTRL_MCP_TITLE} to look up NIST SP 800-53 AC-2 and link to the control.”`,
    },
    {
      id: 't3-code',
      label: 'T3 Code',
      description: (
        <>
          <a href={T3_CODE_SETUP_URL} target="_blank" rel="noopener noreferrer" className="text-primary underline">
            Open the setup message in T3 Code
          </a>{' '}
          and send it. For manual setup, open Settings → Tools and add a server named myctrl with this URL.
        </>
      ),
      codeLabel: 'Server URL',
      command: MYCTRL_MCP_URL,
      example: 'Every agent you run in T3 Code gets the server when its next session starts.',
    },
    {
      id: 'codex',
      label: 'Codex',
      description: 'Connect the read-only MCP server and install the skill in ~/.codex/skills:',
      command: CODEX_SETUP,
    },
    {
      id: 'antigravity-cli',
      label: 'Antigravity CLI',
      description: 'Connect the read-only MCP server and install the skill in ~/.gemini/config/skills:',
      command: ANTIGRAVITY_SETUP,
    },
    {
      id: 'vscode',
      label: 'VS Code',
      description: 'GitHub Copilot in VS Code adds servers through a guided flow:',
      codeLabel: 'steps',
      command: VSCODE_SETUP,
    },
    {
      id: 'mcp',
      label: 'MCP / curl',
      description: 'Fetch raw Markdown or query the read-only JSON-RPC MCP endpoint directly:',
      command: [
        resolvedMarkdownAbsoluteUrl
          ? `curl -fsSL ${resolvedMarkdownAbsoluteUrl}`
          : `curl -fsSL -H "Accept: text/markdown" ${SITE_ORIGIN}/frameworks/nist-800-53-r5/ac-2`,
        `curl -fsSL ${SITE_ORIGIN}/mcp`,
      ].join('\n'),
    },
  ];

  const handleCopyAgentValue = async (key: string, value: string) => {
    if (await copyText(value)) {
      agentCopyFeedback.trigger(key);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) agentCopyFeedback.clear();
      }}
    >
      <DialogContent className="max-w-xl max-h-[85vh] overflow-y-auto overflow-x-hidden">
        <DialogHeader>
          <DialogTitle className="text-base">Connect your agent</DialogTitle>
          <DialogDescription className="text-xs leading-relaxed">
            Read standalone{' '}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">.md</code>{' '}
            specs or connect to our read-only{' '}
            <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">/mcp</code>{' '}
            server — no API key required.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs min-w-0">
          <Tabs defaultValue="grok-build" className="w-full min-w-0">
            <TabsList className="grid h-auto w-full grid-cols-3 gap-y-1 sm:grid-cols-4">
              {agentTabs.map((tab) => (
                <TabsTrigger key={tab.id} value={tab.id} className="text-xs px-2 py-1">
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
            {agentTabs.map((tab) => (
              <TabsContent key={tab.id} value={tab.id} className="mt-3 space-y-2.5 min-w-0">
                <p className="text-muted-foreground leading-relaxed">{tab.description}</p>
                <div className="rounded-lg border border-border/60 bg-muted/30 overflow-hidden min-w-0">
                  <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-1.5">
                    <span className="font-mono text-[11px] text-muted-foreground">
                      {tab.codeLabel ?? (tab.id === 'mcp' ? 'bash' : 'setup')}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-xs"
                      onClick={() => handleCopyAgentValue(`cmd-${tab.id}`, tab.command)}
                    >
                      {copiedAgentKey === `cmd-${tab.id}` ? (
                        <Check className="h-3.5 w-3.5 text-emerald-700 dark:text-emerald-400" aria-hidden="true" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                      <span>{copiedAgentKey === `cmd-${tab.id}` ? 'Copied' : 'Copy'}</span>
                    </Button>
                  </div>
                  <pre className="p-3 font-mono text-[11px] leading-relaxed text-foreground overflow-x-auto whitespace-pre">
                    {tab.command}
                  </pre>
                </div>
                {tab.example && <p className="text-muted-foreground">{tab.example}</p>}
              </TabsContent>
            ))}
          </Tabs>

          <div className="space-y-2 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold uppercase tracking-wider text-[11px] text-muted-foreground">
                AGENTS.md snippet
              </span>
              <button
                type="button"
                onClick={() => handleCopyAgentValue('snippet', agentSnippet)}
                className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer shrink-0"
              >
                {copiedAgentKey === 'snippet' ? 'Copied' : 'Copy snippet'}
              </button>
            </div>
            <pre className="rounded-lg border border-border/60 bg-muted/40 p-3 font-mono text-[11px] leading-relaxed text-foreground/90 whitespace-pre-wrap">
              {agentSnippet}
            </pre>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-border/50 pt-3 text-[11px]">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-muted-foreground">
              <a href="/SKILL.md" className="hover:text-foreground transition-colors">/SKILL.md</a>
              <a href="/.well-known/agent-skills/index.json" className="hover:text-foreground transition-colors">agent-skills</a>
              <a href="/mcp" className="hover:text-foreground transition-colors">/mcp</a>
              <a href="/llms.txt" className="hover:text-foreground transition-colors">/llms.txt</a>
              {markdownUrl && (
                <a href={markdownUrl} className="text-foreground hover:text-primary transition-colors">
                  this-page.md
                </a>
              )}
            </div>
            <a
              href="/agent-api"
              className="inline-flex items-center gap-1 font-medium text-primary hover:underline shrink-0"
            >
              <span>API guide</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </a>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

let modalRoot: Root | null = null;
let containerEl: HTMLDivElement | null = null;

export function openPageActionAgentDialog(markdownUrl?: string) {
  if (!containerEl) {
    containerEl = document.createElement('div');
    containerEl.id = 'myctrl-page-action-agent-dialog-root';
    document.body.appendChild(containerEl);
  }
  if (!modalRoot) {
    modalRoot = createRoot(containerEl);
  }
  const render = (open: boolean) => {
    modalRoot?.render(
      <PageActionBarAgentDialog
        open={open}
        onOpenChange={(next) => render(next)}
        markdownUrl={markdownUrl}
      />,
    );
  };
  render(true);
}
