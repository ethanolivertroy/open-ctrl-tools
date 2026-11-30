import { base64ToPcm16, pcm16ToBase64, PcmAudioDuplex } from './audio-io';
import {
  buildGeminiSetupMessage,
  buildVoiceInstructions,
  GEMINI_LIVE_MODEL,
  GEMINI_LIVE_WS_URL,
  getDefaultVoice,
  parseGeminiServerMessage,
} from './protocol';
import { executeVoiceTool, VOICE_TOOL_DESCRIPTORS } from './voice-tools';
import { raceAbort } from './cancellation';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';

type SocketPhase = 'connecting' | 'open' | 'closed';

async function decodeWsData(data: unknown): Promise<string> {
  if (typeof data === 'string') return data;
  if (data instanceof Blob) return data.text();
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  return '';
}

export async function startGeminiLiveSession(
  session: { wsUrl?: string; model?: string; directApiKey?: string },
  options: VoiceSessionStartOptions,
): Promise<ActiveVoiceTransport> {
  options.onStateChange('connecting');

  const url =
    session.wsUrl ||
    (session.directApiKey
      ? `${GEMINI_LIVE_WS_URL}?key=${encodeURIComponent(session.directApiKey)}`
      : '');
  if (!url) {
    throw new Error('Missing Gemini Live WebSocket URL or BYOK API key.');
  }

  const duplex = new PcmAudioDuplex();
  const ws = new WebSocket(url);

  const voice = getDefaultVoice('gemini', options.voice);
  const instructions = buildVoiceInstructions({
    mode: options.mode,
    frameworkId: options.frameworkId,
    controlSlug: options.controlSlug,
    controlTitle: options.controlTitle,
    assessmentQuestions: options.assessmentQuestions,
  });

  let phase: SocketPhase = 'connecting';
  const isClosed = () => phase === 'closed';
  const transcripts = new VoiceTranscriptAccumulator();
  let decodeQueue: Promise<void> = Promise.resolve();

  const sendJson = (payload: unknown) => {
    if (!isClosed() && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const handleServerText = (text: string) => {
    if (isClosed() || !text) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    const events = parseGeminiServerMessage(parsed);
    for (const evt of events) {
      if (isClosed()) return;
      if (evt.kind === 'session_ready') {
        if (options.mode === 'audit-interview') {
          sendJson({
            clientContent: {
              turns: [
                {
                  role: 'user',
                  parts: [{ text: 'Please begin the mock audit interview with your first question.' }],
                },
              ],
              turnComplete: true,
            },
          });
        } else {
          options.onStateChange('listening');
        }
      } else if (evt.kind === 'audio_delta') {
        options.onStateChange('speaking');
        duplex.enqueuePcm16(
          base64ToPcm16(evt.base64Pcm),
          evt.sampleRate,
          options.onOutputLevel,
        );
      } else if (evt.kind === 'interrupted') {
        duplex.stopPlayback();
        transcripts.reset('assistant');
        options.onOutputLevel?.(0);
        options.onStateChange('listening');
      } else if (evt.kind === 'transcript_delta') {
        for (const entry of transcripts.pushDelta(evt.role, evt.text, evt.final, 'append')) {
          options.onTranscript(entry);
        }
      } else if (evt.kind === 'turn_complete') {
        const finalized = transcripts.finalizeActive();
        if (finalized) options.onTranscript(finalized);
        options.onStateChange('listening');
      } else if (evt.kind === 'tool_call') {
        options.onToolActivity?.(evt.name);
        options.onStateChange('thinking');
        void executeVoiceTool(evt.name, evt.args, {
          frameworkId: options.frameworkId,
          controlSlug: options.controlSlug,
        })
          .then((result) => {
            if (phase === 'closed') return;
            sendJson({
              toolResponse: {
                functionResponses: [
                  {
                    id: evt.callId,
                    name: evt.name,
                    response: { output: result },
                  },
                ],
              },
            });
          })
          .catch((err) => {
            if (phase === 'closed') return;
            const message = err instanceof Error ? err.message : `Tool ${evt.name} failed.`;
            sendJson({
              toolResponse: {
                functionResponses: [
                  {
                    id: evt.callId,
                    name: evt.name,
                    response: { output: { error: message } },
                  },
                ],
              },
            });
            options.onStateChange('listening');
          });
      } else if (evt.kind === 'error') {
        options.onError(evt.message);
      }
    }
  };

  // Bind message listener before sending setup so fast setupComplete frames are never dropped,
  // and serialize Blob decoding so frames remain strictly in-order.
  ws.onmessage = (event) => {
    if (phase === 'closed') return;
    decodeQueue = decodeQueue
      .then(() => decodeWsData(event.data))
      .then(handleServerText)
      .catch(() => {});
  };

  let timer: ReturnType<typeof setTimeout> | null = null;
  const clearConnectTimer = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };

  // Until the session is handed back nobody else can stop it, so a failed,
  // timed-out or cancelled connect has to close the socket and microphone itself.
  const connected = new Promise<void>((resolve, reject) => {
    let connectSettled = false;
    const resolveConnect = () => {
      if (connectSettled) return;
      connectSettled = true;
      clearConnectTimer();
      resolve();
    };
    const rejectConnect = (err: Error) => {
      if (connectSettled) return;
      connectSettled = true;
      clearConnectTimer();
      reject(err);
    };

    timer = setTimeout(() => {
      rejectConnect(new Error('Timed out connecting to Gemini Live socket.'));
    }, 10000);

    ws.onopen = async () => {
      clearConnectTimer();
      if (isClosed()) {
        rejectConnect(new Error('Gemini Live connection was closed before setup.'));
        return;
      }
      try {
        await duplex.startCapture({
          targetSampleRate: 16000,
          onChunk: (pcm, rms) => {
            if (isClosed()) return;
            options.onInputLevel?.(rms);
            if (pcm.length > 0 && ws.readyState === WebSocket.OPEN) {
              sendJson({
                realtimeInput: {
                  mediaChunks: [
                    {
                      mimeType: 'audio/pcm;rate=16000',
                      data: pcm16ToBase64(pcm),
                    },
                  ],
                },
              });
            }
          },
        });

        if (isClosed() || options.signal?.aborted) {
          rejectConnect(new Error('Gemini Live connection was cancelled.'));
          return;
        }

        phase = 'open';
        sendJson(
          buildGeminiSetupMessage({
            model: session.model || GEMINI_LIVE_MODEL,
            instructions,
            voice,
            tools: VOICE_TOOL_DESCRIPTORS,
          }),
        );

        options.onStateChange('listening');
        resolveConnect();
      } catch (err) {
        rejectConnect(err instanceof Error ? err : new Error('Failed to start microphone capture'));
      }
    };

    ws.onerror = () => {
      if (phase === 'connecting') {
        rejectConnect(new Error('Could not open Gemini Live WebSocket connection.'));
      } else if (phase === 'open') {
        options.onError('Gemini Live WebSocket encountered a connection error.');
      }
    };

    ws.onclose = () => {
      if (phase === 'connecting') {
        rejectConnect(new Error('Gemini Live WebSocket closed before connecting.'));
      } else if (phase === 'open') {
        phase = 'closed';
        void duplex.stop();
        options.onInputLevel?.(0);
        options.onOutputLevel?.(0);
        options.onStateChange('idle');
      }
    };
  });

  try {
    await raceAbort(connected, options.signal);
  } catch (err) {
    clearConnectTimer();
    phase = 'closed';
    ws.close();
    await duplex.stop();
    throw err;
  }

  return {
    provider: 'gemini',
    setMuted: (muted: boolean) => duplex.setMuted(muted),
    interrupt: () => {
      if (phase === 'closed') return;
      duplex.stopPlayback();
      transcripts.reset('assistant');
      options.onOutputLevel?.(0);
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || phase !== 'open') return;
      sendJson({
        clientContent: {
          turns: [{ role: 'user', parts: [{ text: trimmed }] }],
          turnComplete: true,
        },
      });
      options.onTranscript({
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        final: true,
        timestamp: Date.now(),
      });
    },
    stop: async () => {
      if (phase === 'closed') return;
      clearConnectTimer();
      phase = 'closed';
      ws.close();
      await duplex.stop();
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    },
  };
}
