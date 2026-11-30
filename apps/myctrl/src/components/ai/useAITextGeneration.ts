import { useCallback, useEffect, useReducer, useRef } from 'react';
import type { AIContext } from '@/lib/ai-data-context';
import type { ConversationTurn } from '@/lib/ai/conversation';
import { PROVIDERS, type ProviderId } from '@/lib/ai/providers';
import { generateTextWithProvider } from '@/lib/services/ai-text-generation';
import { getProviderConfig } from '@/lib/storage/provider-store';

export type AITextStreamStatus = 'idle' | 'streaming' | 'complete' | 'error';

type TextGenState =
  | { status: 'idle'; response: string; error: null; statusMessage: null }
  | { status: 'streaming'; response: string; error: null; statusMessage: string | null }
  | { status: 'complete'; response: string; error: null; statusMessage: null }
  | { status: 'error'; response: string; error: string; statusMessage: null };

type TextGenAction =
  | { type: 'start'; statusMessage: string | null }
  | { type: 'status-message'; message: string | null }
  | { type: 'chunk'; content: string }
  | { type: 'complete'; text: string }
  | { type: 'abort' }
  | { type: 'error'; message: string }
  | { type: 'clear' }
  | { type: 'hydrate'; content: string };

function textGenReducer(state: TextGenState, action: TextGenAction): TextGenState {
  switch (action.type) {
    case 'start':
      return { status: 'streaming', response: '', error: null, statusMessage: action.statusMessage };
    case 'status-message':
      if (state.status !== 'streaming') return state;
      return { ...state, statusMessage: action.message };
    case 'chunk':
      if (state.status !== 'streaming') return state;
      return { ...state, response: action.content };
    case 'complete':
      return { status: 'complete', response: action.text, error: null, statusMessage: null };
    case 'abort':
      return { status: 'idle', response: state.response, error: null, statusMessage: null };
    case 'error':
      return { status: 'error', response: state.response, error: action.message, statusMessage: null };
    case 'clear':
      return { status: 'idle', response: '', error: null, statusMessage: null };
    case 'hydrate':
      return action.content
        ? { status: 'complete', response: action.content, error: null, statusMessage: null }
        : { status: 'idle', response: '', error: null, statusMessage: null };
  }
}

interface UseAITextGenerationOptions {
  activeProvider: ProviderId;
  systemPrompt: string;
  context?: AIContext;
  defaultModel?: string;
  maxOutputTokens?: number;
  reasoningEffort?: 'low' | 'medium' | 'high';
  timeoutMs?: number;
  getInitialStatusMessage?: (providerId: ProviderId, providerName: string) => string | null;
  getTimeoutMessage?: (providerName: string) => string;
}

export function useAITextGeneration({
  activeProvider,
  systemPrompt,
  context,
  defaultModel,
  maxOutputTokens,
  reasoningEffort,
  timeoutMs,
  getInitialStatusMessage,
  getTimeoutMessage,
}: UseAITextGenerationOptions) {
  const [state, dispatch] = useReducer(textGenReducer, {
    status: 'idle',
    response: '',
    error: null,
    statusMessage: null,
  });
  const abortRef = useRef<AbortController | null>(null);
  const requestIdRef = useRef(0);
  const inFlightRef = useRef(false);

  useEffect(() => {
    return () => {
      requestIdRef.current += 1;
      inFlightRef.current = false;
      abortRef.current?.abort();
      abortRef.current = null;
    };
  }, []);

  const stopStreaming = useCallback(() => {
    requestIdRef.current += 1;
    inFlightRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'abort' });
  }, []);

  const clearOutput = useCallback(() => {
    requestIdRef.current += 1;
    inFlightRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'clear' });
  }, []);

  const hydrateResponse = useCallback((content: string) => {
    requestIdRef.current += 1;
    inFlightRef.current = false;
    abortRef.current?.abort();
    abortRef.current = null;
    dispatch({ type: 'hydrate', content });
  }, []);

  const requestText = useCallback(async (
    prompt: string,
    options?: { conversation?: ConversationTurn[] },
  ): Promise<string | null> => {
    if (!prompt.trim() || inFlightRef.current) {
      return null;
    }

    const requestId = ++requestIdRef.current;
    const isCurrent = () => requestIdRef.current === requestId;
    const controller = new AbortController();
    abortRef.current?.abort();
    abortRef.current = controller;
    inFlightRef.current = true;

    const providerName = PROVIDERS[activeProvider]?.name || activeProvider;
    dispatch({
      type: 'start',
      statusMessage: getInitialStatusMessage?.(activeProvider, providerName) ?? null,
    });

    try {
      const providerConfig = await getProviderConfig(activeProvider);
      if (!isCurrent() || controller.signal.aborted) {
        return null;
      }

      const text = await generateTextWithProvider({
        provider: activeProvider,
        providerConfig,
        prompt,
        systemPrompt,
        context,
        signal: controller.signal,
        defaultModel,
        maxOutputTokens,
        conversation: options?.conversation,
        reasoningEffort,
        timeoutMs,
        timeoutMessage: getTimeoutMessage?.(providerName),
        onStatusMessage: (message) => {
          if (isCurrent()) dispatch({ type: 'status-message', message });
        },
        onChunk: (content) => {
          if (isCurrent()) dispatch({ type: 'chunk', content });
        },
      });

      if (!isCurrent()) return null;
      inFlightRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;
      dispatch({ type: 'complete', text });
      return text;
    } catch (err) {
      if (!isCurrent()) return null;
      inFlightRef.current = false;
      if (abortRef.current === controller) abortRef.current = null;

      if (err instanceof Error && err.name === 'AbortError') {
        dispatch({ type: 'abort' });
        return null;
      }

      dispatch({
        type: 'error',
        message: err instanceof Error ? err.message : 'An error occurred',
      });
      return null;
    }
  }, [
    activeProvider,
    context,
    defaultModel,
    reasoningEffort,
    getInitialStatusMessage,
    getTimeoutMessage,
    maxOutputTokens,
    systemPrompt,
    timeoutMs,
  ]);

  return {
    streamStatus: state.status as AITextStreamStatus,
    response: state.response,
    error: state.error,
    statusMessage: state.statusMessage,
    requestText,
    stopStreaming,
    clearOutput,
    hydrateResponse,
  };
}
