import type { ProviderId } from '../ai/providers';
import type { VoiceMode, VoiceProviderId } from './protocol';

export type VoiceConnectionState =
  | 'idle'
  | 'connecting'
  | 'mic-unavailable'
  | 'reconnecting'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'error';

export interface VoiceTranscriptEntry {
  id: string;
  role: 'user' | 'assistant' | 'tool';
  text: string;
  final: boolean;
  timestamp: number;
}

export interface VoiceSessionStartOptions {
  provider: VoiceProviderId;
  mode: VoiceMode;
  voice?: string;
  apiKey?: string;
  textProvider?: ProviderId;
  initiallyMuted?: boolean;
  onCaptureInterrupted?: (interrupted: boolean) => void;
  onMicrophoneError?: (message: string | null) => void;
  onPlaybackBlocked?: (retry: (() => void) | null) => void;
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
  /**
   * Aborts a session that is still connecting. Transports release whatever
   * they have acquired (microphone, sockets) and reject with an AbortError.
   */
  signal?: AbortSignal;
  onStateChange: (state: VoiceConnectionState) => void;
  onTranscript: (entry: VoiceTranscriptEntry) => void;
  onToolActivity?: (label: string) => void;
  onInputLevel?: (level: number) => void;
  onOutputLevel?: (level: number) => void;
  onError: (message: string) => void;
}

export interface ActiveVoiceTransport {
  readonly provider: VoiceProviderId;
  setMuted: (muted: boolean) => void;
  interrupt: () => void;
  retryMicrophone?: () => void;
  sendTextTurn?: (text: string) => boolean;
  stop: () => Promise<void>;
}

export interface EphemeralVoiceSessionResponse {
  provider: Exclude<VoiceProviderId, 'browser'>;
  transport: 'webrtc' | 'websocket';
  model: string;
  voice: string;
  wsUrl?: string;
  ephemeralToken?: string;
  directApiKey?: string;
  expiresAt?: string | number;
}
