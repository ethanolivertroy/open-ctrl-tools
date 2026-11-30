import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { startBrowserSpeechSession } from '../browser-speech';
import { generateTextWithProvider } from '@/lib/services/ai-text-generation';
import type { VoiceSessionStartOptions } from '../types';

vi.mock('@/lib/services/ai-text-generation', () => ({ generateTextWithProvider: vi.fn(async () => 'A short reply') }));

class Recognition {
  static last: Recognition;
  onresult!: (event: { resultIndex: number; results: { 0: { transcript: string }; isFinal: boolean }[] }) => void;
  onaudiostart!: () => void;
  onerror!: (event: { error: string }) => void;
  start = vi.fn();
  abort = vi.fn();
  stop = vi.fn();
  constructor() { Recognition.last = this; }
  result(transcript: string, isFinal: boolean) {
    this.onresult({ resultIndex: 0, results: [{ 0: { transcript }, isFinal }] });
  }
}
const synthesis = { speak: vi.fn(), cancel: vi.fn() };
function options(overrides: Partial<VoiceSessionStartOptions> = {}): VoiceSessionStartOptions {
  return { provider: 'browser', textProvider: 'anthropic', onTranscript: vi.fn(),
    onStateChange: vi.fn(), onPlaybackBlocked: vi.fn(), onMicrophoneError: vi.fn(), onError: vi.fn(), ...overrides };
}
beforeEach(() => {
  vi.clearAllMocks();
  vi.stubGlobal('window', { SpeechRecognition: Recognition, speechSynthesis: synthesis });
  vi.stubGlobal('SpeechSynthesisUtterance', class { constructor(readonly text: string) {} });
  vi.stubGlobal('navigator', { language: 'en-US' });
});
afterEach(() => { vi.unstubAllGlobals(); });

it('waits for audio, finalizes the same row and excludes the assistant from recognition', async () => {
  const o = options();
  const transport = await startBrowserSpeechSession(o);
  expect(o.onStateChange).toHaveBeenLastCalledWith('connecting');
  const recognizer = Recognition.last;
  recognizer.onaudiostart();
  expect(o.onStateChange).toHaveBeenLastCalledWith('listening');
  recognizer.result('What', false);
  recognizer.result('What evidence?', true);
  const [[draft], [final]] = vi.mocked(o.onTranscript).mock.calls;
  expect(final).toMatchObject({ id: draft.id, final: true, text: 'What evidence?' });
  await vi.waitFor(() => expect(synthesis.speak).toHaveBeenCalledOnce());
  recognizer.result('A short reply', true);
  expect(generateTextWithProvider).toHaveBeenCalledOnce();
  expect(recognizer.abort).toHaveBeenCalledOnce();
  await transport.stop();
});

it('waits for a user turn and replays the reply when speaker playback fails', async () => {
  const o = options({ initiallyMuted: true });
  const transport = await startBrowserSpeechSession(o);
  expect(synthesis.speak).not.toHaveBeenCalled();
  expect(o.onTranscript).not.toHaveBeenCalled();
  transport.sendTextTurn?.('Explain this control.');
  await vi.waitFor(() => expect(synthesis.speak).toHaveBeenCalledOnce());
  synthesis.speak.mock.lastCall![0].onerror();
  const retry = vi.mocked(o.onPlaybackBlocked!).mock.lastCall![0];
  expect(retry).toBeTypeOf('function');
  retry!();
  expect(synthesis.speak.mock.lastCall![0].text).toBe('A short reply');
  expect(o.onTranscript).toHaveBeenCalledTimes(2);
  await transport.stop();
  retry!();
  expect(synthesis.speak).toHaveBeenCalledTimes(2);
});

it('allows typed replies with a denied microphone and retries capture in the same session', async () => {
  const o = options();
  const transport = await startBrowserSpeechSession(o);
  Recognition.last.onerror({ error: 'not-allowed' });
  expect(o.onStateChange).toHaveBeenLastCalledWith('mic-unavailable');
  expect(transport.sendTextTurn?.('Which role?')).toBe(true);
  await vi.waitFor(() => expect(synthesis.speak).toHaveBeenCalledOnce());
  synthesis.speak.mock.lastCall![0].onend();
  transport.retryMicrophone?.();
  Recognition.last.onaudiostart();
  expect(o.onStateChange).toHaveBeenLastCalledWith('listening');
  await transport.stop();
});

it('flushes final recognition when a tap-to-talk turn finishes', async () => {
  const o = options({ initiallyMuted: true });
  const transport = await startBrowserSpeechSession(o);
  transport.setMuted(false);
  const rec = Recognition.last;
  rec.onaudiostart();
  rec.result('Evidence', false);
  transport.setMuted(true);
  expect(rec.stop).toHaveBeenCalledOnce();
  rec.result('Evidence owners?', true);
  expect(generateTextWithProvider).toHaveBeenCalledWith(expect.objectContaining({ prompt: 'Evidence owners?' }));
  await transport.stop();
});
