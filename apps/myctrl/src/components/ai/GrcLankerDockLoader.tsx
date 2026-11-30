import * as React from 'react';
import {
  clearPendingAIRequests,
  consumePendingAISettingsRequest,
  hasPendingAIChatRequest,
  hasPendingAISettingsRequest,
  hasPendingAIToggleRequest,
  OPEN_AI_CHAT_EVENT,
  OPEN_AI_SETTINGS_EVENT,
  TOGGLE_AI_CHAT_EVENT,
} from '@/lib/ai-chat-events';

type DockComponent = typeof import('./GrcLankerDock')['GrcLankerDock'];
type VaultComponent = typeof import('./ProviderVault')['ProviderVault'];

interface GrcLankerDockLoaderProps {
  frameworkId?: string;
  controlSlug?: string;
  controlTitle?: string;
  assessmentQuestions?: string[];
}

type LoaderState =
  | { phase: 'idle' }
  | { phase: 'vault-loading' }
  | { phase: 'vault-open'; Vault: VaultComponent }
  | { phase: 'dock-loading'; openSettingsOnMount: boolean }
  | { phase: 'dock-mounted'; Dock: DockComponent; openSettingsOnMount: boolean };

export function GrcLankerDockLoader({
  frameworkId,
  controlSlug,
  controlTitle,
  assessmentQuestions,
}: GrcLankerDockLoaderProps) {
  const [state, setState] = React.useState<LoaderState>({ phase: 'idle' });
  const mountedRef = React.useRef(false);
  const dockPromiseRef = React.useRef<Promise<DockComponent | null> | null>(null);
  const vaultPromiseRef = React.useRef<Promise<VaultComponent | null> | null>(null);
  const stateRef = React.useRef<LoaderState>(state);
  stateRef.current = state;

  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const loadDock = React.useCallback((openSettingsOnMount = false) => {
    setState((prev) => {
      if (prev.phase === 'dock-mounted') return prev;
      if (prev.phase === 'dock-loading') {
        return {
          phase: 'dock-loading',
          openSettingsOnMount: prev.openSettingsOnMount || openSettingsOnMount,
        };
      }
      return { phase: 'dock-loading', openSettingsOnMount };
    });

    if (!dockPromiseRef.current) {
      dockPromiseRef.current = import('./GrcLankerDock')
        .then((module) => {
          if (mountedRef.current) {
            setState((prev) => ({
              phase: 'dock-mounted',
              Dock: module.GrcLankerDock,
              openSettingsOnMount:
                prev.phase === 'dock-loading' ? prev.openSettingsOnMount : openSettingsOnMount,
            }));
          }
          return module.GrcLankerDock;
        })
        .catch((error) => {
          dockPromiseRef.current = null;
          clearPendingAIRequests();
          console.error('GRCLanker dock failed to load:', error);
          if (mountedRef.current) {
            setState({ phase: 'idle' });
          }
          return null;
        });
    }
    return dockPromiseRef.current;
  }, []);

  const loadVault = React.useCallback(() => {
    setState((prev) => {
      if (prev.phase === 'dock-loading' || prev.phase === 'dock-mounted' || prev.phase === 'vault-open') {
        return prev;
      }
      return { phase: 'vault-loading' };
    });

    if (!vaultPromiseRef.current) {
      vaultPromiseRef.current = import('./ProviderVault')
        .then((module) => {
          if (mountedRef.current) {
            setState((prev) => {
              if (prev.phase === 'dock-loading' || prev.phase === 'dock-mounted') return prev;
              return { phase: 'vault-open', Vault: module.ProviderVault };
            });
          }
          return module.ProviderVault;
        })
        .catch((error) => {
          vaultPromiseRef.current = null;
          console.error('Provider vault failed to load:', error);
          if (mountedRef.current) {
            setState((prev) => (prev.phase === 'vault-loading' ? { phase: 'idle' } : prev));
          }
          return null;
        });
    } else {
      void vaultPromiseRef.current.then((Vault) => {
        if (!Vault || !mountedRef.current) return;
        setState((prev) => {
          if (prev.phase === 'dock-loading' || prev.phase === 'dock-mounted') return prev;
          return { phase: 'vault-open', Vault };
        });
      });
    }
    return vaultPromiseRef.current;
  }, []);

  React.useEffect(() => {
    const openChat = () => {
      void loadDock(false);
    };

    const toggleChat = () => {
      const current = stateRef.current.phase;
      if (current !== 'dock-loading' && current !== 'dock-mounted') {
        void loadDock(false);
      }
    };

    const openSettings = () => {
      const current = stateRef.current.phase;
      if (current === 'dock-mounted') {
        // Mounted GrcLankerDock listens directly to OPEN_AI_SETTINGS_EVENT.
        return;
      }
      if (current === 'dock-loading') {
        void loadDock(true);
        return;
      }
      consumePendingAISettingsRequest();
      void loadVault();
    };

    document.addEventListener(OPEN_AI_CHAT_EVENT, openChat);
    document.addEventListener(TOGGLE_AI_CHAT_EVENT, toggleChat);
    document.addEventListener(OPEN_AI_SETTINGS_EVENT, openSettings);

    if (hasPendingAIChatRequest() || hasPendingAIToggleRequest()) {
      void loadDock(hasPendingAISettingsRequest());
    } else if (hasPendingAISettingsRequest()) {
      openSettings();
    }

    return () => {
      document.removeEventListener(OPEN_AI_CHAT_EVENT, openChat);
      document.removeEventListener(TOGGLE_AI_CHAT_EVENT, toggleChat);
      document.removeEventListener(OPEN_AI_SETTINGS_EVENT, openSettings);
    };
  }, [loadDock, loadVault]);

  if (state.phase === 'dock-mounted') {
    const { Dock, openSettingsOnMount } = state;
    return (
      <Dock
        frameworkId={frameworkId}
        controlSlug={controlSlug}
        controlTitle={controlTitle}
        assessmentQuestions={assessmentQuestions}
        initialSettingsOpen={openSettingsOnMount}
      />
    );
  }

  if (state.phase === 'vault-open') {
    const { Vault } = state;
    return (
      <Vault
        isOpen={true}
        onClose={() => setState((prev) => (prev.phase === 'vault-open' ? { phase: 'idle' } : prev))}
      />
    );
  }

  return null;
}
