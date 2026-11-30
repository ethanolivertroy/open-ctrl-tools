import {
  buildOpenAISessionUpdate,
  buildVoiceInstructions,
  getDefaultVoice,
  parseRealtimeServerEvent,
} from './protocol';
import { executeVoiceTool, VOICE_TOOL_DESCRIPTORS } from './voice-tools';
import { watchMicrophone } from './audio-io';
import { throwIfAborted } from './cancellation';
import { VoiceTranscriptAccumulator } from './transcript-accumulator';
import type { ActiveVoiceTransport, VoiceConnectionState, VoiceSessionStartOptions } from './types';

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
    // The meter is optional. Keep any acquired context registered for cleanup.
  }

  for (const track of stream.getTracks()) {
    pc.addTrack(track, stream);
  }

  let activity: VoiceConnectionState = 'connecting';
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let setupTimer: ReturnType<typeof setTimeout> | undefined;
  let responseGenerating = false;
  let outputPlaying = false;
  const report = (state: VoiceConnectionState) => {
    activity = state;
    if (!reconnectTimer) options.onStateChange(state);
  };
  const fail = (message: string) => {
    if (getPhase() === 'closed') return;
    void release();
    options.onError(message);
  };
  cleanups.push(() => {
    clearTimeout(reconnectTimer);
    clearTimeout(setupTimer);
  });

  const play = () => {
    if (getPhase() === 'closed') return;
    void remoteAudio.play().then(() => {
      if (getPhase() !== 'closed') options.onPlaybackBlocked?.(null);
    }).catch(() => {
      if (getPhase() !== 'closed') options.onPlaybackBlocked?.(play);
    });
  };
  pc.ontrack = (event) => {
    if (getPhase() === 'closed') return;
    remoteAudio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
    play();
  };
  let muted = options.initiallyMuted ?? false;
  const updateMicrophone = () => {
    for (const track of stream.getAudioTracks()) track.enabled = getPhase() === 'open' && !muted;
  };
  updateMicrophone();
  for (const track of stream.getAudioTracks()) {
    watchMicrophone(track, options.onCaptureInterrupted, () => fail('Microphone disconnected. Reconnect it and start again.'));
    cleanups.push(() => { track.onmute = track.onunmute = track.onended = null; });
  }

  pc.onconnectionstatechange = () => {
    if (getPhase() === 'closed') return;
    if (pc.connectionState === 'disconnected' && !reconnectTimer) {
      options.onStateChange('reconnecting');
      reconnectTimer = setTimeout(() => fail('Connection lost. Start again when your connection returns.'), 10000);
    } else if (pc.connectionState === 'connected' && reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = undefined;
      report(activity);
    } else if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
      fail('Connection lost. Start again when your connection returns.');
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
    sendEvent(
      buildOpenAISessionUpdate({
        instructions,
        voice,
        tools: VOICE_TOOL_DESCRIPTORS,
      }),
    );
  };

  dc.onmessage = (event) => {
    if (getPhase() === 'closed') return;
    let parsed: unknown;
    try {
      parsed = JSON.parse(String(event.data));
    } catch {
      return;
    }

    const type = (parsed as { type?: string } | null)?.type;
    if (type === 'response.created') responseGenerating = true;
    if (type === 'output_audio_buffer.started') {
      outputPlaying = true;
      report('speaking');
    } else if (type === 'output_audio_buffer.stopped' || type === 'output_audio_buffer.cleared') {
      outputPlaying = false;
      report('listening');
    }
    const events = parseRealtimeServerEvent(parsed);
    for (const evt of events) {
      if (getPhase() === 'closed') return;
      if (evt.kind === 'session_ready') {
        if (getPhase() === 'open') continue;
        clearTimeout(setupTimer);
        setPhase('open');
        updateMicrophone();
        if (options.mode === 'audit-interview') {
          sendEvent({
            type: 'response.create',
            response: {
              instructions: 'Greet the candidate concisely and ask the first assessment interview question.',
            },
          });
        }
        report('listening');
      } else if (evt.kind === 'interrupted') {
        transcripts.reset('assistant');
        report('listening');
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
        responseGenerating = false;
        if (finalized) options.onTranscript(finalized);
        if (!outputPlaying) report('listening');
      } else if (evt.kind === 'tool_call') {
        options.onToolActivity?.(evt.name);
        report('thinking');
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
            report('listening');
          });
      } else if (evt.kind === 'error') {
        const code = (parsed as { error?: { code?: string } }).error?.code;
        if (code !== 'response_cancel_not_active') fail(evt.message);
      }
    }
  };

  dc.onerror = dc.onclose = () => fail('OpenAI voice disconnected. Start again when your connection returns.');

  setupTimer = setTimeout(() => fail('Voice setup timed out. Try starting again.'), 20000);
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
    setMuted: (value: boolean) => {
      muted = value;
      updateMicrophone();
    },
    interrupt: () => {
      if (getPhase() === 'closed') return;
      transcripts.reset('assistant');
      if (responseGenerating) sendEvent({ type: 'response.cancel' });
      sendEvent({ type: 'output_audio_buffer.clear' });
      outputPlaying = false;
      report('listening');
    },
    sendTextTurn: (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || getPhase() !== 'open' || reconnectTimer || dc.readyState !== 'open') return false;
      const sent = sendEvent({
        type: 'conversation.item.create',
        item: {
          type: 'message',
          role: 'user',
          content: [{ type: 'input_text', text: trimmed }],
        },
      });
      if (!sent) return false;
      sendEvent({ type: 'response.create' });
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
      await release();
      options.onInputLevel?.(0);
      options.onOutputLevel?.(0);
      options.onStateChange('idle');
    },
  };
}
