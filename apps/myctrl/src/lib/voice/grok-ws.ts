import { base64ToPcm16, pcm16ToBase64, PcmAudioDuplex } from './audio-io';
import {
  buildGrokSessionUpdate,
  buildVoiceInstructions,
  getDefaultVoice,
  GROK_REALTIME_WS_URL,
  parseRealtimeServerEvent,
} from './protocol';
import { executeVoiceTool, VOICE_TOOL_DESCRIPTORS } from './voice-tools';
import { socketSession } from './socket-session';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';


export async function startGrokWebSocketSession(
  ephemeralToken: string,
  wsUrl: string | undefined,
  options: VoiceSessionStartOptions,
  duplex = new PcmAudioDuplex(options.onPlaybackBlocked),
): Promise<ActiveVoiceTransport> {
  options.onStateChange('connecting');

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

  let responseInProgress = false;
  let discardAudio = false;
  const transcripts = new VoiceTranscriptAccumulator();

  const session = socketSession(ws, duplex, options, 'xAI Grok Voice', async () => {
    await duplex.startCapture({
      targetSampleRate: 24000,
      onCaptureInterrupted: options.onCaptureInterrupted,
      onEnded: () => session.fail('Microphone disconnected. Reconnect it and start again.'),
      onChunk: (pcm, rms) => {
        if (!session.ready()) return;
        options.onInputLevel?.(rms);
        if (pcm.length > 0 && ws.readyState === WebSocket.OPEN) {
          sendJson({
            type: 'input_audio_buffer.append',
            audio: pcm16ToBase64(pcm),
          });
        }
      },
    });
    if (session.closed() || options.signal?.aborted) return;
    sendJson(
      buildGrokSessionUpdate({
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

  // Bind message handler before ws.onopen sends session.update / response.create
  // so early frames are never dropped.
  ws.onmessage = (event) => {
    if (session.closed()) return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }

    const events = parseRealtimeServerEvent(parsed);
    for (const evt of events) {
      if (session.closed()) return;
      if (evt.kind === 'session_ready') {
        if (!session.confirm()) continue;
        if (options.mode === 'audit-interview') sendJson({ type: 'response.create' });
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
            if (session.closed()) return;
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
        session.fail(evt.message);
      }
    }
  };

  await session.wait();

  return {
    provider: 'grok',
    setMuted: (muted: boolean) => {
      duplex.setMuted(muted);
      // Give server-side voice detection an end to the last phrase when capture pauses.
      if (muted && session.ready()) sendJson({ type: 'input_audio_buffer.append', audio: pcm16ToBase64(new Int16Array(24000)) });
    },
    interrupt: () => {
      if (session.closed()) return;
      discardAudio = responseInProgress;
      duplex.stopPlayback();
      transcripts.reset('assistant');
      if (responseInProgress) sendJson({ type: 'response.cancel' });
      options.onOutputLevel?.(0);
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || !session.ready()) return false;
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
