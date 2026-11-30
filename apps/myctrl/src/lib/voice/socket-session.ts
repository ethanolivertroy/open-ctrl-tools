import { raceAbort } from './cancellation';
import type { PcmAudioDuplex } from './audio-io';
import type { VoiceSessionStartOptions } from './types';

/** The socket, microphone, and provider configuration must all be ready before accepting turns. */
export function socketSession(
  ws: WebSocket,
  duplex: PcmAudioDuplex,
  options: VoiceSessionStartOptions,
  name: string,
  setup: () => Promise<void>,
) {
  let phase: 'connecting' | 'configuring' | 'ready' | 'closed' = 'connecting';
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const acknowledged = new Promise<void>((onReady, onFailure) => {
    resolve = onReady;
    reject = onFailure;
  });
  const timeout = () => reject(new Error(`${name} did not connect. Check your connection and try again.`));
  let timer = setTimeout(timeout, 12000);

  const close = async () => {
    if (phase === 'closed') return;
    clearTimeout(timer);
    phase = 'closed';
    ws.onmessage = ws.onerror = ws.onclose = ws.onopen = null;
    ws.close();
    await duplex.stop();
  };
  const fail = (message: string) => {
    if (phase === 'closed') return;
    if (phase === 'ready') {
      void close();
      options.onError(message);
    } else {
      reject(new Error(message));
    }
  };
  ws.onclose = ws.onerror = () => fail(`${name} disconnected. Start again when your connection returns.`);
  ws.onopen = async () => {
    clearTimeout(timer); // Allow time for the user's microphone permission prompt.
    if (phase !== 'connecting') return;
    phase = 'configuring';
    try {
      await setup();
      if (phase === 'configuring') timer = setTimeout(timeout, 12000);
    } catch (error) {
      fail(error instanceof Error ? error.message : 'Microphone setup failed.');
    }
  };
  duplex.setMuted(options.initiallyMuted ?? false);
  return {
    ready: () => phase === 'ready' && ws.readyState === WebSocket.OPEN,
    closed: () => phase === 'closed',
    confirm() {
      if (phase !== 'configuring') return false;
      clearTimeout(timer);
      phase = 'ready';
      resolve();
      return true;
    },
    fail,
    close,
    async wait() {
      try { await raceAbort(acknowledged, options.signal); }
      catch (error) { await close(); throw error; }
    },
  };
}
