import { answerMappingQuestion, frameworkName, isMappingQuestion, loadMappingCatalog, mappingSummary, showVoiceMapping } from '@/lib/compliance-explorer/mapping-query';
import { askExplorerToCompare, isComparisonQuestion } from '@/lib/compliance-explorer/framework-comparison';
import { getDefaultProvider } from '@/lib/storage/provider-store';
import { generateTextWithProvider } from '@/lib/services/ai-text-generation';
import type { ConversationTurn } from '@/lib/ai/conversation';
import { throwIfAborted } from './cancellation';
import { buildVoiceInstructions } from './protocol';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  0: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

type BrowserSpeechState =
  | { phase: 'listening' }
  | { phase: 'speaking-intro'; cancelSpeech: () => void }
  | { phase: 'resolving'; generation: number }
  | { phase: 'generating'; generation: number; abort: AbortController }
  | { phase: 'speaking-reply'; generation: number; cancelSpeech: () => void }
  | { phase: 'stopped' };

function getSpeechRecognitionCtor(): SpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtor;
    webkitSpeechRecognition?: SpeechRecognitionCtor;
  };
  return win.SpeechRecognition || win.webkitSpeechRecognition || null;
}

export function isBrowserSpeechSupported(): boolean {
  return Boolean(getSpeechRecognitionCtor()) && typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export async function startBrowserSpeechSession(
  options: VoiceSessionStartOptions,
): Promise<ActiveVoiceTransport> {
  throwIfAborted(options.signal);

  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    throw new Error(
      'Web Speech API speech recognition is not supported in this browser. Connect OpenAI, xAI Grok, or Gemini for WebRTC/WebSocket speech-to-speech.',
    );
  }

  options.onStateChange('connecting');

  let state: BrowserSpeechState = { phase: 'listening' };
  let muted = false;
  let turnGeneration = 0;
  const history: ConversationTurn[] = [];
  const recognition = new Ctor();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = navigator.language || 'en-US';

  const systemPrompt = buildVoiceInstructions({
    mode: options.mode,
    frameworkId: options.frameworkId,
    controlSlug: options.controlSlug,
    controlTitle: options.controlTitle,
    assessmentQuestions: options.assessmentQuestions,
  });

  const startSpeaking = (text: string): { promise: Promise<void>; cancel: () => void } => {
    let settled = false;
    let resolveFn!: () => void;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolveFn();
    };

    const promise = new Promise<void>((resolve) => {
      resolveFn = resolve;
      if (state.phase === 'stopped' || !('speechSynthesis' in window) || !text.trim()) {
        finish();
        return;
      }
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.rate = 1.04;
      utterance.onend = finish;
      utterance.onerror = finish;
      options.onStateChange('speaking');
      window.speechSynthesis.speak(utterance);
    });

    const cancel = () => {
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      finish();
    };

    return { promise, cancel };
  };

  const cancelActiveWork = () => {
    if (state.phase === 'generating') {
      state.abort.abort();
    } else if (state.phase === 'speaking-intro' || state.phase === 'speaking-reply') {
      state.cancelSpeech();
    }
  };

  const handleTurn = async (userText: string) => {
    const trimmed = userText.trim();
    if (!trimmed || state.phase === 'stopped') return;
    if (state.phase === 'resolving' || state.phase === 'generating' || state.phase === 'speaking-reply') {
      return;
    }

    // If user responds during the audit-interview intro, cancel intro cleanly.
    if (state.phase === 'speaking-intro') {
      state.cancelSpeech();
    }

    const generation = ++turnGeneration;
    state = { phase: 'resolving', generation };
    options.onStateChange('thinking');

    const userEntryId = `user-${Date.now()}-${generation}`;
    options.onTranscript({
      id: userEntryId,
      role: 'user',
      text: trimmed,
      final: true,
      timestamp: Date.now(),
    });

    const isCurrentTurn = () =>
      state.phase !== 'stopped' && 'generation' in state && state.generation === generation;

    try {
      const abort = new AbortController();
      state = { phase: 'generating', generation, abort };

      let reply: string;
      const mapping = options.mode === 'copilot' && isMappingQuestion(trimmed);
      const comparison = !mapping && options.mode === 'copilot' && isComparisonQuestion(trimmed)
        ? askExplorerToCompare(trimmed) : undefined;
      if (comparison) {
        reply = comparison;
      } else if (mapping) {
        const answer = answerMappingQuestion(trimmed, await loadMappingCatalog());
        if (!isCurrentTurn()) return;
        showVoiceMapping(trimmed, answer);
        reply = mappingSummary(answer);
        if (answer.kind === 'pair') {
          reply = `${answer.left.controlId} and ${answer.right.controlId}. ${reply}`;
          if (answer.source) reply += ` Source: ${answer.source.name}.`;
        }
        if (answer.kind === 'control') {
          reply += answer.groups.slice(0, 3).map(group =>
            ` ${group.derived ? 'Indirect mappings' : 'Mappings'} in ${frameworkName(group.frameworkId)} include ${group.controls.slice(0, 4).map(c => c.controlId).join(', ')}.`,
          ).join('');
        }
      } else {
        const provider = (await getDefaultProvider()) || 'anthropic';
        if (!isCurrentTurn()) return;
        reply = await generateTextWithProvider({
          provider,
          prompt: trimmed,
          systemPrompt,
          context: options.frameworkId
            ? {
                frameworkId: options.frameworkId,
                controlId: options.controlSlug,
              }
            : undefined,
          conversation: history.slice(-8),
          maxOutputTokens: 320,
          signal: abort.signal,
        });
      }

      if (!isCurrentTurn()) return;

      history.push({ role: 'user', content: trimmed }, { role: 'assistant', content: reply });
      const cleanSpeech = reply.replace(/[`*_#>-]/g, ' ').replace(/\s+/g, ' ').trim();

      options.onTranscript({
        id: `asst-${Date.now()}-${generation}`,
        role: 'assistant',
        text: reply,
        final: true,
        timestamp: Date.now(),
      });

      const speech = startSpeaking(cleanSpeech);
      state = { phase: 'speaking-reply', generation, cancelSpeech: speech.cancel };
      await speech.promise;
    } catch (err) {
      if (isCurrentTurn() && !(err instanceof DOMException && err.name === 'AbortError')) {
        const message = err instanceof Error ? err.message : 'Browser speech generation failed.';
        options.onError(message);
      }
    } finally {
      if (isCurrentTurn()) {
        state = { phase: 'listening' };
        options.onStateChange('listening');
      }
    }
  };

  let draftSpeechId = `user-live-${Date.now()}`;

  recognition.onresult = (event) => {
    if (muted || state.phase === 'stopped') return;
    let interim = '';
    let finalText = '';

    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const res = event.results[i];
      const transcript = res[0]?.transcript || '';
      if (res.isFinal) {
        finalText += transcript;
      } else {
        interim += transcript;
      }
    }

    if (interim.trim()) {
      // User started speaking over assistant audio -> barge in cleanly
      if (state.phase === 'speaking-intro' || state.phase === 'speaking-reply') {
        state.cancelSpeech();
        state = { phase: 'listening' };
        options.onStateChange('listening');
      }
      options.onInputLevel?.(0.5);
      options.onTranscript({
        id: draftSpeechId,
        role: 'user',
        text: interim.trim(),
        final: false,
        timestamp: Date.now(),
      });
    }

    if (finalText.trim()) {
      draftSpeechId = `user-live-${Date.now()}`;
      options.onInputLevel?.(0);
      void handleTurn(finalText);
    }
  };

  recognition.onerror = (event) => {
    if (state.phase === 'stopped') return;
    if (event.error === 'no-speech' || event.error === 'aborted') return;
    // Fatal recognition errors stop auto-restart loops so UI error state is stable.
    cancelActiveWork();
    state = { phase: 'stopped' };
    try {
      recognition.abort();
    } catch {
      // Ignore cleanup errors
    }
    if (event.error === 'not-allowed') {
      options.onError('Microphone permission denied.');
    } else if (event.error) {
      options.onError(`Speech recognition error: ${event.error}`);
    }
  };

  recognition.onend = () => {
    if (state.phase !== 'stopped' && !muted) {
      try {
        recognition.start();
      } catch {
        // Ignore restart race
      }
    }
  };

  throwIfAborted(options.signal);
  recognition.start();
  options.onStateChange('listening');

  if (options.mode === 'audit-interview') {
    const firstPrompt =
      options.assessmentQuestions && options.assessmentQuestions.length > 0
        ? `Let's begin the mock audit interview. ${options.assessmentQuestions[0]}`
        : options.controlTitle
          ? `Let's review ${options.controlTitle}. Walk me through how this control is implemented and verified in your environment.`
          : 'Let us begin the mock audit interview. Which environment or system boundary are we scoping today?';

    options.onTranscript({
      id: `asst-init-${Date.now()}`,
      role: 'assistant',
      text: firstPrompt,
      final: true,
      timestamp: Date.now(),
    });
    const speech = startSpeaking(firstPrompt);
    state = { phase: 'speaking-intro', cancelSpeech: speech.cancel };
    void speech.promise.then(() => {
      if (state.phase === 'speaking-intro') {
        state = { phase: 'listening' };
        options.onStateChange('listening');
      }
    });
  }

  return {
    provider: 'browser',
    setMuted: (nextMuted: boolean) => {
      muted = nextMuted;
      if (muted) {
        try {
          recognition.stop();
        } catch {
          // Ignore stop errors
        }
      } else if (state.phase !== 'stopped') {
        try {
          recognition.start();
        } catch {
          // Ignore already-running start error
        }
      }
    },
    interrupt: () => {
      if (state.phase === 'stopped') return;
      turnGeneration += 1;
      cancelActiveWork();
      state = { phase: 'listening' };
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      void handleTurn(text);
    },
    stop: async () => {
      if (state.phase === 'stopped') return;
      turnGeneration += 1;
      cancelActiveWork();
      state = { phase: 'stopped' };
      try {
        recognition.abort();
      } catch {
        // Ignore cleanup errors
      }
      if ('speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    },
  };
}
