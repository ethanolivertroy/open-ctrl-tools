import type { VoiceTranscriptEntry } from './types';

export type TranscriptRole = 'user' | 'assistant';

type TranscriptTurnState =
  | { status: 'idle' }
  | { status: 'streaming'; id: string; role: TranscriptRole; text: string };

/**
 * Explicit state machine for streaming voice transcript turns.
 * Prevents overlapping active turns, stale IDs after turn completion/interrupt,
 * and unfinalized transcripts.
 */
export class VoiceTranscriptAccumulator {
  private state: TranscriptTurnState = { status: 'idle' };
  private seq = 0;

  private nextId(role: TranscriptRole): string {
    this.seq += 1;
    return `${role === 'assistant' ? 'asst' : 'user'}-${Date.now()}-${this.seq}`;
  }

  /**
   * Append or replace text for a role. Switching roles automatically finalizes
   * the previous role's turn first so two turns cannot be active simultaneously.
   */
  pushDelta(
    role: TranscriptRole,
    text: string,
    final: boolean,
    mode: 'append' | 'replace-on-final' = 'replace-on-final',
  ): VoiceTranscriptEntry[] {
    const emitted: VoiceTranscriptEntry[] = [];

    if (this.state.status === 'streaming' && this.state.role !== role) {
      emitted.push({
        id: this.state.id,
        role: this.state.role,
        text: this.state.text,
        final: true,
        timestamp: Date.now(),
      });
      this.state = { status: 'idle' };
    }

    const id = this.state.status === 'streaming' ? this.state.id : this.nextId(role);
    const nextText =
      this.state.status === 'streaming'
        ? final && mode === 'replace-on-final'
          ? text
          : this.state.text + text
        : text;

    emitted.push({
      id,
      role,
      text: nextText,
      final,
      timestamp: Date.now(),
    });

    this.state = final ? { status: 'idle' } : { status: 'streaming', id, role, text: nextText };
    return emitted;
  }

  /** Finalize any active streaming turn (e.g., on `turn_complete`). */
  finalizeActive(): VoiceTranscriptEntry | null {
    if (this.state.status !== 'streaming') return null;
    const entry: VoiceTranscriptEntry = {
      id: this.state.id,
      role: this.state.role,
      text: this.state.text,
      final: true,
      timestamp: Date.now(),
    };
    this.state = { status: 'idle' };
    return entry;
  }

  /** Drop active turn state without emitting (e.g., on barge-in / interrupt). */
  reset(role?: TranscriptRole): void {
    if (this.state.status === 'streaming' && (!role || this.state.role === role)) {
      this.state = { status: 'idle' };
    }
  }
}
