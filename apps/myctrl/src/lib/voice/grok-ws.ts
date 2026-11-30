import { base64ToPcm16, pcm16ToBase64, PcmAudioDuplex } from './audio-io';
import {
  buildGrokSessionUpdate,
  buildVoiceInstructions,
  getDefaultVoice,
  GROK_REALTIME_WS_URL,
  parseRealtimeServerEvent,
} from './protocol';
import { executeVoiceTool, VOICE_TOOL_DESCRIPTORS } from './voice-tools';
import { raceAbort } from './cancellation';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';

type SocketPhase = 'connecting' | 'open' | 'closed';

export async function startGrokWebSocketSession(
  ephemeralToken: string,
  wsUrl: string | undefined,
  options: VoiceSessionStartOptions,
): Promise<ActiveVoiceTransport> {
  options.onStateChange('connecting');

  const duplex = new PcmAudioDuplex();
  const socketUrl = wsUrl || GROK_REALTIME_WS_URL;
  const ws = new WebSocket(socketUrl, [`xai-client-secret.${ephemeralToken}`]);

  const voice = getDefaultVoice('grok', options.voice);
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

  const sendJson = (payload: unknown) => {
    if (!isClosed() && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  };

  // Bind message handler before ws.onopen sends session.update / response.create
  // so early frames are never dropped.
  ws.onmessage = (event) => {
    if (isClosed()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }

    const events = parseRealtimeServerEvent(parsed);
    for (const evt of events) {
      if (isClosed()) return;
      if (evt.kind === 'session_ready') {
        options.onStateChange('listening');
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
        if (evt.role === 'user') {
          options.onTranscript({
            id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            role: 'user',
            text: evt.text,
            final: evt.final,
            timestamp: Date.now(),
          });
        } else {
          for (const entry of transcripts.pushDelta('assistant', evt.text, evt.final, 'replace-on-final')) {
            options.onTranscript(entry);
          }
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
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: evt.callId,
                output: JSON.stringify(result),
              },
            });
            sendJson({ type: 'response.create' });
          })
          .catch((err) => {
            if (phase === 'closed') return;
            const message = err instanceof Error ? err.message : `Tool ${evt.name} failed.`;
            sendJson({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: evt.callId,
                output: JSON.stringify({ error: message }),
              },
            });
            sendJson({ type: 'response.create' });
            options.onStateChange('listening');
          });
      } else if (evt.kind === 'error') {
        options.onError(evt.message);
      }
    }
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
      rejectConnect(new Error('Timed out connecting to xAI Grok Voice socket.'));
    }, 10000);

    ws.onopen = async () => {
      clearConnectTimer();
      if (isClosed()) {
        rejectConnect(new Error('xAI Grok Voice socket was closed before setup.'));
        return;
      }
      try {
        await duplex.startCapture({
          targetSampleRate: 24000,
          onChunk: (pcm, rms) => {
            if (isClosed()) return;
            options.onInputLevel?.(rms);
            if (pcm.length > 0 && ws.readyState === WebSocket.OPEN) {
              sendJson({
                type: 'input_audio_buffer.append',
                audio: pcm16ToBase64(pcm),
              });
            }
          },
        });

        if (isClosed() || options.signal?.aborted) {
          rejectConnect(new Error('xAI Grok Voice connection was cancelled.'));
          return;
        }

        phase = 'open';
        sendJson(
          buildGrokSessionUpdate({
            instructions,
            voice,
            tools: VOICE_TOOL_DESCRIPTORS,
          }),
        );

        if (options.mode === 'audit-interview') {
          sendJson({
            type: 'response.create',
            response: {
              modalities: ['audio', 'text'],
            },
          });
        }

        options.onStateChange('listening');
        resolveConnect();
      } catch (err) {
        rejectConnect(err instanceof Error ? err : new Error('Failed to start microphone capture'));
      }
    };

    ws.onerror = () => {
      if (phase === 'connecting') {
        rejectConnect(new Error('Could not open xAI Grok Voice WebSocket connection.'));
      } else if (phase === 'open') {
        options.onError('xAI Grok Voice WebSocket encountered a connection error.');
      }
    };

    ws.onclose = () => {
      if (phase === 'connecting') {
        rejectConnect(new Error('xAI Grok Voice WebSocket closed before connecting.'));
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
    provider: 'grok',
    setMuted: (muted: boolean) => duplex.setMuted(muted),
    interrupt: () => {
      if (phase === 'closed') return;
      duplex.stopPlayback();
      transcripts.reset('assistant');
      sendJson({ type: 'response.cancel' });
      options.onOutputLevel?.(0);
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || phase !== 'open') return;
      sendJson({
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: trimmed }],
        },
      });
      sendJson({ type: 'response.create' });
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
