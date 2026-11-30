import { useCallback, useEffect, useRef, useState } from 'react';
import {
  getDefaultProvider,
  getProviderConfig,
  hasAnyProvider,
  migrateApiKeyToProviderConfig,
  PROVIDER_CONFIG_CHANGED_EVENT,
} from '@/lib/storage/provider-store';
import type { ProviderId } from '@/lib/ai/providers';

interface UseAIProviderStateOptions {
  initialHasProvider?: boolean | null;
  initialProvider?: ProviderId;
  loadActiveModel?: boolean;
}

export function useAIProviderState({
  initialHasProvider = false,
  initialProvider = 'anthropic',
  loadActiveModel = false,
}: UseAIProviderStateOptions = {}) {
  const [hasProvider, setHasProvider] = useState<boolean | null>(initialHasProvider);
  const [activeProvider, setActiveProvider] = useState<ProviderId>(initialProvider);
  const [activeModel, setActiveModel] = useState('');
  const [isVaultOpen, setIsVaultOpen] = useState(false);

  const mountedRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const refreshProviderState = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () => mountedRef.current && requestIdRef.current === requestId;

    try {
      await migrateApiKeyToProviderConfig();
      if (!isCurrent()) return;

      const [anyProvider, providerId] = await Promise.all([
        hasAnyProvider(),
        getDefaultProvider(),
      ]);
      if (!isCurrent()) return;

      if (!providerId) {
        setHasProvider(anyProvider);
        setActiveProvider(initialProvider);
        if (loadActiveModel) {
          setActiveModel('');
        }
        return;
      }

      const config = loadActiveModel ? await getProviderConfig(providerId) : null;
      if (!isCurrent()) return;

      setHasProvider(anyProvider);
      setActiveProvider(providerId);
      if (loadActiveModel) {
        setActiveModel(config?.model || '');
      }
    } catch {
      if (!isCurrent()) return;
      setHasProvider(false);
    }
  }, [initialProvider, loadActiveModel]);

  useEffect(() => {
    void refreshProviderState();
    if (typeof window === 'undefined') return;
    const handleProviderChange = () => {
      void refreshProviderState();
    };
    window.addEventListener(PROVIDER_CONFIG_CHANGED_EVENT, handleProviderChange);
    return () => {
      window.removeEventListener(PROVIDER_CONFIG_CHANGED_EVENT, handleProviderChange);
    };
  }, [refreshProviderState]);

  return {
    hasProvider,
    setHasProvider,
    activeProvider,
    setActiveProvider,
    activeModel,
    setActiveModel,
    isVaultOpen,
    setIsVaultOpen,
    refreshProviderState,
  };
}
