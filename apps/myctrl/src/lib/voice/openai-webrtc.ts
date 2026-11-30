import {
  buildOpenAISessionUpdate,
  buildVoiceInstructions,
  getDefaultVoice,
  parseRealtimeServerEvent,
} from './protocol';
import { executeVoiceTool, VOICE_TOOL_DESCRIPTORS } from './voice-tools';
import { throwIfAborted } from './cancellation';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceSessionStartOptions } from './types';

type Cleanup = () => void | Promise<void>;
type WebRtcPhase = 'connecting' | 'open' | 'closed';

export async function startOpenAIWebRtcSession(
  ephemeralToken: string,
  options: VoiceSessionStartOptions,
): Promise<ActiveVoiceTransport> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Microphone access is unavailable in this browser.');
  }

  options.onStateChange('connecting');

  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  // The microphone is live from here on. Each resource registers how to let go
  // of itself, so a failure at any later step — a rejected SDP exchange, a
  // cancelled start — releases everything acquired so far, not just some of it.
  const cleanups: Cleanup[] = [() => stream.getTracks().forEach((t) => t.stop())];
  let phase: WebRtcPhase = 'connecting';

  const getPhase = () => phase;
  const setPhase = (next: WebRtcPhase) => {
    if (phase === 'closed') return;
    phase = next;
  };

  const release = async () => {
    if (phase === 'closed') return;
    phase = 'closed';
    for (const cleanup of [...cleanups].reverse()) {
      try {
        await cleanup();
      } catch {
        // Keep releasing the rest.
      }
    }
  };

  try {
    return await connect(ephemeralToken, options, stream, cleanups, release, getPhase, setPhase);
  } catch (err) {
    await release();
    throw err;
  }
}

async function connect(
  ephemeralToken: string,
  options: VoiceSessionStartOptions,
  stream: MediaStream,
  cleanups: Cleanup[],
  release: () => Promise<void>,
  getPhase: () => WebRtcPhase,
  setPhase: (next: WebRtcPhase) => void,
): Promise<ActiveVoiceTransport> {
  // The session may have been cancelled while the permission prompt was open.
  throwIfAborted(options.signal);

  const pc = new RTCPeerConnection();
  cleanups.push(() => pc.close());

  const remoteAudio = document.createElement('audio');
  remoteAudio.autoplay = true;
  remoteAudio.setAttribute('playsinline', 'true');
  cleanups.push(() => {
    remoteAudio.pause();
    remoteAudio.srcObject = null;
  });

  // Monitor local microphone RMS level for the waveform indicator.
  let audioCtx: AudioContext | null = null;
  let meterRaf = 0;
  cleanups.push(async () => {
    if (meterRaf) window.cancelAnimationFrame(meterRaf);
    meterRaf = 0;
    if (audioCtx) await audioCtx.close().catch(() => {});
  });
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    audioCtx = new AudioCtx();
    const src = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 256;
    src.connect(analyser);
    const dataArray = new Uint8Array(analyser.frequencyBinCount);
    const tick = () => {
      if (getPhase() === 'closed') return;
      analyser.getByteTimeDomainData(dataArray);
      let sum = 0;
      for (let i = 0; i < dataArray.length; i += 1) {
        const v = (dataArray[i] - 128) / 128;
        sum += v * v;
      }
      options.onInputLevel?.(Math.min(1, Math.sqrt(sum / dataArray.length) * 3.5));
      meterRaf = window.requestAnimationFrame(tick);
    };
    meterRaf = window.requestAnimationFrame(tick);
  } catch {
    audioCtx = null;
  }

  for (const track of stream.getTracks()) {
    pc.addTrack(track, stream);
  }

  pc.ontrack = (event) => {
    if (getPhase() === 'closed') return;
    const [remoteStream] = event.streams;
    if (remoteStream) {
      remoteAudio.srcObject = remoteStream;
      void remoteAudio.play().catch(() => {});
    }
  };

  pc.onconnectionstatechange = () => {
    if (getPhase() === 'closed') return;
    if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
      void release();
      options.onError('OpenAI Realtime WebRTC connection was lost.');
    } else if (pc.connectionState === 'closed') {
      void release();
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    }
  };

  const dc = pc.createDataChannel('oai-events');
  cleanups.push(() => dc.close());
  const voice = getDefaultVoice('openai', options.voice);
  const instructions = buildVoiceInstructions({
    mode: options.mode,
    frameworkId: options.frameworkId,
    controlSlug: options.controlSlug,
    controlTitle: options.controlTitle,
    assessmentQuestions: options.assessmentQuestions,
  });

  const transcripts = new VoiceTranscriptAccumulator();

  const sendEvent = (payload: unknown): boolean => {
    if (getPhase() === 'closed' || dc.readyState !== 'open') return false;
    dc.send(JSON.stringify(payload));
    return true;
  };

  dc.onopen = () => {
    if (getPhase() === 'closed') return;
    setPhase('open');
    sendEvent(
      buildOpenAISessionUpdate({
        instructions,
        voice,
        tools: VOICE_TOOL_DESCRIPTORS,
      }),
    );

    if (options.mode === 'audit-interview') {
      sendEvent({
        type: 'response.create',
        response: {
          instructions: 'Greet the candidate concisely and ask the first assessment interview question.',
        },
      });
    }

    options.onStateChange('listening');
  };

  dc.onmessage = (event) => {
    if (getPhase() === 'closed') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }

    const events = parseRealtimeServerEvent(parsed);
    for (const evt of events) {
      if (getPhase() === 'closed') return;
      if (evt.kind === 'session_ready') {
        options.onStateChange('listening');
      } else if (evt.kind === 'interrupted') {
        transcripts.reset('assistant');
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
          options.onStateChange('speaking');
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
            if (getPhase() === 'closed') return;
            sendEvent({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: evt.callId,
                output: JSON.stringify(result),
              },
            });
            sendEvent({ type: 'response.create' });
          })
          .catch((err) => {
            if (getPhase() === 'closed') return;
            const message = err instanceof Error ? err.message : `Tool ${evt.name} failed.`;
            sendEvent({
              type: 'conversation.item.create',
              item: {
                type: 'function_call_output',
                call_id: evt.callId,
                output: JSON.stringify({ error: message }),
              },
            });
            sendEvent({ type: 'response.create' });
            options.onStateChange('listening');
          });
      } else if (evt.kind === 'error') {
        options.onError(evt.message);
      }
    }
  };

  dc.onerror = () => {
    if (getPhase() === 'closed') return;
    void release();
    options.onError('OpenAI Realtime data channel closed unexpectedly.');
  };

  dc.onclose = () => {
    if (getPhase() === 'closed') return;
    void release();
    options.onInputLevel?.(0);
    options.onOutputLevel?.(0);
    options.onStateChange('idle');
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  const sdpResp = await fetch('/api/voice/openai-sdp', {
    method: 'POST',
    signal: options.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ephemeralToken,
      sdp: offer.sdp,
    }),
  });

  if (!sdpResp.ok) {
    const errJson = (await sdpResp.json().catch(() => ({}))) as { error?: string };
    throw new Error(errJson.error || `OpenAI WebRTC exchange failed (${sdpResp.status})`);
  }

  const answerSdp = await sdpResp.text();
  await pc.setRemoteDescription({ type: 'answer', sdp: answerSdp });

  return {
    provider: 'openai',
    setMuted: (muted: boolean) => {
      for (const track of stream.getAudioTracks()) {
        track.enabled = !muted;
      }
    },
    interrupt: () => {
      if (getPhase() === 'closed') return;
      transcripts.reset('assistant');
      sendEvent({ type: 'response.cancel' });
      options.onStateChange('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || getPhase() === 'closed' || dc.readyState !== 'open') return;
      const sent = sendEvent({
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: trimmed }],
        },
      });
      if (!sent) return;
      sendEvent({ type: 'response.create' });
      options.onTranscript({
        id: `user-${Date.now()}`,
        role: 'user',
        text: trimmed,
        final: true,
        timestamp: Date.now(),
      });
    },
    stop: async () => {
      await release();
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    },
  };
}
