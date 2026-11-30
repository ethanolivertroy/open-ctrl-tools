import * as React from 'react';
import { Button } from '@/components/ui/button';
import {
  getDefaultVoice,
  VOICE_PRESETS,
  type VoiceMode,
  type VoiceProviderId,
} from '@/lib/voice/protocol';
import {
  getVoiceAvailability,
  startVoiceSession,
} from '@/lib/voice/session-manager';
import type {
  ActiveVoiceTransport,
  VoiceConnectionState,
  VoiceTranscriptEntry,
} from '@/lib/voice/types';
import { PROVIDER_CONFIG_CHANGED_EVENT } from '@/lib/storage/provider-store';
import { Mic, MicOff, PhoneOff, Radio, Send, Settings, Square } from 'lucide-react';

interface VoiceSessionViewProps {
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  requestedMode?: VoiceMode;
  onOpenSettings: () => void;
  onOpenChat: () => void;
}

const STATE_LABEL: Record<VoiceConnectionState, string> = {
  idle: 'Ready',
  connecting: 'Connecting…',
  reconnecting: 'Reconnecting…',
  'mic-unavailable': 'Microphone unavailable',
  listening: 'Listening',
  thinking: 'Thinking',
  speaking: 'Speaking',
  error: 'Error',
};

const PROVIDER_OPTIONS: { id: VoiceProviderId; label: string }[] = [
  { id: 'openai', label: 'OpenAI Realtime' },
  { id: 'grok', label: 'Grok Voice' },
  { id: 'gemini', label: 'Gemini Live' },
  { id: 'browser', label: 'Browser Speech' },
];

type VoiceSessionMachineState =
  | { phase: 'idle'; error: null }
  | { phase: 'connecting'; muted: boolean; error: null }
  | {
      phase: 'active';
      activity: 'listening' | 'thinking' | 'speaking' | 'reconnecting' | 'mic-unavailable';
      muted: boolean;
      activeTool: string | null;
      inputLevel: number;
      outputLevel: number;
      error: null;
    }
  | { phase: 'error'; error: string };

type VoiceSessionAction =
  | { type: 'start'; muted: boolean }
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
      return { phase: 'connecting', muted: action.muted, error: null };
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
  onOpenChat,
}: VoiceSessionViewProps) {
  const [provider, setProvider] = React.useState<VoiceProviderId>('openai');
  const [availability, setAvailability] = React.useState<Awaited<ReturnType<typeof getVoiceAvailability>> | null>(null);
  const [tapToTalk, setTapToTalk] = React.useState(false);
  const [canControl, setCanControl] = React.useState(false);
  const [captureInterrupted, setCaptureInterrupted] = React.useState(false);
  const [micError, setMicError] = React.useState<string | null>(null);
  const [retryPlayback, setRetryPlayback] = React.useState<(() => void) | null>(null);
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
    let controller: AbortController;
    const refresh = async () => {
      controller?.abort();
      const request = new AbortController();
      controller = request;
      const available = await getVoiceAvailability(request.signal).catch(() => null);
      if (request.signal.aborted || !available) return;
      setAvailability(available);
      if (!userSelectedProviderRef.current && !pendingStartRef.current && !transportRef.current) {
        setProvider(available.preferred);
        setVoice(getDefaultVoice(available.preferred));
      }
    };
    void refresh();
    window.addEventListener(PROVIDER_CONFIG_CHANGED_EVENT, refresh);
    return () => {
      controller.abort();
      window.removeEventListener(PROVIDER_CONFIG_CHANGED_EVENT, refresh);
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
    if (transcripts.length && scrollRef.current) {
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
    if (pendingStartRef.current || !availability?.ready.has(provider)) return;

    const sessionId = ++sessionIdRef.current;
    // Once ended or replaced, a session must not move the UI any more.
    const live = () => sessionIdRef.current === sessionId;

    const pending = new AbortController();
    pendingStartRef.current = pending;
    mutedRef.current = tapToTalk;
    setRetryPlayback(null);
    setMicError(null);
    setCaptureInterrupted(false);
    setCanControl(false);
    setTranscripts([]);
    setTextTurn('');
    dispatch({ type: 'start', muted: tapToTalk });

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
        textProvider: availability.textProvider,
        initiallyMuted: tapToTalk,
        onCaptureInterrupted: interrupted => { if (live()) setCaptureInterrupted(interrupted); },
        onMicrophoneError: message => { if (live()) setMicError(message); },
        onPlaybackBlocked: (retry) => {
          if (live()) setRetryPlayback(() => retry);
        },
        onStateChange: (state) => {
          if (!live()) return;
          if (state === 'idle') {
            setCanControl(false);
            setRetryPlayback(null);
          }
          dispatch({ type: 'transport-state', state });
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
          pending.abort();
          setCanControl(false);
          setRetryPlayback(null);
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
      setCanControl(true);
      // Sync mute preference if the user toggled Mute while still connecting.
      if (mutedRef.current !== tapToTalk) {
        transport.setMuted(mutedRef.current);
      }
    } catch (err) {
      // A cancelled start is not an error: End already reset the view.
      if (!live()) return;
      setRetryPlayback(null);
      dispatch({
        type: 'error',
        message: err instanceof DOMException && err.name === 'NotAllowedError'
          ? 'Allow microphone access for this site in your browser settings, then start again.'
          : err instanceof Error ? err.message : 'Unable to start voice session.',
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

    setRetryPlayback(null);
    setMicError(null);
    setCaptureInterrupted(false);
    setCanControl(false);
    dispatch({ type: 'stop' });
    await transport?.stop();
  };

  const handleToggleMute = () => {
    const next = !mutedRef.current;
    mutedRef.current = next;
    dispatch({ type: 'toggle-mute' });
    if (tapToTalk && !next && connState === 'speaking') transportRef.current?.interrupt();
    transportRef.current?.setMuted(next);
  };

  const handleInterrupt = () => {
    transportRef.current?.interrupt();
  };

  const handleSendTextTurn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!textTurn.trim() || !transportRef.current?.sendTextTurn) return;
    if (transportRef.current.sendTextTurn(textTurn)) setTextTurn('');
  };

  const isActive = connState !== 'idle' && connState !== 'error';
  const voiceList = provider === 'browser' ? [] : VOICE_PRESETS[provider];
  const combinedLevel = Math.max(inputLevel, outputLevel);

  const ready = !!availability?.ready.has(provider);
  const unsupported = !!availability && !availability.supported.has(provider);
  const canSend = canControl && session.phase === 'active' && connState !== 'reconnecting'
    && !(provider === 'browser' && connState === 'thinking');
  let status = STATE_LABEL[connState];
  if (connState === 'idle' && !ready) status = availability ? 'Setup needed' : 'Checking voice…';
  if (connState === 'listening' && captureInterrupted) status = 'Microphone interrupted';
  if (connState === 'listening' && muted) status = 'Mic off';
  if (connState === 'speaking' && retryPlayback) status = 'Sound paused';
  const micLabel = tapToTalk ? (muted ? 'Tap to talk' : 'Finish turn') : (muted ? 'Unmute' : 'Mute');

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-col">
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {!isActive && (
          <div className="space-y-3 border-b border-border/70 bg-muted/20 p-3">
            <div className="flex flex-wrap items-center justify-between gap-1">
              <div className="flex rounded-md border border-border bg-background p-0.5">
                {(['copilot', 'audit-interview'] as const).map(value => (
                  <button type="button" key={value} aria-pressed={mode === value} onClick={() => setMode(value)}
                    className={`min-h-11 rounded px-2 text-xs sm:min-h-9 ${mode === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'}`}>
                    {value === 'copilot' ? 'Copilot' : 'Mock Audit'}
                  </button>
                ))}
              </div>
              <Button type="button" variant="ghost" onClick={onOpenSettings} aria-label="Voice provider settings" className="size-11 p-0">
                <Settings className="size-4" />
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className="min-w-0 text-xs text-muted-foreground">Voice engine
                <select id="voice-provider-select" value={provider} onChange={event => {
                  userSelectedProviderRef.current = true;
                  setProvider(event.target.value as VoiceProviderId);
                }} className="mt-1 h-11 w-full rounded-md border border-input bg-background px-2 text-base text-foreground sm:text-sm">
                  {PROVIDER_OPTIONS.map(opt => <option key={opt.id} value={opt.id}>{opt.label}</option>)}
                </select>
              </label>
              {voiceList.length > 0 && (
                <label className="min-w-0 text-xs text-muted-foreground">Voice
                  <select id="voice-preset-select" value={voice} onChange={e => setVoice(e.target.value)}
                    className="mt-1 h-11 w-full rounded-md border border-input bg-background px-2 text-base text-foreground sm:text-sm">
                    {voiceList.map(v => <option key={v}>{v}</option>)}
                  </select>
                </label>
              )}
            </div>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm">
              <input type="checkbox" checked={tapToTalk} onChange={event => setTapToTalk(event.target.checked)} />
              Tap to talk in noisy places
            </label>
          </div>
        )}
        <div className="space-y-2.5 p-3">
          {micError && isActive && <p role="alert" className="text-sm text-muted-foreground">{micError} You can also type below.</p>}
          {error && <p role="alert" className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {!isActive && availability && !ready && (
            <p className="text-sm text-muted-foreground">
              {!window.isSecureContext ? 'Open this page over HTTPS to use the microphone.'
                : unsupported ? 'This voice engine is unavailable in this browser. Choose another engine or use Chat.'
                : provider === 'browser' ? 'Connect a chat provider for spoken replies.'
                : 'Connect a provider for this voice engine, or choose a configured engine.'}
            </p>
          )}
          {transcripts.length === 0 && ready && !isActive && (
            <p className="text-sm text-muted-foreground">{mode === 'audit-interview'
              ? 'Practice one audit question at a time' : 'Ask a question about controls and evidence'}{controlTitle ? ` for ${controlTitle}.` : '.'}</p>
          )}
          {transcripts.map(entry => (
            <div key={entry.id} className={`rounded-lg px-3 py-2 text-sm leading-relaxed ${entry.role === 'user'
              ? 'ml-6 bg-primary/10' : 'mr-6 bg-muted/60'} ${entry.final ? '' : 'italic opacity-75'}`}>
              <div className="mb-0.5 font-mono text-[10px] uppercase text-muted-foreground">
                {entry.role === 'user' ? 'You' : 'GRCLanker'}
              </div>
              {entry.text}
            </div>
          ))}
        </div>
      </div>
      <div className="shrink-0 space-y-2 border-t border-border bg-card px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <span role="status" className="flex items-center gap-1.5"><Radio className="size-4" />{status}{activeTool ? ` · ${activeTool}` : ''}</span>
          {isActive && <meter aria-label="Audio level" min={0} max={1} value={combinedLevel} className="h-2 w-14" />}
        </div>
        {retryPlayback && <Button type="button" variant="outline" className="min-h-11 w-full" onClick={retryPlayback}>Enable sound</Button>}
        {isActive && canControl && (
          <form onSubmit={handleSendTextTurn} className="flex gap-2">
            <input type="text" aria-label="Message in voice session" placeholder="Type a message" value={textTurn}
              onChange={e => setTextTurn(e.target.value)} className="h-11 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-base" />
            <Button type="submit" variant="secondary" className="size-11 p-0" aria-label="Send message" disabled={!canSend || !textTurn.trim()}><Send className="size-4" /></Button>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          {!isActive ? <>
            {ready || !availability ? <Button type="button" disabled={!ready} onClick={() => void handleStart()} className="min-h-11 flex-1">
              <Mic className="size-4" />{error ? 'Try again' : 'Start voice session'}
            </Button> : !unsupported && <Button type="button" onClick={onOpenSettings} className="min-h-11 flex-1">Connect provider</Button>}
            {(!ready || error) && <Button type="button" variant="outline" className="min-h-11" onClick={onOpenChat}>Use Chat</Button>}
          </> : <>
            {canControl && <>
              {micError ? <Button type="button" variant="outline" disabled={connState !== 'mic-unavailable'}
                onClick={() => transportRef.current?.retryMicrophone?.()} className="min-h-11 flex-1 px-2">Retry mic</Button> :
              <Button type="button" variant={muted ? 'secondary' : 'outline'} onClick={handleToggleMute}
                aria-pressed={!muted} className="min-h-11 flex-1 px-2">
                {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}{micLabel}
              </Button>}
              <Button type="button" variant="outline" onClick={handleInterrupt} disabled={connState !== 'speaking'}
                className="min-h-11 px-2"><Square className="size-4" />Interrupt</Button>
            </>}
            <Button type="button" variant="destructive" onClick={() => void handleStop()}
              className="min-h-11 px-3"><PhoneOff className="size-4" />End</Button>
          </>}
        </div>
      </div>
    </div>
  );
}
