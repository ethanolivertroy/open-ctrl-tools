import { isSupportedProviderId, type ProviderId } from '@/lib/ai/providers';
import { isLocalProvider, resolveProviderExecution } from '@/lib/services/provider-runtime';
import { getEnabledProviders, migrateApiKeyToProviderConfig } from '@/lib/storage/provider-store';
import type { VoiceProviderId } from './protocol';
import type {
  ActiveVoiceTransport,
  EphemeralVoiceSessionResponse,
  VoiceSessionStartOptions,
} from './types';
import { startOpenAIWebRtcSession } from './openai-webrtc';
import { startGrokWebSocketSession } from './grok-ws';
import { startGeminiLiveSession } from './gemini-live-ws';
import { isBrowserSpeechSupported, startBrowserSpeechSession } from './browser-speech';
import { PcmAudioDuplex } from './audio-io';
import { createAbortError, throwIfAborted } from './cancellation';

export async function getVoiceAvailability(signal: AbortSignal) {
  await migrateApiKeyToProviderConfig();
  const request = new AbortController();
  const cancel = () => request.abort();
  throwIfAborted(signal);
  signal.addEventListener('abort', cancel, { once: true });
  const timer = setTimeout(cancel, 5000);
  const [saved, hosted] = await Promise.all([
    getEnabledProviders(),
    fetch('/api/voice/session', { signal: request.signal })
      .then(async response => response.ok ? (await response.json()).providers : [])
      .catch(() => [])
      .finally(() => { clearTimeout(timer); signal.removeEventListener('abort', cancel); }),
  ]);
  const providers = new Set<ProviderId>(saved.filter(p =>
    isLocalProvider(p.providerId) || p.apiKey?.trim() || (p.providerId === 'grok' && p.oauth?.refreshToken),
  ).map(p => p.providerId));
  for (const id of Array.isArray(hosted) ? hosted : []) {
    if (isSupportedProviderId(id)) providers.add(id);
  }
  const preferred = saved.find(p => p.isDefault)?.providerId;
  const textProvider = preferred && providers.has(preferred) ? preferred : [...providers][0];
  const supported = new Set<VoiceProviderId>();
  if (typeof navigator.mediaDevices?.getUserMedia === 'function') {
    if (typeof RTCPeerConnection !== 'undefined') supported.add('openai');
    for (const id of ['grok', 'gemini'] as const) {
      if (typeof AudioContext !== 'undefined' && typeof WebSocket !== 'undefined') supported.add(id);
    }
  }
  if (window.isSecureContext && isBrowserSpeechSupported()) supported.add('browser');
  const ready = new Set([...supported].filter(id => id === 'browser' ? !!textProvider : providers.has(id)));
  const preferredVoice = preferred === 'openai' || preferred === 'grok' || preferred === 'gemini'
    ? preferred : [...ready][0];
  return { ready, supported, textProvider, preferred: preferredVoice && ready.has(preferredVoice) ? preferredVoice : [...ready][0] ?? [...supported][0] ?? 'browser' };
}

export async function startVoiceSession(
  options: VoiceSessionStartOptions,
): Promise<ActiveVoiceTransport> {
  throwIfAborted(options.signal);
  const duplex = options.provider === 'grok' || options.provider === 'gemini'
    ? new PcmAudioDuplex(options.onPlaybackBlocked) : undefined;
  const cancelAudio = () => { void duplex?.stop(); };
  options.signal?.addEventListener('abort', cancelAudio, { once: true });
  try {
    duplex?.prepareAudio();
    const transport = await connectVoiceTransport(options, duplex);
    if (options.signal?.aborted) {
      await transport.stop();
      throw createAbortError();
    }
    return transport;
  } catch (error) {
    await duplex?.stop();
    throw error;
  } finally {
    options.signal?.removeEventListener('abort', cancelAudio);
  }
}

async function connectVoiceTransport(
  options: VoiceSessionStartOptions,
  duplex?: PcmAudioDuplex,
): Promise<ActiveVoiceTransport> {
  throwIfAborted(options.signal);

  if (options.provider === 'browser') {
    return startBrowserSpeechSession(options);
  }

  let resolvedApiKey = options.apiKey?.trim();
  if (!resolvedApiKey) {
    const execution = await resolveProviderExecution({
      providerId: options.provider,
      includeApiKey: true,
    });
    resolvedApiKey = execution.apiKey;
  }

  throwIfAborted(options.signal);
  const resp = await fetch('/api/voice/session', {
    method: 'POST',
    signal: options.signal,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      provider: options.provider,
      apiKey: resolvedApiKey,
      voice: options.voice,
    }),
  });

  if (!resp.ok) {
    const errJson = (await resp.json().catch(() => ({}))) as { error?: string; details?: string };
    throw new Error(errJson.error || `Failed to initialize ${options.provider} voice session.`);
  }

  const session = (await resp.json()) as EphemeralVoiceSessionResponse;
  throwIfAborted(options.signal);

  if (session.provider === 'openai') {
    if (!session.ephemeralToken) {
      throw new Error('OpenAI voice session missing ephemeral token.');
    }
    return startOpenAIWebRtcSession(session.ephemeralToken, options);
  }

  if (session.provider === 'grok') {
    if (!session.ephemeralToken) {
      throw new Error('xAI Grok voice session missing ephemeral token.');
    }
    return startGrokWebSocketSession(session.ephemeralToken, session.wsUrl, options, duplex);
  }

  return startGeminiLiveSession(
    {
      wsUrl: session.wsUrl,
      model: session.model,
      directApiKey: session.wsUrl ? undefined : resolvedApiKey,
    },
    options,
    duplex,
  );
}
