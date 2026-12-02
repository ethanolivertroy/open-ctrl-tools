import type { ProviderId } from './providers';

export function getServerEnvKey(provider: ProviderId): string | undefined {
  switch (provider) {
    case 'anthropic':
      return import.meta.env.ANTHROPIC_API_KEY || undefined;
    case 'openai':
      return import.meta.env.OPENAI_API_KEY || undefined;
    case 'grok':
      return import.meta.env.XAI_API_KEY || undefined;
    case 'gemini':
      return import.meta.env.GOOGLE_API_KEY || undefined;
    case 'openrouter':
      return import.meta.env.OPENROUTER_API_KEY || undefined;
    case 'opencode':
      return import.meta.env.OPENCODE_API_KEY || undefined;
    default:
      return undefined;
  }
}
