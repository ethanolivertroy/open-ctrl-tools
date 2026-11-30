import { answerMappingQuestion, findMappingControl, frameworkName, isMappingQuestion, loadMappingCatalog, mappingSummary, showVoiceMapping } from '@/lib/compliance-explorer/mapping-query';
import { askExplorerToCompare, isComparisonQuestion } from '@/lib/compliance-explorer/framework-comparison';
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
  onaudiostart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionInstance;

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
  if (!Ctor || !isBrowserSpeechSupported()) {
    throw new Error('Speech recognition is unavailable in this browser. Choose another voice engine or use Chat.');
  }
  const provider = options.textProvider;
  if (!provider) throw new Error('Connect a chat provider to use Browser Speech.');

  const history: ConversationTurn[] = [];
  const systemPrompt = buildVoiceInstructions(options);
  const createRecognizer = () => new Ctor();
  const replyProvider = provider;
  let phase: 'available' | 'thinking' | 'speaking' | 'stopped' = 'available';
  let muted = options.initiallyMuted ?? false;
  let recognition: SpeechRecognitionInstance | null = null;
  let capturing = false;
  let micIssue = false;
  let turn = 0;
  let sequence = 0;
  let generation: AbortController | null = null;
  let speech: SpeechSynthesisUtterance | null = null;
  let micTimer: ReturnType<typeof setTimeout> | undefined;
  let speechTimer: ReturnType<typeof setTimeout> | undefined;
  let lastSpeech = '';

  function cancelSpeech() {
    clearTimeout(speechTimer);
    const active = speech;
    speech = null;
    lastSpeech = '';
    options.onPlaybackBlocked?.(null);
    if (active) window.speechSynthesis.cancel();
  }

  function stopRecognition() {
    clearTimeout(micTimer);
    const active = recognition;
    recognition = null;
    capturing = false;
    if (active) {
      try { active.abort(); } catch { /* Already stopped. */ }
    }
    options.onInputLevel?.(0);
  }

  function stop() {
    phase = 'stopped';
    turn++;
    generation?.abort();
    stopRecognition();
    cancelSpeech();
  }

  function fail(message: string) {
    stop();
    options.onError(message);
  }

  function microphoneFailed(message: string) {
    stopRecognition();
    micIssue = true;
    options.onMicrophoneError?.(message);
    options.onStateChange('mic-unavailable');
  }

  function listen() {
    if (phase !== 'available') return;
    if (micIssue) {
      options.onStateChange('mic-unavailable');
      return;
    }
    if (muted) {
      options.onStateChange('listening'); // The view labels this state "Mic off".
      return;
    }
    if (recognition) {
      options.onStateChange(capturing ? 'listening' : 'connecting');
      return;
    }
    options.onStateChange('connecting');
    const active = createRecognizer();
    recognition = active;
    active.continuous = true;
    active.interimResults = true;
    active.lang = navigator.language || 'en-US';
    let draftId = 'speech-' + ++sequence;
    const started = () => {
      if (recognition !== active) return;
      clearTimeout(micTimer);
      capturing = true;
      if (!muted && phase === 'available') options.onStateChange('listening');
    };
    active.onaudiostart = started;
    active.onresult = event => {
      if (recognition !== active || phase !== 'available') return;
      started();
      let draft = '';
      let finalText = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const text = result[0]?.transcript.trim();
        if (!text) continue;
        if (result.isFinal) finalText += ' ' + text;
        else draft += ' ' + text;
      }
      if (finalText.trim()) {
        const id = draftId;
        draftId = 'speech-' + ++sequence;
        void answer(finalText.trim(), id);
      } else if (draft.trim() && !muted) {
        options.onInputLevel?.(0.5);
        options.onTranscript({ id: draftId, role: 'user', text: draft.trim(), final: false, timestamp: Date.now() });
      }
    };
    active.onerror = ({ error }) => {
      if (recognition !== active || error === 'aborted' || error === 'no-speech') return;
      microphoneFailed(error === 'not-allowed' || error === 'service-not-allowed'
        ? 'Allow microphone access for this site in your browser settings, then retry.'
        : 'Speech recognition stopped (' + (error || 'unknown error') + '). Check your microphone or use Chat.');
    };
    active.onend = () => {
      if (recognition !== active) return;
      const wasCapturing = capturing;
      recognition = null;
      capturing = false;
      clearTimeout(micTimer);
      if (!muted && !wasCapturing) {
        microphoneFailed('The microphone did not start. Check microphone permission and try again.');
      } else {
        listen();
      }
    };
    micTimer = setTimeout(() => {
      if (recognition === active) microphoneFailed('The microphone did not start. Check microphone permission and try again.');
    }, 15000);
    try {
      active.start();
      void navigator.permissions?.query({ name: 'microphone' as PermissionName }).then(result => {
        if (recognition === active && result.state === 'denied') {
          microphoneFailed('Allow microphone access for this site in your browser settings, then retry.');
        }
      }).catch(() => {});
    } catch {
      microphoneFailed('Could not start speech recognition. Check your microphone and try again.');
    }
  }

  function speak(text: string) {
    stopRecognition(); // Keep the phone speaker out of the next recognition result.
    cancelSpeech();
    lastSpeech = text;
    phase = 'speaking';
    options.onStateChange('thinking');
    const utterance = new SpeechSynthesisUtterance(text);
    speech = utterance;
    utterance.lang = navigator.language || 'en-US';
    utterance.rate = 1.04;
    const blocked = () => {
      if (speech !== utterance) return;
      speech = null;
      clearTimeout(speechTimer);
      window.speechSynthesis.cancel();
      phase = 'available';
      options.onPlaybackBlocked?.(() => {
        if (phase === 'available' && lastSpeech === text) speak(text);
      });
      listen();
    };
    utterance.onerror = blocked;
    utterance.onstart = () => {
      if (speech !== utterance) return;
      clearTimeout(speechTimer);
      options.onStateChange('speaking');
    };
    utterance.onend = () => {
      if (speech !== utterance) return;
      clearTimeout(speechTimer);
      speech = null;
      phase = 'available';
      listen();
    };
    speechTimer = setTimeout(blocked, 5000);
    try { window.speechSynthesis.speak(utterance); } catch { blocked(); }
  }

  async function answer(text: string, id: string) {
    const current = ++turn;
    cancelSpeech();
    stopRecognition();
    phase = 'thinking';
    options.onStateChange('thinking');
    options.onTranscript({ id, role: 'user', text, final: true, timestamp: Date.now() });
    const abort = new AbortController();
    generation = abort;
    try {
      let reply: string;
      const mapping = isMappingQuestion(text);
      const comparison = !mapping && isComparisonQuestion(text)
        ? askExplorerToCompare(text) : undefined;
      if (comparison) {
        reply = comparison;
      } else if (mapping) {
        const catalog = await loadMappingCatalog();
        const scope = options.frameworkId && options.controlSlug
          ? findMappingControl(catalog, { frameworkId: options.frameworkId, controlId: options.controlSlug })
          : undefined;
        const answer = answerMappingQuestion(text, catalog, scope ? [scope] : []);
        if (turn !== current) return;
        showVoiceMapping(text, answer);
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
        reply = await generateTextWithProvider({
          provider: replyProvider, requireUserCredential: true, prompt: text, systemPrompt,
          context: options.frameworkId ? { frameworkId: options.frameworkId, controlId: options.controlSlug } : undefined,
          conversation: history.slice(-8), maxOutputTokens: 320, signal: abort.signal,
        });
      }
      if (turn !== current) return;
      history.push({ role: 'user', content: text }, { role: 'assistant', content: reply });
      options.onTranscript({ id: 'reply-' + current, role: 'assistant', text: reply, final: true, timestamp: Date.now() });
      speak(reply.replace(/[`*_#>]/g, ' ').replace(/\s+/g, ' ').trim());
    } catch (error) {
      if (turn === current) fail(error instanceof Error ? error.message : 'Could not generate a reply.');
    } finally {
      if (generation === abort) generation = null;
    }
  }

  listen();

  return {
    provider: 'browser',
    setMuted(next) {
      if (muted === next || phase === 'stopped') return;
      muted = next;
      if (muted && recognition) {
        // stop() flushes the final words when the user taps Finish.
        clearTimeout(micTimer);
        try { recognition.stop(); } catch { stopRecognition(); }
      }
      listen();
    },
    retryMicrophone() {
      if (phase !== 'available') return;
      micIssue = false;
      options.onMicrophoneError?.(null);
      listen();
    },
    interrupt() {
      if (phase === 'stopped') return;
      turn++;
      generation?.abort();
      cancelSpeech();
      phase = 'available';
      listen();
    },
    sendTextTurn(text) {
      if (!text.trim() || phase === 'thinking' || phase === 'stopped') return false;
      void answer(text.trim(), 'typed-' + ++sequence);
      return true;
    },
    stop: async () => { stop(); options.onStateChange('idle'); },
  };
}
