import { describe, expect, it } from 'vitest';
import { VoiceTranscriptAccumulator } from '../transcript-accumulator';

describe('VoiceTranscriptAccumulator', () => {
  it('reuses id across non-final deltas and resets after final', () => {
    const acc = new VoiceTranscriptAccumulator();
    const [e1] = acc.pushDelta('assistant', 'Hello ', false, 'replace-on-final');
    const [e2] = acc.pushDelta('assistant', 'world', false, 'replace-on-final');
    const [e3] = acc.pushDelta('assistant', 'Hello world!', true, 'replace-on-final');
    const [e4] = acc.pushDelta('assistant', 'Next turn', false, 'replace-on-final');

    expect(e1.id).toBe(e2.id);
    expect(e2.text).toBe('Hello world');
    expect(e3.id).toBe(e1.id);
    expect(e3.text).toBe('Hello world!');
    expect(e3.final).toBe(true);
    expect(e4.id).not.toBe(e1.id);
  });

  it('finalizes previous role when role switches', () => {
    const acc = new VoiceTranscriptAccumulator();
    const [u1] = acc.pushDelta('user', 'Hi there', false, 'append');
    const emitted = acc.pushDelta('assistant', 'Hello', false, 'append');

    expect(emitted).toHaveLength(2);
    expect(emitted[0]).toMatchObject({ id: u1.id, role: 'user', text: 'Hi there', final: true });
    expect(emitted[1]).toMatchObject({ role: 'assistant', text: 'Hello', final: false });
  });

  it('finalizes active turn on turn_complete and clears state', () => {
    const acc = new VoiceTranscriptAccumulator();
    const [a1] = acc.pushDelta('assistant', 'Done soon', false, 'append');
    const finalized = acc.finalizeActive();
    expect(finalized).toMatchObject({ id: a1.id, role: 'assistant', text: 'Done soon', final: true });
    expect(acc.finalizeActive()).toBeNull();
  });

  it('drops active turn on reset(role)', () => {
    const acc = new VoiceTranscriptAccumulator();
    const [a1] = acc.pushDelta('assistant', 'Partial', false, 'replace-on-final');
    acc.reset('assistant');
    const [a2] = acc.pushDelta('assistant', 'Fresh', false, 'replace-on-final');
    expect(a2.id).not.toBe(a1.id);
    expect(a2.text).toBe('Fresh');
  });
});
