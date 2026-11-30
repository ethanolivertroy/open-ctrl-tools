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
import { socketSession } from './socket-session';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';


async function decodeWsData(data: unknown): Promise<string> {
  if (typeof data === 'string') return data;
  if (data instanceof Blob) return data.text();
  if (data instanceof ArrayBuffer) return new TextDecoder().decode(data);
  return '';
}

export async function startGeminiLiveSession(
  credentials: { wsUrl?: string; model?: string; directApiKey?: string },
  options: VoiceSessionStartOptions,
  duplex = new PcmAudioDuplex(options.onPlaybackBlocked),
): Promise<ActiveVoiceTransport> {
  options.onStateChange('connecting');

  const url =
    credentials.wsUrl ||
    (credentials.directApiKey
      ? `${GEMINI_LIVE_WS_URL}?key=${encodeURIComponent(credentials.directApiKey)}`
      : '');
  if (!url) {
    throw new Error('Missing Gemini Live WebSocket URL or BYOK API key.');
  }

  const ws = new WebSocket(url);

  const voice = getDefaultVoice('gemini', options.voice);
  const instructions = buildVoiceInstructions({
    mode: options.mode,
    frameworkId: options.frameworkId,
    controlSlug: options.controlSlug,
    controlTitle: options.controlTitle,
    assessmentQuestions: options.assessmentQuestions,
  });

  let responseInProgress = false;
  let discardAudio = false;
  const transcripts = new VoiceTranscriptAccumulator();
  let decodeQueue: Promise<void> = Promise.resolve();

  const session = socketSession(ws, duplex, options, 'Gemini Live', async () => {
    await duplex.startCapture({
      targetSampleRate: 16000,
      onCaptureInterrupted: options.onCaptureInterrupted,
      onEnded: () => session.fail('Microphone disconnected. Reconnect it and start again.'),
      onChunk: (pcm, rms) => {
        if (!session.ready()) return;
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
    if (session.closed() || options.signal?.aborted) return;
    sendJson(
      buildGeminiSetupMessage({
        model: credentials.model || GEMINI_LIVE_MODEL,
        instructions,
        voice,
        tools: VOICE_TOOL_DESCRIPTORS,
      }),
    );
  });

  const sendJson = (payload: unknown) => {
    if (!session.closed() && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  const handleServerText = (text: string) => {
    if (session.closed() || !text) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      return;
    }

    const events = parseGeminiServerMessage(parsed);
    for (const evt of events) {
      if (session.closed()) return;
      if (evt.kind === 'session_ready') {
        if (!session.confirm()) continue;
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
        }
        options.onStateChange('listening');
      } else if (evt.kind === 'audio_delta') {
        if (!session.ready() || discardAudio) continue;
        responseInProgress = true;
        options.onStateChange('speaking');
        duplex.enqueuePcm16(
          base64ToPcm16(evt.base64Pcm),
          evt.sampleRate,
          options.onOutputLevel,
        );
      } else if (evt.kind === 'interrupted') {
        responseInProgress = false;
        discardAudio = false;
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
        responseInProgress = false;
        discardAudio = false;
        duplex.whenPlaybackEnds(() => options.onStateChange('listening'));
      } else if (evt.kind === 'tool_call') {
        options.onToolActivity?.(evt.name);
        options.onStateChange('thinking');
        void executeVoiceTool(evt.name, evt.args, {
          frameworkId: options.frameworkId,
          controlSlug: options.controlSlug,
        })
          .then((result) => {
            if (session.closed()) return;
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
            if (session.closed()) return;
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
        session.fail(evt.message);
      }
    }
  };

  // Bind message listener before sending setup so fast setupComplete frames are never dropped,
  // and serialize Blob decoding so frames remain strictly in-order.
  ws.onmessage = (event) => {
    if (session.closed()) return;
    decodeQueue = decodeQueue
      .then(() => decodeWsData(event.data))
      .then(handleServerText)
      .catch(() => {});
  };

  await session.wait();

  return {
    provider: 'gemini',
    setMuted: (muted: boolean) => {
      duplex.setMuted(muted);
      // Give server-side voice detection an end to the last phrase when capture pauses.
      if (muted && session.ready()) sendJson({ realtimeInput: { audioStreamEnd: true } });
    },
    interrupt: () => {
      if (session.closed()) return;
      discardAudio = responseInProgress;
      duplex.stopPlayback();
      transcripts.reset('assistant');
      options.onOutputLevel?.(0);
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !session.ready()) return false;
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
      return true;
    },
    stop: async () => {
      if (session.closed()) return;
      await session.close();
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    },
  };
}
