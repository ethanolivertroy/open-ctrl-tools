import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OPEN_AI_CHAT_EVENT,
  OPEN_AI_SETTINGS_EVENT,
  TOGGLE_AI_CHAT_EVENT,
  clearPendingAIRequests,
  consumePendingAIChatRequest,
  consumePendingAISettingsRequest,
  consumePendingAIToggleRequest,
  hasPendingAIChatRequest,
  hasPendingAISettingsRequest,
  hasPendingAIToggleRequest,
  requestOpenAIChat,
  requestOpenAISettings,
  requestToggleAIChat,
} from '@/lib/ai-chat-events';

describe('ai-chat-events', () => {
  let dispatched: CustomEvent<unknown>[];
  let mockWindow: Record<string, unknown>;

  beforeEach(() => {
    dispatched = [];
    mockWindow = {};
    vi.stubGlobal('window', mockWindow);
    vi.stubGlobal('document', {
      dispatchEvent: vi.fn((event: CustomEvent<unknown>) => {
        dispatched.push(event);
        return true;
      }),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('records and consumes pending toggle request without detail', () => {
    expect(hasPendingAIToggleRequest()).toBe(false);
    expect(hasPendingAIChatRequest()).toBe(false);

    requestToggleAIChat();

    expect(hasPendingAIToggleRequest()).toBe(true);
    expect(hasPendingAIChatRequest()).toBe(false);
    expect(dispatched).toHaveLength(1);
    expect(dispatched[0]?.type).toBe(TOGGLE_AI_CHAT_EVENT);
    expect(dispatched[0]?.detail).toBeNull();

    expect(consumePendingAIToggleRequest()).toBe(true);
    expect(hasPendingAIToggleRequest()).toBe(false);
    expect(consumePendingAIToggleRequest()).toBe(false);
  });

  it('records both toggle and chat detail when toggled with context', () => {
    requestToggleAIChat({ frameworkId: 'nist-800-53-r5' });

    expect(hasPendingAIToggleRequest()).toBe(true);
    expect(hasPendingAIChatRequest()).toBe(true);
    expect(dispatched[0]?.type).toBe(TOGGLE_AI_CHAT_EVENT);
    expect(dispatched[0]?.detail).toEqual({ frameworkId: 'nist-800-53-r5' });

    expect(consumePendingAIToggleRequest()).toBe(true);
    expect(consumePendingAIChatRequest()).toEqual({ frameworkId: 'nist-800-53-r5' });
    expect(hasPendingAIToggleRequest()).toBe(false);
    expect(hasPendingAIChatRequest()).toBe(false);
  });

  it('records and consumes open chat and open settings requests', () => {
    requestOpenAIChat();
    expect(hasPendingAIChatRequest()).toBe(true);
    expect(dispatched[0]?.type).toBe(OPEN_AI_CHAT_EVENT);
    expect(consumePendingAIChatRequest()).toBe(true);
    expect(consumePendingAIChatRequest()).toBeUndefined();

    requestOpenAISettings();
    expect(hasPendingAISettingsRequest()).toBe(true);
    expect(dispatched[1]?.type).toBe(OPEN_AI_SETTINGS_EVENT);
    expect(consumePendingAISettingsRequest()).toBe(true);
    expect(consumePendingAISettingsRequest()).toBe(false);
  });

  it('cancels out even double-toggles and prevents conflicting pending intents from coexisting', () => {
    requestToggleAIChat();
    expect(hasPendingAIToggleRequest()).toBe(true);
    requestToggleAIChat();
    expect(hasPendingAIToggleRequest()).toBe(false);

    // Latest explicit intent supersedes any earlier pending intent
    requestOpenAIChat({ frameworkId: 'soc2' });
    expect(hasPendingAIChatRequest()).toBe(true);
    requestOpenAISettings();
    expect(hasPendingAISettingsRequest()).toBe(true);
    expect(hasPendingAIChatRequest()).toBe(false);

    clearPendingAIRequests();
    expect(hasPendingAISettingsRequest()).toBe(false);
    expect(hasPendingAIChatRequest()).toBe(false);
    expect(hasPendingAIToggleRequest()).toBe(false);
  });
});
