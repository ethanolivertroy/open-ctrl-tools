import { useCallback, useEffect, useState, type ChangeEvent } from 'react';
import { PROVIDERS, type ProviderId } from '@/lib/ai/providers';
import type { TransformersProgress } from '@/lib/ai/transformers-client';
import type { WebLLMProgress } from '@/lib/ai/webllm-client';
import {
  deleteProviderConfig,
  getProviderConfig,
  setProviderConfig,
} from '@/lib/storage/provider-store';

export type ProviderSetupTestStatus = 'idle' | 'testing' | 'success' | 'error';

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
  if (!maskedKey) return apiKey;
  const existing = await getProviderConfig(providerId);
  return existing?.apiKey || '';
}

async function loadOllamaModelOptions(baseUrl: string): Promise<ProviderModelOption[]> {
  const { listOllamaModels } = await import('@/lib/ai/ollama-client');
  const models = await listOllamaModels(baseUrl);
  return models.map((model) => ({ id: model.name, name: model.name }));
}

async function loadChromeAIAvailability() {
  const { getChromeAIStatus } = await import('@/lib/ai/chrome-ai-client');
  return getChromeAIStatus();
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
  const [selectedModel, setSelectedModel] = useState(provider.defaultModel);
  const [baseUrl, setBaseUrl] = useState('');
  const [testStatus, setTestStatus] = useState<ProviderSetupTestStatus>('idle');
  const [testError, setTestError] = useState<string | null>(null);
  const [hasExisting, setHasExisting] = useState(false);
  const [ollamaModels, setOllamaModels] = useState<ProviderModelOption[]>([]);
  const [downloadStatus, setDownloadStatus] = useState<TransformersProgress | null>(null);
  const [webllmStatus, setWebllmStatus] = useState<WebLLMProgress | null>(null);
  const [chromeAIStatus, setChromeAIStatus] = useState<'available' | 'downloadable' | 'unavailable' | 'checking'>('checking');

  const resetTestStatus = useCallback(() => {
    setTestStatus('idle');
    setTestError(null);
  }, []);

  const clearMaskedApiKey = useCallback(() => {
    setApiKey('');
    setMaskedKey(false);
  }, []);

  const downloadTransformersModel = useCallback(async () => {
    try {
      const { initTransformers } = await import('@/lib/ai/transformers-client');
      await initTransformers(selectedModel, setDownloadStatus);
    } catch {
      // Error status is surfaced through the progress callback.
    }
  }, [selectedModel]);

  const retryTransformersDownload = useCallback(() => {
    setDownloadStatus(null);
  }, []);

  const downloadWebllmModel = useCallback(async () => {
    try {
      const { initWebLLM } = await import('@/lib/ai/webllm-client');
      await initWebLLM(selectedModel, setWebllmStatus);
    } catch {
      // Error status is surfaced through the progress callback.
    }
  }, [selectedModel]);

  const retryWebllmDownload = useCallback(() => {
    setWebllmStatus(null);
  }, []);

  useEffect(() => {
    if (!isOpen) return;

    resetTestStatus();
    setShowKey(false);
    let cancelled = false;

    void (async () => {
      const config = await getProviderConfig(providerId);
      if (cancelled) return;

      if (config) {
        setHasExisting(true);
        setMaskedKey(true);
        setApiKey('••••••••••••••••••••••••••••••••');
        setSelectedModel(config.model);
        setBaseUrl(config.baseUrl || '');
      } else {
        setHasExisting(false);
        setMaskedKey(false);
        setApiKey('');
        setSelectedModel(provider.defaultModel);
        setBaseUrl('');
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

      if (providerId === 'chrome-ai') {
        setChromeAIStatus('checking');
        const status = await loadChromeAIAvailability();
        if (!cancelled) {
          setChromeAIStatus(status);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isOpen, providerId, provider.defaultModel, resetTestStatus]);

  const handleInputChange = useCallback((event: ChangeEvent<HTMLInputElement>) => {
    const value = event.target.value;
    if (value && !value.includes('•')) {
      setApiKey(value);
      setMaskedKey(false);
      resetTestStatus();
      return;
    }

    if (value === '') {
      setApiKey('');
      setMaskedKey(false);
      resetTestStatus();
    }
  }, [resetTestStatus]);

  const handleTest = useCallback(async () => {
    setTestStatus('testing');
    setTestError(null);

    try {
      if (providerId === 'transformers' || providerId === 'webllm') {
        const hasWebGPU = 'gpu' in navigator;
        if (providerId === 'webllm' && !hasWebGPU) {
          setTestStatus('error');
          setTestError('WebGPU is required for WebLLM but not available in this browser.');
          return;
        }

        setTestStatus('success');
        return;
      }

      if (providerId === 'chrome-ai') {
        const status = await loadChromeAIAvailability();
        if (status === 'unavailable') {
          setTestStatus('error');
          setTestError('Chrome Built-in AI is not available. Enable both flags: chrome://flags/#optimization-guide-on-device-model AND chrome://flags/#prompt-api-for-gemini-nano-multimodal-input');
          return;
        }

        setChromeAIStatus(status);
        setTestStatus('success');
        return;
      }

      if (providerId === 'ollama') {
        const url = baseUrl || 'http://localhost:11434';
        const models = await loadOllamaModelOptions(url);
        if (models.length === 0) {
          setTestStatus('error');
          setTestError('Ollama is running but no models found. Run: ollama pull llama3.2:3b');
          return;
        }

        setOllamaModels(models);
        setTestStatus('success');
        return;
      }

      const testKey = await getStoredProviderKey(providerId, apiKey, maskedKey);
      if (!testKey) {
        setTestStatus('error');
        setTestError('Add an API key before testing this provider.');
        return;
      }

      const response = await fetch('/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: 'Say "API key validated" in exactly 3 words.',
          apiKey: testKey,
          provider: providerId,
          model: selectedModel,
        }),
      });

      if (response.ok) {
        setTestStatus('success');
        return;
      }

      const data = await response.json().catch(() => ({}));
      setTestStatus('error');
      setTestError(data.error || `Request failed: ${response.status}`);
    } catch (error) {
      setTestStatus('error');
      setTestError(error instanceof Error ? error.message : 'Connection failed');
    }
  }, [apiKey, baseUrl, maskedKey, providerId, selectedModel]);

  const handleSave = useCallback(async () => {
    const keyToSave = await getStoredProviderKey(providerId, apiKey, maskedKey);
    if (!keyToSave && !provider.isLocal) return;

    await setProviderConfig({
      providerId,
      apiKey: keyToSave || undefined,
      model: selectedModel,
      baseUrl: providerId === 'ollama' ? baseUrl || undefined : undefined,
      isDefault: !hasExisting,
    });

    onConfigured?.();
    onClose();
  }, [
    apiKey,
    baseUrl,
    hasExisting,
    maskedKey,
    onClose,
    onConfigured,
    provider.isLocal,
    providerId,
    selectedModel,
  ]);

  const handleDelete = useCallback(async () => {
    await deleteProviderConfig(providerId);
    setHasExisting(false);
    setSelectedModel(provider.defaultModel);
    setBaseUrl('');
    clearMaskedApiKey();
    resetTestStatus();
    onConfigured?.();
  }, [
    clearMaskedApiKey,
    onConfigured,
    provider.defaultModel,
    providerId,
    resetTestStatus,
  ]);

  const canSave = provider.isLocal || maskedKey || apiKey.length > 0;
  const canTest = provider.isLocal || maskedKey || apiKey.length > 0;

  return {
    provider,
    apiKey,
    maskedKey,
    showKey,
    selectedModel,
    baseUrl,
    testStatus,
    testError,
    hasExisting,
    ollamaModels,
    downloadStatus,
    webllmStatus,
    chromeAIStatus,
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
    downloadTransformersModel,
    retryTransformersDownload,
    downloadWebllmModel,
    retryWebllmDownload,
  };
}
