import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import { PROVIDERS, resolveStoredModelId, type ProviderId } from '@/lib/ai/providers';
import { clearPendingXaiLogin, readPendingXaiLogin } from '@/lib/ai/xai-pending-login';
import { cancelXaiWebLogin } from '@/lib/ai/xai-web-login';
import { resolveStoredGrokCredential } from '@/lib/services/xai-oauth-session';
import { streamServerProviderResponse } from '@/lib/services/server-provider-client';
import {
  deleteProviderConfig,
  getProviderConfig,
  setProviderConfig,
} from '@/lib/storage/provider-store';
import type { ProviderOAuthTokens } from '@/lib/storage-types';
import { useXaiOAuth } from './useXaiOAuth';

export type ProviderSetupTestStatus = 'idle' | 'testing' | 'success' | 'error';
export type ProviderSetupBusyAction = 'idle' | 'saving' | 'deleting' | 'disconnecting';
export type { XaiOAuthUiStatus } from './useXaiOAuth';

type TestState =
  | { status: 'idle'; error: null }
  | { status: 'testing'; error: null }
  | { status: 'success'; error: null }
  | { status: 'error'; error: string };

interface UseProviderSetupStateOptions {
  providerId: ProviderId;
  isOpen: boolean;
  onClose: () => void;
  onConfigured?: () => void;
}

type ProviderModelOption = {
  id: string;
  name: string;
};

async function getStoredProviderKey(
  providerId: ProviderId,
  apiKey: string,
  maskedKey: boolean,
): Promise<string> {
  if (!maskedKey && apiKey) return apiKey;
  const existing = await getProviderConfig(providerId);
  if (providerId === 'grok') {
    return (await resolveStoredGrokCredential(existing, undefined)) || '';
  }
  return existing?.apiKey || '';
}

async function loadOllamaModelOptions(baseUrl: string): Promise<ProviderModelOption[]> {
  const { listOllamaModels } = await import('@/lib/ai/ollama-client');
  const models = await listOllamaModels(baseUrl);
  return models.map((model) => ({ id: model.name, name: model.name }));
}

export function useProviderSetupState({
  providerId,
  isOpen,
  onClose,
  onConfigured,
}: UseProviderSetupStateOptions) {
  const provider = PROVIDERS[providerId];
  const [apiKey, setApiKey] = useState('');
  const [maskedKey, setMaskedKey] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [selectedModel, setSelectedModelState] = useState(provider.defaultModel);
  const [baseUrl, setBaseUrlState] = useState('');
  const [testState, setTestState] = useState<TestState>({ status: 'idle', error: null });
  const [busyAction, setBusyAction] = useState<ProviderSetupBusyAction>('idle');
  const [hasExisting, setHasExisting] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<ProviderModelOption[]>([]);
  const [hasOAuth, setHasOAuth] = useState(false);

  const testGenRef = useRef(0);
  const testAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const formRef = useRef({ apiKey, maskedKey, selectedModel, baseUrl });
  formRef.current = { apiKey, maskedKey, selectedModel, baseUrl };

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      testGenRef.current += 1;
      testAbortRef.current?.abort();
      testAbortRef.current = null;
    };
  }, []);

  const resetTestStatus = useCallback(() => {
    testGenRef.current += 1;
    testAbortRef.current?.abort();
    testAbortRef.current = null;
    setTestState({ status: 'idle', error: null });
  }, []);

  const persistGrokOAuth = useCallback(async (tokens: ProviderOAuthTokens) => {
    const existing = await getProviderConfig(providerId);
    const { apiKey: currentKey, maskedKey: isMasked, selectedModel: model, baseUrl: url } = formRef.current;
    const typedKey = isMasked ? existing?.apiKey : (currentKey || undefined);
    await setProviderConfig({
      providerId,
      apiKey: typedKey || existing?.apiKey,
      authType: 'oauth',
      oauth: tokens,
      model,
      baseUrl: url || existing?.baseUrl,
      isDefault: existing ? existing.isDefault : true,
    });
    if (mountedRef.current) {
      setHasOAuth(true);
      setHasExisting(true);
    }
    onConfigured?.();
  }, [onConfigured, providerId]);

  const {
    status: oauthStatus,
    device: oauthDevice,
    error: oauthError,
    start: startOauthFlow,
    reset: resetOauthFlow,
    invalidate: invalidateOauthFlow,
    markConnected: markOauthConnected,
  } = useXaiOAuth({ persistTokens: persistGrokOAuth });

  const clearMaskedApiKey = useCallback(() => {
    setApiKey('');
    setMaskedKey(false);
    setShowKey(false);
    resetTestStatus();
  }, [resetTestStatus]);

  const setSelectedModel = useCallback((model: string) => {
    setSelectedModelState(model);
    resetTestStatus();
  }, [resetTestStatus]);

  const setBaseUrl = useCallback((url: string) => {
    setBaseUrlState(url);
    resetTestStatus();
  }, [resetTestStatus]);

  useEffect(() => {
    if (!isOpen) {
      invalidateOauthFlow();
      resetTestStatus();
      return;
    }

    // Reset synchronously on providerId/open change so previous provider's fields never flash.
    resetTestStatus();
    setShowKey(false);
    setBusyAction('idle');
    setHasExisting(false);
    setHasOAuth(false);
    setMaskedKey(false);
    setApiKey('');
    setSelectedModelState(provider.defaultModel);
    setBaseUrlState('');
    setOllamaModels([]);
    resetOauthFlow();

    const pendingLogin = providerId === 'grok' ? readPendingXaiLogin() : null;
    let cancelled = false;

    void (async () => {
      const config = await getProviderConfig(providerId);
      if (cancelled) return;

      const oauthConnected = !!config?.oauth?.refreshToken;
      setHasOAuth(oauthConnected);
      if (oauthConnected) {
        if (pendingLogin) clearPendingXaiLogin();
        markOauthConnected();
      }

      if (config) {
        setHasExisting(true);
        setSelectedModelState(resolveStoredModelId(providerId, config.model));
        setBaseUrlState(config.baseUrl || '');
        if (config.apiKey) {
          setMaskedKey(true);
          setApiKey('••••••••••••••••••••••••••••••••');
        } else {
          setMaskedKey(false);
          setApiKey('');
        }
      }

      if (pendingLogin && !oauthConnected) {
        if (pendingLogin.model) setSelectedModelState(resolveStoredModelId('grok', pendingLogin.model));
        void startOauthFlow({ pending: pendingLogin });
      }

      if (providerId === 'ollama') {
        const url = config?.baseUrl || 'http://localhost:11434';
        try {
          const models = await loadOllamaModelOptions(url);
          if (!cancelled) {
            setOllamaModels(models);
          }
        } catch {
          if (!cancelled) {
            setOllamaModels([]);
          }
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [
    invalidateOauthFlow,
    isOpen,
    markOauthConnected,
    provider.defaultModel,
    providerId,
    resetOauthFlow,
    resetTestStatus,
    startOauthFlow,
  ]);

  const handleInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    if (maskedKey) {
      // Any edit against the masked placeholder clears it cleanly (or keeps newly typed non-bullet chars).
      const cleaned = value.replace(/•/g, '');
      setApiKey(cleaned);
      setMaskedKey(false);
      resetTestStatus();
      return;
    }

    setApiKey(value);
    resetTestStatus();
  }, [maskedKey, resetTestStatus]);

  const handleTest = useCallback(async () => {
    const gen = ++testGenRef.current;
    testAbortRef.current?.abort();
    const controller = new AbortController();
    testAbortRef.current = controller;
    const isCurrent = () => mountedRef.current && testGenRef.current === gen && !controller.signal.aborted;

    setTestState({ status: 'testing', error: null });

    try {
      if (providerId === 'ollama') {
        const url = baseUrl || 'http://localhost:11434';
        const models = await loadOllamaModelOptions(url);
        if (!isCurrent()) return;
        if (models.length === 0) {
          setTestState({
            status: 'error',
            error: 'Ollama is running but no models found. Run: ollama pull llama3.2:3b',
          });
          return;
        }

        setOllamaModels(models);
        setTestState({ status: 'success', error: null });
        return;
      }

      const testKey = await getStoredProviderKey(providerId, apiKey, maskedKey);
      if (!isCurrent()) return;
      if (!testKey) {
        setTestState({
          status: 'error',
          error: 'Add an API key before testing this provider.',
        });
        return;
      }

      await streamServerProviderResponse({
        prompt: 'Reply with exactly: API key validated',
        apiKey: testKey,
        provider: providerId,
        model: selectedModel,
        baseUrl: baseUrl || undefined,
        maxOutputTokens: 64,
        signal: controller.signal,
        systemPromptOverride: 'You are a connection test. Reply with exactly: API key validated',
      });

      if (!isCurrent()) return;
      setTestState({ status: 'success', error: null });
    } catch (error) {
      if (!isCurrent()) return;
      setTestState({
        status: 'error',
        error: error instanceof Error ? error.message : 'Connection failed',
      });
    } finally {
      if (testAbortRef.current === controller) {
        testAbortRef.current = null;
      }
    }
  }, [apiKey, baseUrl, maskedKey, providerId, selectedModel]);

  const handleXaiOAuthStart = useCallback(async () => {
    if (providerId !== 'grok' || busyAction !== 'idle') return;
    await startOauthFlow({ model: selectedModel });
  }, [busyAction, providerId, selectedModel, startOauthFlow]);

  const handleXaiOAuthCancel = useCallback(() => {
    if (providerId === 'grok') {
      clearPendingXaiLogin();
      cancelXaiWebLogin();
    }
    resetOauthFlow(hasOAuth ? 'connected' : 'idle');
  }, [hasOAuth, providerId, resetOauthFlow]);

  const handleClose = useCallback(() => {
    handleXaiOAuthCancel();
    onClose();
  }, [handleXaiOAuthCancel, onClose]);

  const handleXaiOAuthDisconnect = useCallback(async () => {
    if (busyAction !== 'idle') return;
    setBusyAction('disconnecting');
    invalidateOauthFlow();
    resetTestStatus();

    try {
      const existing = await getProviderConfig(providerId);
      if (!existing) {
        if (mountedRef.current) {
          setHasOAuth(false);
          resetOauthFlow();
        }
        return;
      }

      if (existing.apiKey || maskedKey || apiKey) {
        await setProviderConfig({
          providerId,
          apiKey: maskedKey ? existing.apiKey : (apiKey || existing.apiKey),
          authType: 'api-key',
          model: selectedModel,
          baseUrl: baseUrl || existing.baseUrl,
          isDefault: existing.isDefault,
        });
        if (mountedRef.current) {
          setHasOAuth(false);
          resetOauthFlow();
        }
        onConfigured?.();
        return;
      }

      await deleteProviderConfig(providerId);
      if (mountedRef.current) {
        setHasExisting(false);
        setHasOAuth(false);
        resetOauthFlow();
      }
      onConfigured?.();
    } finally {
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  }, [
    apiKey,
    baseUrl,
    busyAction,
    invalidateOauthFlow,
    maskedKey,
    onConfigured,
    providerId,
    resetOauthFlow,
    resetTestStatus,
    selectedModel,
  ]);

  const handleSave = useCallback(async () => {
    if (busyAction !== 'idle') return;
    setBusyAction('saving');
    try {
      const existing = await getProviderConfig(providerId);
      const typedKey = maskedKey ? (existing?.apiKey || '') : apiKey;
      const oauth = existing?.oauth;
      const oauthConnected = !!oauth?.refreshToken;
      if (!typedKey && !oauthConnected && !provider.isLocal && !provider.keyOptional) return;

      await setProviderConfig({
        providerId,
        apiKey: typedKey || undefined,
        authType: oauthConnected ? 'oauth' : typedKey ? 'api-key' : existing?.authType,
        oauth: oauthConnected ? oauth : undefined,
        model: selectedModel,
        baseUrl: baseUrl || undefined,
        isDefault: existing ? existing.isDefault : true,
      });

      onConfigured?.();
      handleClose();
    } finally {
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  }, [
    apiKey,
    baseUrl,
    busyAction,
    maskedKey,
    handleClose,
    onConfigured,
    provider.isLocal,
    provider.keyOptional,
    providerId,
    selectedModel,
  ]);

  const handleDelete = useCallback(async () => {
    if (busyAction !== 'idle') return;
    setBusyAction('deleting');
    handleXaiOAuthCancel();
    resetTestStatus();

    try {
      await deleteProviderConfig(providerId);
      if (mountedRef.current) {
        setHasExisting(false);
        setHasOAuth(false);
        setSelectedModelState(provider.defaultModel);
        setBaseUrlState('');
        clearMaskedApiKey();
      }
      onConfigured?.();
    } finally {
      if (mountedRef.current) {
        setBusyAction('idle');
      }
    }
  }, [
    busyAction,
    clearMaskedApiKey,
    handleXaiOAuthCancel,
    onConfigured,
    provider.defaultModel,
    providerId,
    resetTestStatus,
  ]);

  const canSave =
    busyAction === 'idle' &&
    (provider.isLocal || provider.keyOptional || maskedKey || apiKey.length > 0 || hasOAuth);
  const canTest =
    busyAction === 'idle' &&
    (provider.isLocal || provider.keyOptional || maskedKey || apiKey.length > 0 || hasOAuth);

  return {
    provider,
    apiKey,
    maskedKey,
    showKey,
    selectedModel,
    baseUrl,
    testStatus: testState.status as ProviderSetupTestStatus,
    testError: testState.error,
    busyAction,
    hasExisting,
    ollamaModels,
    hasOAuth,
    oauthStatus,
    oauthDevice,
    oauthError,
    canSave,
    canTest,
    setShowKey,
    setSelectedModel,
    setBaseUrl,
    handleInputChange,
    clearMaskedApiKey,
    handleTest,
    handleSave,
    handleDelete,
    handleClose,
    handleXaiOAuthStart,
    handleXaiOAuthCancel,
    handleXaiOAuthDisconnect,
  };
}
