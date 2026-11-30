import { useCallback, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import {
  Brain,
  Zap,
  Gem,
  Route,
  HardDrive,
  Cpu,
  Globe,
  Sparkles,
  CheckCircle,
  Circle,
  Star,
  ChevronRight,
} from 'lucide-react';
import { isOllamaCloud } from '@/lib/ai/ollama-utils';
import { getAllProviders, type ProviderId } from '@/lib/ai/providers';
import { ProviderSetup } from './ProviderSetup';
import { useConfiguredProviders } from './useConfiguredProviders';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Brain,
  Zap,
  Gem,
  Route,
  HardDrive,
  Cpu,
  Globe,
  Sparkles,
};

interface ProviderCatalogListProps {
  autoLoad?: boolean;
  onProvidersChanged?: () => void;
  calloutClassName?: string;
}

export function ProviderCatalogList({
  autoLoad = true,
  onProvidersChanged,
  calloutClassName = 'mt-6 bg-green-500/5 border-green-500/20',
}: ProviderCatalogListProps) {
  const [setupProvider, setSetupProvider] = useState<ProviderId | null>(null);
  const {
    enabledProviders,
    defaultProviderId,
    loadProviders,
    selectDefaultProvider,
  } = useConfiguredProviders({ autoLoad });
  const configuredProviders = new Map(
    enabledProviders.map((config) => [config.providerId, config]),
  );

  const handleConfigured = useCallback(() => {
    void loadProviders();
    onProvidersChanged?.();
  }, [loadProviders, onProvidersChanged]);

  const handleSetDefault = useCallback(async (providerId: ProviderId) => {
    await selectDefaultProvider(providerId);
    onProvidersChanged?.();
  }, [onProvidersChanged, selectDefaultProvider]);

  return (
    <>
      <div className="space-y-3">
        {getAllProviders().map((provider) => {
          const config = configuredProviders.get(provider.id);
          const isConfigured = !!config;
          const isDefault = provider.id === defaultProviderId;
          const Icon = ICON_MAP[provider.icon] || Circle;
          const model = config
            ? provider.models.find((item) => item.id === config.model)
            : null;

          return (
            <Card
              key={provider.id}
              className={`cursor-pointer transition-colors hover:bg-muted/30 ${
                isConfigured ? 'border-border' : 'border-border/50 opacity-70'
              }`}
              onClick={() => setSetupProvider(provider.id)}
            >
              <CardContent className="p-4">
                <div className="flex items-center gap-3">
                  <div
                    className={`p-2 rounded-lg ${
                      isConfigured
                        ? 'bg-primary/10 text-primary'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-medium text-sm">{provider.name}</span>
                      {isDefault && (
                        <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-primary/10 text-primary font-medium flex items-center gap-0.5">
                          <Star className="w-2.5 h-2.5 fill-current" />
                          Default
                        </span>
                      )}
                      {provider.id === 'chrome-ai' ? (
                        <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-500 font-medium">
                          Zero download
                        </span>
                      ) : provider.isLocal && (() => {
                        const isCloudModel = model?.isCloud
                          || !!(config?.model && /cloud/i.test(config.model))
                          || (
                            provider.id === 'ollama'
                            && !!config?.baseUrl
                            && isOllamaCloud(config.baseUrl)
                          );
                        return isCloudModel ? (
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-purple-500/10 text-purple-500 font-medium">
                            Cloud
                          </span>
                        ) : (
                          <span className="text-[11px] px-1.5 py-0.5 rounded-full bg-green-500/10 text-green-500 font-medium">
                            Local
                          </span>
                        );
                      })()}
                    </div>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isConfigured ? model?.name || config.model : provider.description}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {isConfigured && !isDefault && (
                      <button
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          void handleSetDefault(provider.id);
                        }}
                        className="text-xs text-muted-foreground hover:text-primary transition-colors px-2 py-1 rounded hover:bg-muted"
                        title="Set as default"
                      >
                        Set default
                      </button>
                    )}
                    {isConfigured ? (
                      <CheckCircle className="w-4 h-4 text-green-500" />
                    ) : (
                      <ChevronRight className="w-4 h-4 text-muted-foreground" />
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <Card className={calloutClassName}>
        <CardContent className="p-4">
          <h4 className="text-sm font-medium text-green-500 mb-1">Free Options</h4>
          <p className="text-xs text-muted-foreground">
            <strong>Google Gemini</strong> offers 15 free requests/minute.{' '}
            <strong>Ollama</strong> and <strong>Transformers.js</strong> run locally with zero
            cost.
          </p>
        </CardContent>
      </Card>

      {setupProvider && (
        <ProviderSetup
          providerId={setupProvider}
          isOpen={!!setupProvider}
          onClose={() => setSetupProvider(null)}
          onConfigured={handleConfigured}
        />
      )}
    </>
  );
}
