import { useCallback, useEffect, useRef, useState } from 'react';
import {
  runXaiDeviceLoginFlow,
  type XaiDeviceAuthorization,
} from '@/lib/ai/xai-oauth';
import { XAI_WEB_CLIENT_ID } from '@/lib/ai/xai-oauth-protocol';
import { clearPendingXaiLogin, type PendingXaiLogin } from '@/lib/ai/xai-pending-login';
import { beginXaiWebLogin } from '@/lib/ai/xai-web-login';
import type { ProviderOAuthTokens } from '@/lib/storage-types';

export type XaiOAuthUiStatus = 'idle' | 'starting' | 'waiting' | 'connected' | 'error';

type XaiOAuthState =
  | { status: 'idle'; device: null; error: null }
  | { status: 'starting'; device: null; error: null }
  | { status: 'waiting'; device: XaiDeviceAuthorization; error: null }
  | { status: 'connected'; device: null; error: null }
  | { status: 'error'; device: null; error: string };

interface UseXaiOAuthOptions {
  /** Persist the tokens; the hook flips to `connected` only after this resolves. */
  persistTokens: (tokens: ProviderOAuthTokens) => Promise<void>;
}

/**
 * UI state for xAI web and device-code sign-in.
 * Uses a generation counter + AbortController (cleaned up on unmount) so closing
 * the setup sheet or cancelling immediately stops network polling and timers.
 */
export function useXaiOAuth({ persistTokens }: UseXaiOAuthOptions) {
  const [state, setState] = useState<XaiOAuthState>({ status: 'idle', device: null, error: null });
  const generation = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const persistRef = useRef(persistTokens);
  persistRef.current = persistTokens;

  const abortActiveFlow = useCallback(() => {
    generation.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortActiveFlow();
    };
  }, [abortActiveFlow]);

  /** Abandon any in-flight poll without touching the visible state. */
  const invalidate = useCallback(() => {
    abortActiveFlow();
  }, [abortActiveFlow]);

  /** Abandon any in-flight poll and reset the visible state. */
  const reset = useCallback((nextStatus: 'idle' | 'connected' = 'idle') => {
    abortActiveFlow();
    if (!mountedRef.current) return;
    setState(
      nextStatus === 'connected'
        ? { status: 'connected', device: null, error: null }
        : { status: 'idle', device: null, error: null },
    );
  }, [abortActiveFlow]);

  /** Reflect an already-persisted session (e.g. loaded from storage). */
  const markConnected = useCallback(() => {
    abortActiveFlow();
    if (!mountedRef.current) return;
    setState({ status: 'connected', device: null, error: null });
  }, [abortActiveFlow]);

  const start = useCallback(async ({ pending, model }: { pending?: PendingXaiLogin; model?: string } = {}) => {
    abortActiveFlow();
    const gen = generation.current;
    const controller = new AbortController();
    abortRef.current = controller;
    const isLive = () => mountedRef.current && generation.current === gen && !controller.signal.aborted;

    setState({ status: 'starting', device: null, error: null });

    try {
      if (!pending && XAI_WEB_CLIENT_ID) {
        await beginXaiWebLogin(XAI_WEB_CLIENT_ID, model, controller.signal);
        // Back from the consent screen may restore this document from Safari's page cache.
        if (isLive()) setState({ status: 'idle', device: null, error: null });
        return;
      }
      const result = await runXaiDeviceLoginFlow({
        signal: controller.signal,
        pending,
        model,
        onDevice: (nextDevice) => {
          if (!isLive()) return;
          setState({ status: 'waiting', device: nextDevice, error: null });
        },
      });

      if (!isLive() || result.status === 'cancelled') return;

      if (result.status === 'complete') {
        await persistRef.current(result.tokens);
        if (!isLive()) return;
        setState({ status: 'connected', device: null, error: null });
        return;
      }

      setState({ status: 'error', device: null, error: result.message });
    } catch (err) {
      if (!isLive()) return;
      setState({
        status: 'error',
        device: null,
        error: err instanceof Error ? err.message : 'Could not start X Premium sign-in.',
      });
    } finally {
      if (abortRef.current === controller) {
        clearPendingXaiLogin();
        abortRef.current = null;
      }
    }
  }, [abortActiveFlow]);

  return {
    status: state.status as XaiOAuthUiStatus,
    device: state.device,
    error: state.error,
    start,
    reset,
    invalidate,
    markConnected,
  };
}
