import { useCallback, useEffect, useRef, useState } from 'react';
import type { ProviderId } from '@/lib/ai/providers';
import {
  getDefaultProvider,
  getEnabledProviders,
  migrateApiKeyToProviderConfig,
  PROVIDER_CONFIG_CHANGED_EVENT,
  setDefaultProvider,
} from '@/lib/storage/provider-store';
import type { ProviderConfigRecord } from '@/lib/storage-types';

interface UseConfiguredProvidersOptions {
  autoLoad?: boolean;
}

export function useConfiguredProviders({
  autoLoad = true,
}: UseConfiguredProvidersOptions = {}) {
  const [enabledProviders, setEnabledProviders] = useState<ProviderConfigRecord[]>([]);
  const [defaultProviderId, setDefaultProviderId] = useState<ProviderId | null>(null);
  const mountedRef = useRef(false);
  const requestIdRef = useRef(0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestIdRef.current += 1;
    };
  }, []);

  const loadProviders = useCallback(async () => {
    const requestId = ++requestIdRef.current;
    const isCurrent = () => mountedRef.current && requestIdRef.current === requestId;

    try {
      await migrateApiKeyToProviderConfig();
      if (!isCurrent()) return;

      const [enabled, defaultId] = await Promise.all([
        getEnabledProviders(),
        getDefaultProvider(),
      ]);
      if (!isCurrent()) return;

      setEnabledProviders(enabled);
      setDefaultProviderId(defaultId);
    } catch {
      // Preserve last known state on transient IndexedDB error
    }
  }, []);

  useEffect(() => {
    if (!autoLoad) return;
    void loadProviders();
  }, [autoLoad, loadProviders]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onChanged = () => {
      if (autoLoad) void loadProviders();
    };
    window.addEventListener(PROVIDER_CONFIG_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(PROVIDER_CONFIG_CHANGED_EVENT, onChanged);
  }, [autoLoad, loadProviders]);

  const selectDefaultProvider = useCallback(async (providerId: ProviderId) => {
    await setDefaultProvider(providerId);
    if (mountedRef.current) {
      setDefaultProviderId(providerId);
    }
  }, []);

  return {
    enabledProviders,
    defaultProviderId,
    loadProviders,
    selectDefaultProvider,
  };
}
