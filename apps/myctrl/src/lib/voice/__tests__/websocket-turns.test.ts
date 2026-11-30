import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PcmAudioDuplex } from '../audio-io';
import { startGeminiLiveSession } from '../gemini-live-ws';
import { startGrokWebSocketSession } from '../grok-ws';
import type { VoiceSessionStartOptions } from '../types';

vi.mock('../voice-tools', () => ({ VOICE_TOOL_DESCRIPTORS: [], executeVoiceTool: vi.fn() }));

class Socket {
  static OPEN = 1;
  static last: Socket;
  readyState = Socket.OPEN;
  send = vi.fn();
  close = vi.fn();
  onopen!: () => Promise<void>;
  onmessage!: (event: { data: string }) => void;
  constructor() { Socket.last = this; }
  receive(data: object) { this.onmessage({ data: JSON.stringify(data) }); }
}
afterEach(() => vi.unstubAllGlobals());

describe.each(['gemini', 'grok'] as const)('%s voice turns', provider => {
  function start(signal?: AbortSignal) {
    vi.stubGlobal('WebSocket', Socket);
    let onChunk!: (samples: Int16Array, level: number) => void;
    let drain!: () => void;
    const duplex = {
      startCapture: vi.fn(async (config: { onChunk: typeof onChunk }) => { onChunk = config.onChunk; }),
      stop: vi.fn(), setMuted: vi.fn(), stopPlayback: vi.fn(), enqueuePcm16: vi.fn(),
      whenPlaybackEnds: (callback: () => void) => { drain = callback; },
    };
    const o: VoiceSessionStartOptions = { provider, mode: 'audit-interview', initiallyMuted: true, signal,
      onStateChange: vi.fn(), onError: vi.fn(), onTranscript: vi.fn() };
    const audio = duplex as unknown as PcmAudioDuplex;
    const promise = provider === 'gemini' ? startGeminiLiveSession({ wsUrl: 'wss://test.invalid' }, o, audio)
      : startGrokWebSocketSession('ephemeral', undefined, o, audio);
    const socket = Socket.last;
    const ack = provider === 'gemini' ? { setupComplete: {} } : { type: 'session.updated' };
    const audioMessage = provider === 'gemini' ? { serverContent: { modelTurn: { parts: [{ inlineData: { data: 'AQI=' } }] } } }
      : { type: 'response.output_audio.delta', delta: 'AQI=' };
    const complete = provider === 'gemini' ? { serverContent: { turnComplete: true } } : { type: 'response.done' };
    return { promise, socket, ack, audioMessage, complete, o, duplex,
      chunk: () => onChunk(new Int16Array([1]), 0.1), drain: () => drain() };
  }

  it('waits for setup, starts one audit and keeps Interrupt until queued sound finishes', async () => {
    const c = start();
    await c.socket.onopen();
    c.chunk();
    expect(c.socket.send).toHaveBeenCalledTimes(1);
    expect(c.duplex.setMuted).toHaveBeenCalledWith(true);
    expect(c.o.onStateChange).toHaveBeenLastCalledWith('connecting');
    c.socket.receive(c.ack);
    const transport = await c.promise;
    expect(c.socket.send).toHaveBeenCalledTimes(2);
    c.socket.receive(c.ack);
    transport.setMuted(false);
    c.chunk();
    c.socket.receive(c.audioMessage);
    c.socket.receive(c.complete);
    await vi.waitFor(() => expect(c.duplex.enqueuePcm16).toHaveBeenCalledOnce());
    expect(c.o.onStateChange).toHaveBeenLastCalledWith('speaking');
    c.drain();
    expect(c.o.onStateChange).toHaveBeenLastCalledWith('listening');
    expect(c.socket.send).toHaveBeenCalledTimes(3);
    await transport.stop();
  });

  it('releases the socket and microphone if End precedes acknowledgement', async () => {
    const controller = new AbortController();
    const c = start(controller.signal);
    await c.socket.onopen();
    controller.abort();
    await expect(c.promise).rejects.toMatchObject({ name: 'AbortError' });
    expect(c.socket.close).toHaveBeenCalledOnce();
    expect(c.duplex.stop).toHaveBeenCalledOnce();
  });
});
