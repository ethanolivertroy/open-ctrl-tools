/**
 * Single owner of the GRCLanker open-chat / toggle-chat / open-settings handshake.
 *
 * A request is recorded as a single discriminated intent on `window` *before* the
 * event dispatch so that the lazily-mounted dock can consume it after loading,
 * even when no listener was attached at dispatch time, without conflicting flags.
 */

export const OPEN_AI_CHAT_EVENT = 'open-ai-chat';
export const TOGGLE_AI_CHAT_EVENT = 'toggle-ai-chat';
export const OPEN_AI_SETTINGS_EVENT = 'open-ai-settings';

export interface OpenAIChatDetail {
  prompt?: string;
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  tab?: 'chat' | 'voice';
  voiceMode?: 'copilot' | 'audit-interview';
  assessmentQuestions?: string[];
  newThread?: boolean;
}

export type PendingAIRequest =
  | { kind: 'open-chat'; detail?: OpenAIChatDetail }
  | { kind: 'toggle-chat'; detail?: OpenAIChatDetail; count: number; toggleConsumed?: boolean }
  | { kind: 'open-settings' };

declare global {
  interface Window {
    __myctrlPendingAIRequest?: PendingAIRequest;
  }
}

export function clearPendingAIRequests(): void {
  delete window.__myctrlPendingAIRequest;
}

export function requestOpenAIChat(detail?: OpenAIChatDetail): void {
  window.__myctrlPendingAIRequest = { kind: 'open-chat', detail };
  document.dispatchEvent(new CustomEvent<OpenAIChatDetail | undefined>(OPEN_AI_CHAT_EVENT, { detail }));
}

export function requestToggleAIChat(detail?: OpenAIChatDetail): void {
  const existing = window.__myctrlPendingAIRequest;
  if (existing?.kind === 'toggle-chat' && !existing.toggleConsumed) {
    const nextCount = existing.count + 1;
    if (nextCount % 2 === 0 && !detail) {
      delete window.__myctrlPendingAIRequest;
    } else {
      window.__myctrlPendingAIRequest = {
        kind: 'toggle-chat',
        detail: detail ?? existing.detail,
        count: nextCount,
      };
    }
  } else {
    window.__myctrlPendingAIRequest = { kind: 'toggle-chat', detail, count: 1 };
  }
  document.dispatchEvent(new CustomEvent<OpenAIChatDetail | undefined>(TOGGLE_AI_CHAT_EVENT, { detail }));
}

export function requestOpenAISettings(): void {
  window.__myctrlPendingAIRequest = { kind: 'open-settings' };
  document.dispatchEvent(new CustomEvent(OPEN_AI_SETTINGS_EVENT));
}

export function hasPendingAIChatRequest(): boolean {
  const pending = window.__myctrlPendingAIRequest;
  if (!pending) return false;
  if (pending.kind === 'open-chat') return true;
  return pending.kind === 'toggle-chat' && pending.detail !== undefined;
}

export function hasPendingAIToggleRequest(): boolean {
  const pending = window.__myctrlPendingAIRequest;
  return Boolean(pending?.kind === 'toggle-chat' && !pending.toggleConsumed && pending.count % 2 === 1);
}

export function hasPendingAISettingsRequest(): boolean {
  return window.__myctrlPendingAIRequest?.kind === 'open-settings';
}

export function consumePendingAIChatRequest(): OpenAIChatDetail | true | undefined {
  const pending = window.__myctrlPendingAIRequest;
  if (!pending) return undefined;
  if (pending.kind === 'open-chat') {
    delete window.__myctrlPendingAIRequest;
    return pending.detail ?? true;
  }
  if (pending.kind === 'toggle-chat' && pending.detail !== undefined) {
    const detail = pending.detail;
    if (pending.toggleConsumed) {
      delete window.__myctrlPendingAIRequest;
    } else {
      window.__myctrlPendingAIRequest = { ...pending, detail: undefined };
    }
    return detail;
  }
  return undefined;
}

export function consumePendingAIToggleRequest(): boolean {
  const pending = window.__myctrlPendingAIRequest;
  if (pending?.kind !== 'toggle-chat' || pending.toggleConsumed) return false;
  const active = pending.count % 2 === 1;
  if (pending.detail !== undefined) {
    window.__myctrlPendingAIRequest = { ...pending, toggleConsumed: true };
  } else {
    delete window.__myctrlPendingAIRequest;
  }
  return active;
}

export function consumePendingAISettingsRequest(): boolean {
  if (window.__myctrlPendingAIRequest?.kind !== 'open-settings') return false;
  delete window.__myctrlPendingAIRequest;
  return true;
}
