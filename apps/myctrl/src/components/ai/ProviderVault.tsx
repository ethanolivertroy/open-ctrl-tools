/**
 * ProviderVault Component
 *
 * Settings panel listing all supported AI providers.
 */

import { useEffect, useState } from 'react';
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from '@/components/ui/sheet';
import { ProviderCatalogList } from './ProviderCatalogList';
import { readPendingXaiLogin } from '@/lib/ai/xai-pending-login';

interface ProviderVaultProps {
  isOpen: boolean;
  onClose: () => void;
  onProvidersChanged?: () => void;
}

export function ProviderVault({
  isOpen,
  onClose,
  onProvidersChanged,
}: ProviderVaultProps) {
  const [returningToGrok] = useState(() => typeof window !== 'undefined' &&
    (new URLSearchParams(location.search).get('myctrl-open') === 'grok' || !!readPendingXaiLogin()));
  useEffect(() => {
    if (!isOpen || !returningToGrok) return;
    const url = new URL(location.href);
    if (url.searchParams.get('myctrl-open') === 'grok') {
      url.searchParams.delete('myctrl-open');
      history.replaceState(history.state, '', url);
    }
  }, [isOpen, returningToGrok]);

  return (
    <Sheet open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <SheetContent side="right" className="w-full sm:max-w-lg overflow-y-auto">
        <SheetHeader>
          <SheetTitle>AI Providers</SheetTitle>
          <SheetDescription>
            Configure one or more AI providers. Your keys are stored locally.
          </SheetDescription>
        </SheetHeader>

        <div className="mt-6">
          <ProviderCatalogList
            autoLoad={isOpen}
            initialProvider={returningToGrok ? 'grok' : null}
            onProvidersChanged={onProvidersChanged}
          />
        </div>
      </SheetContent>
    </Sheet>
  );
}

export default ProviderVault;
