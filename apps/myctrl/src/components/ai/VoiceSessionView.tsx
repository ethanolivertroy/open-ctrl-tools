import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  getDefaultVoice,
  VOICE_PRESETS,
  type VoiceMode,
  type VoiceProviderId,
} from '@/lib/voice/protocol';
import {
  selectPreferredVoiceProvider,
  startVoiceSession,
} from '@/lib/voice/session-manager';
import type {
  ActiveVoiceTransport,
  VoiceConnectionState,
  VoiceTranscriptEntry,
} from '@/lib/voice/types';
import { isBrowserSpeechSupported } from '@/lib/voice/browser-speech';
import { getEnabledProviders } from '@/lib/storage/provider-store';
import { Mic, MicOff, PhoneOff, Radio, Send, Settings, Square } from 'lucide-react';

interface VoiceSessionViewProps {
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  requestedMode?: VoiceMode;
  onOpenSettings: () => void;
}

const STATE_LABEL: Record<VoiceConnectionState, string> = {
  idle: 'Ready',
  connecting: 'Connecting...',
  listening: 'Listening',
  thinking: 'Thinking / Calling Tools',
  speaking: 'Speaking',
  error: 'Error',
};

const PROVIDER_OPTIONS: { id: VoiceProviderId; label: string; badge: string }[] = [
  { id: 'openai', label: 'OpenAI Realtime', badge: 'WebRTC' },
  { id: 'grok', label: 'xAI Grok Voice', badge: 'WS PCM' },
  { id: 'gemini', label: 'Gemini Live', badge: 'WS Native' },
  { id: 'browser', label: 'Browser Speech', badge: 'Free' },
];

type VoiceSessionMachineState =
  | { phase: 'idle'; error: null }
  | { phase: 'connecting'; muted: boolean; error: null }
  | {
      phase: 'active';
      activity: 'listening' | 'thinking' | 'speaking';
      muted: boolean;
      activeTool: string | null;
      inputLevel: number;
      outputLevel: number;
      error: null;
    }
  | { phase: 'error'; error: string };

type VoiceSessionAction =
  | { type: 'start' }
  | { type: 'transport-state'; state: VoiceConnectionState }
  | { type: 'toggle-mute' }
  | { type: 'tool-activity'; toolName: string }
  | { type: 'input-level'; level: number }
  | { type: 'output-level'; level: number }
  | { type: 'error'; message: string }
  | { type: 'stop' };

function voiceSessionReducer(
  state: VoiceSessionMachineState,
  action: VoiceSessionAction,
): VoiceSessionMachineState {
  switch (action.type) {
    case 'start':
      return { phase: 'connecting', muted: false, error: null };
    case 'stop':
      return { phase: 'idle', error: null };
    case 'error':
      return { phase: 'error', error: action.message };
    case 'toggle-mute':
      if (state.phase === 'connecting') {
        return { ...state, muted: !state.muted };
      }
      if (state.phase === 'active') {
        return { ...state, muted: !state.muted };
      }
      return state;
    case 'transport-state': {
      if (action.state === 'idle') return { phase: 'idle', error: null };
      if (action.state === 'connecting') {
        return { phase: 'connecting', muted: state.phase === 'connecting' || state.phase === 'active' ? state.muted : false, error: null };
      }
      if (action.state === 'error') {
        return { phase: 'error', error: state.phase === 'error' ? state.error : 'Voice session encountered an error.' };
      }
      const muted = state.phase === 'connecting' || state.phase === 'active' ? state.muted : false;
      const inputLevel = state.phase === 'active' ? state.inputLevel : 0;
      const outputLevel = state.phase === 'active' ? state.outputLevel : 0;
      const activeTool = action.state === 'thinking' && state.phase === 'active' ? state.activeTool : null;
      return {
        phase: 'active',
        activity: action.state,
        muted,
        activeTool,
        inputLevel,
        outputLevel,
        error: null,
      };
    }
    case 'tool-activity':
      if (state.phase !== 'active') return state;
      return { ...state, activeTool: action.toolName };
    case 'input-level':
      if (state.phase !== 'active') return state;
      return { ...state, inputLevel: action.level };
    case 'output-level':
      if (state.phase !== 'active') return state;
      return { ...state, outputLevel: action.level };
  }
}

export function VoiceSessionView({
  frameworkId,
  controlSlug,
  controlTitle,
  assessmentQuestions,
  requestedMode,
  onOpenSettings,
}: VoiceSessionViewProps) {
  const [provider, setProvider] = React.useState<VoiceProviderId>('openai');
  const [configuredRealtime, setConfiguredRealtime] = React.useState<Set<VoiceProviderId>>(new Set());
  const [mode, setMode] = React.useState<VoiceMode>(requestedMode || 'copilot');
  const [voice, setVoice] = React.useState<string>('marin');
  const [session, dispatch] = React.useReducer(voiceSessionReducer, { phase: 'idle', error: null });
  const [transcripts, setTranscripts] = React.useState<VoiceTranscriptEntry[]>([]);
  const [textTurn, setTextTurn] = React.useState('');

  const transportRef = React.useRef<ActiveVoiceTransport | null>(null);
  // Set while a session is still connecting, so End (or unmount) can cancel it.
  const pendingStartRef = React.useRef<AbortController | null>(null);
  // Bumped whenever the current session is ended or replaced; callbacks from
  // an older session compare against it and stay quiet.
  const sessionIdRef = React.useRef(0);
  const mutedRef = React.useRef(false);
  const userSelectedProviderRef = React.useRef(false);
  const scrollRef = React.useRef<HTMLDivElement | null>(null);

  const connState: VoiceConnectionState =
    session.phase === 'active' ? session.activity : session.phase;
  const muted = session.phase === 'connecting' || session.phase === 'active' ? session.muted : false;
  const inputLevel = session.phase === 'active' ? session.inputLevel : 0;
  const outputLevel = session.phase === 'active' ? session.outputLevel : 0;
  const activeTool = session.phase === 'active' ? session.activeTool : null;
  const error = session.phase === 'error' ? session.error : null;

  React.useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  React.useEffect(() => {
    if (requestedMode) {
      setMode(requestedMode);
    }
  }, [requestedMode]);

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      const [preferred, enabled] = await Promise.all([
        selectPreferredVoiceProvider(),
        getEnabledProviders(),
      ]);
      if (!alive) return;
      const set = new Set<VoiceProviderId>();
      for (const cfg of enabled) {
        if (cfg.apiKey || cfg.oauth?.refreshToken) {
          if (cfg.providerId === 'openai' || cfg.providerId === 'grok' || cfg.providerId === 'gemini') {
            set.add(cfg.providerId);
          }
        }
      }
      if (isBrowserSpeechSupported()) set.add('browser');
      setConfiguredRealtime(set);
      if (!userSelectedProviderRef.current && !pendingStartRef.current && !transportRef.current) {
        setProvider(preferred);
        setVoice(getDefaultVoice(preferred));
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  React.useEffect(() => {
    setVoice(getDefaultVoice(provider));
  }, [provider]);

  React.useEffect(() => {
    return () => {
      // Closing the view mid-connect must not leave a session (and the
      // microphone) running with nothing left to stop it.
      sessionIdRef.current += 1;
      pendingStartRef.current?.abort();
      pendingStartRef.current = null;
      void transportRef.current?.stop();
      transportRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [transcripts]);

  const upsertTranscript = React.useCallback((entry: VoiceTranscriptEntry) => {
    setTranscripts((prev) => {
      const idx = prev.findIndex((item) => item.id === entry.id);
      if (idx === -1) return [...prev.slice(-40), entry];
      const next = [...prev];
      next[idx] = entry;
      return next;
    });
  }, []);

  const handleStart = async () => {
    if (pendingStartRef.current) return;

    const sessionId = ++sessionIdRef.current;
    // Once ended or replaced, a session must not move the UI any more.
    const live = () => sessionIdRef.current === sessionId;

    const pending = new AbortController();
    pendingStartRef.current = pending;
    mutedRef.current = false;
    dispatch({ type: 'start' });

    // Wait for any stale transport to release its mic/AudioContext before acquiring a new one.
    const stale = transportRef.current;
    transportRef.current = null;
    if (stale) {
      await stale.stop().catch(() => {});
      if (!live() || pending.signal.aborted) {
        if (pendingStartRef.current === pending) pendingStartRef.current = null;
        return;
      }
    }

    try {
      const transport = await startVoiceSession({
        provider,
        mode,
        voice,
        frameworkId,
        controlSlug,
        controlTitle,
        assessmentQuestions,
        signal: pending.signal,
        onStateChange: (state) => {
          if (live()) dispatch({ type: 'transport-state', state });
        },
        onTranscript: (entry) => {
          if (live()) upsertTranscript(entry);
        },
        onToolActivity: (toolName) => {
          if (live()) dispatch({ type: 'tool-activity', toolName });
        },
        onInputLevel: (level) => {
          if (live()) dispatch({ type: 'input-level', level });
        },
        onOutputLevel: (level) => {
          if (live()) dispatch({ type: 'output-level', level });
        },
        onError: (msg) => {
          if (!live()) return;
          // Invalidate this session and tear down any live transport so error state never leaves a zombie mic/socket.
          sessionIdRef.current += 1;
          const active = transportRef.current;
          transportRef.current = null;
          if (pendingStartRef.current === pending) pendingStartRef.current = null;
          void active?.stop().catch(() => {});
          dispatch({ type: 'error', message: msg });
        },
      });
      if (!live()) {
        await transport.stop().catch(() => {});
        return;
      }
      transportRef.current = transport;
      // Sync mute preference if the user toggled Mute while still connecting.
      if (mutedRef.current) {
        transport.setMuted(true);
      }
    } catch (err) {
      // A cancelled start is not an error: End already reset the view.
      if (!live()) return;
      dispatch({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to start voice session.',
      });
    } finally {
      if (pendingStartRef.current === pending) pendingStartRef.current = null;
    }
  };

  const handleStop = async () => {
    // Cancel a session that is still connecting as well as an established one.
    sessionIdRef.current += 1;
    pendingStartRef.current?.abort();
    pendingStartRef.current = null;
    const transport = transportRef.current;
    transportRef.current = null;

    dispatch({ type: 'stop' });
    await transport?.stop();
  };

  const handleToggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    dispatch({ type: 'toggle-mute' });
    transportRef.current?.setMuted(next);
  };

  const handleInterrupt = () => {
    transportRef.current?.interrupt();
  };

  const handleSendTextTurn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textTurn.trim() || !transportRef.current?.sendTextTurn) return;
    transportRef.current.sendTextTurn(textTurn);
    setTextTurn('');
  };

  const isActive = connState !== 'idle' && connState !== 'error';
  const voiceList = provider === 'browser' ? [] : VOICE_PRESETS[provider];
  const combinedLevel = Math.max(inputLevel, outputLevel);

  return (
    <div className="flex flex-col h-full min-h-0">
      {/* Mode & Provider Configuration */}
      <div className="space-y-3 border-b border-border/70 p-3 bg-muted/20 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-md border border-border bg-background p-0.5 text-xs">
            <button
              type="button"
              disabled={isActive}
              onClick={() => setMode('copilot')}
              className={`px-2.5 py-1 rounded-sm transition-colors ${
                mode === 'copilot'
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Copilot
            </button>
            <button
              type="button"
              disabled={isActive}
              onClick={() => setMode('audit-interview')}
              className={`px-2.5 py-1 rounded-sm transition-colors ${
                mode === 'audit-interview'
                  ? 'bg-primary text-primary-foreground font-medium'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Mock Audit Interview
            </button>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onOpenSettings}
            className="h-7 px-2 text-xs gap-1"
            title="Configure OpenAI, xAI Grok, or Gemini keys"
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Keys</span>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label htmlFor="voice-provider-select" className="block text-[11px] font-mono text-muted-foreground mb-1">
              Voice Engine
            </label>
            <select
              id="voice-provider-select"
              value={provider}
              disabled={isActive}
              onChange={(e) => {
                userSelectedProviderRef.current = true;
                setProvider(e.target.value as VoiceProviderId);
              }}
              className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs font-medium"
            >
              {PROVIDER_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label} ({opt.badge})
                  {configuredRealtime.has(opt.id) ? ' · Ready' : ''}
                </option>
              ))}
            </select>
          </div>

          {voiceList.length > 0 ? (
            <div>
              <label htmlFor="voice-preset-select" className="block text-[11px] font-mono text-muted-foreground mb-1">
                Voice
              </label>
              <select
                id="voice-preset-select"
                value={voice}
                disabled={isActive}
                onChange={(e) => setVoice(e.target.value)}
                className="w-full h-8 rounded-md border border-input bg-background px-2 text-xs font-mono"
              >
                {voiceList.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div className="flex items-end">
              <span className="text-[11px] text-muted-foreground font-mono pb-1.5">
                Web Speech + Chat LLM
              </span>
            </div>
          )}
        </div>

        {/* Status & Waveform Visualizer */}
        <div className="flex items-center justify-between gap-3 rounded-lg border border-border/70 bg-background/80 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <Radio
              className={`h-3.5 w-3.5 shrink-0 ${
                connState === 'listening'
                  ? 'text-green-500 animate-pulse'
                  : connState === 'speaking'
                    ? 'text-primary animate-pulse'
                    : connState === 'thinking'
                      ? 'text-yellow-500 animate-pulse'
                      : connState === 'error'
                        ? 'text-destructive'
                        : 'text-muted-foreground'
              }`}
            />
            <span className="text-xs font-mono truncate">
              {STATE_LABEL[connState]}
              {activeTool && connState === 'thinking' ? ` (${activeTool})` : ''}
            </span>
          </div>

          {/* Live reactive audio level bars */}
          <div className="flex items-center gap-1 h-4" aria-hidden="true">
            {[0.35, 0.7, 1, 0.75, 0.45].map((scale, idx) => {
              const barH = Math.max(20, Math.round(combinedLevel * scale * 100));
              return (
                <span
                  key={idx}
                  className="w-1 rounded-full bg-primary transition-all duration-75"
                  style={{ height: `${Math.min(100, barH)}%`, opacity: isActive ? 0.9 : 0.25 }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Live Transcripts */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2.5">
        {error && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}

        {transcripts.length === 0 ? (
          <div className="py-8 px-3 text-center space-y-2">
            <p className="text-sm font-medium text-foreground">
              {mode === 'audit-interview' ? 'Mock Audit Interview Ready' : 'GRCLanker Live Voice'}
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {controlTitle
                ? `Scoped to ${controlTitle} (${frameworkId}). `
                : frameworkId
                  ? `Scoped to framework ${frameworkId}. `
                  : ''}
              Start a voice session to talk through controls, evidence expectations, or run a mock audit interview.
            </p>
          </div>
        ) : (
          transcripts.map((entry) => (
            <div
              key={entry.id}
              className={`rounded-lg px-3 py-2 text-xs leading-relaxed ${
                entry.role === 'user'
                  ? 'bg-primary/10 text-foreground ml-6'
                  : 'bg-muted/60 text-foreground mr-6'
              } ${entry.final ? '' : 'opacity-75 italic'}`}
            >
              <div className="font-mono text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
                {entry.role === 'user' ? 'You' : 'GRCLanker'}
              </div>
              <div>{entry.text}</div>
            </div>
          ))
        )}
      </div>

      {/* Transport Controls & Text Turn Fallback */}
      <div className="border-t border-border p-3 space-y-2.5 shrink-0 bg-card">
        {isActive && (
          <form onSubmit={handleSendTextTurn} className="flex items-center gap-2">
            <input
              type="text"
              value={textTurn}
              onChange={(e) => setTextTurn(e.target.value)}
              placeholder="Send typed note into live voice session..."
              className="flex-1 h-8 rounded-md border border-input bg-background px-2.5 text-xs outline-none focus:ring-1 focus:ring-primary"
            />
            <Button type="submit" size="sm" variant="secondary" className="h-8 px-2.5" disabled={!textTurn.trim()}>
              <Send className="h-3.5 w-3.5" />
            </Button>
          </form>
        )}

        <div className="flex items-center gap-2">
          {!isActive ? (
            <Button
              type="button"
              onClick={() => void handleStart()}
              className="flex-1 gap-2"
            >
              <Mic className="h-4 w-4" />
              <span>Start Voice Session</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant={muted ? 'secondary' : 'outline'}
                onClick={handleToggleMute}
                className="flex-1 gap-1.5"
              >
                {muted ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                <span>{muted ? 'Unmute' : 'Mute'}</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleInterrupt}
                disabled={connState !== 'speaking'}
                title="Interrupt assistant speech"
                className="gap-1.5"
              >
                <Square className="h-3.5 w-3.5" />
                <span>Interrupt</span>
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleStop()}
                className="gap-1.5"
              >
                <PhoneOff className="h-4 w-4" />
                <span>End</span>
              </Button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
