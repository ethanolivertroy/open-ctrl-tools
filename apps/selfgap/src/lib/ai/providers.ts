/**
 * AI Provider Registry
 *
 * Static registry of all supported AI providers with model configurations,
 * capabilities, and metadata. Used by the API endpoint to instantiate the
 * correct AI SDK provider and by the UI to display provider options.
 */

// ============================================================================
// Types
// ============================================================================

export interface ModelConfig {
  id: string;
  name: string;
  /** Whether this model reliably generates structured JSON output */
  supportsStructuredOutput: boolean;
  /** Context window size in tokens */
  contextWindow: number;
  /** Max output tokens */
  maxOutputTokens: number;
  /** Whether this model runs on a cloud service (e.g., Ollama Cloud) */
  isCloud?: boolean;
}

export interface ProviderConfig {
  id: ProviderId;
  name: string;
  /** Short description for the UI */
  description: string;
  /** Where to get an API key */
  docsUrl: string;
  /** Expected API key prefix for validation hints (e.g., "sk-") */
  keyPrefix?: string;
  /** Placeholder text for the API key input */
  keyPlaceholder?: string;
  /** Available models for this provider */
  models: ModelConfig[];
  /** Default model ID */
  defaultModel: string;
  /** Whether this provider runs locally (no API key needed) */
  isLocal?: boolean;
  /** Whether this provider runs in the browser (bypasses serverless endpoint) */
  isBrowserOnly?: boolean;
  /** Custom base URL support (for OpenRouter, self-hosted, etc.) */
  supportsBaseUrl?: boolean;
  /** Default base URL when the provider has a canonical endpoint */
  defaultBaseUrl?: string;
  /** Placeholder text for the optional base URL input */
  baseUrlPlaceholder?: string;
  /** Icon name from lucide-react */
  icon: string;
}

export type ProviderId =
  | 'anthropic'
  | 'openai'
  | 'grok'
  | 'gemini'
  | 'openrouter'
  | 'ollama'
  | 'transformers'
  | 'webllm'
  | 'chrome-ai';

// ============================================================================
// Provider Registry
// ============================================================================

export const PROVIDERS: Record<ProviderId, ProviderConfig> = {
  anthropic: {
    id: 'anthropic',
    name: 'Anthropic',
    description: 'Claude models — best at structured JSON and compliance reasoning',
    docsUrl: 'https://console.anthropic.com/',
    keyPrefix: 'sk-ant-',
    keyPlaceholder: 'sk-ant-api03-...',
    icon: 'Brain',
    defaultModel: 'claude-sonnet-4-20250514',
    models: [
      {
        id: 'claude-sonnet-4-20250514',
        name: 'Claude Sonnet 4',
        supportsStructuredOutput: true,
        contextWindow: 200000,
        maxOutputTokens: 8192,
      },
      {
        id: 'claude-haiku-3-5-20241022',
        name: 'Claude 3.5 Haiku',
        supportsStructuredOutput: true,
        contextWindow: 200000,
        maxOutputTokens: 8192,
      },
      {
        id: 'claude-opus-4-20250514',
        name: 'Claude Opus 4',
        supportsStructuredOutput: true,
        contextWindow: 200000,
        maxOutputTokens: 8192,
      },
    ],
  },

  openai: {
    id: 'openai',
    name: 'OpenAI',
    description: 'GPT models — fast and widely available',
    docsUrl: 'https://platform.openai.com/api-keys',
    keyPrefix: 'sk-',
    keyPlaceholder: 'sk-proj-...',
    icon: 'Zap',
    defaultModel: 'gpt-4o',
    models: [
      {
        id: 'gpt-4o',
        name: 'GPT-4o',
        supportsStructuredOutput: true,
        contextWindow: 128000,
        maxOutputTokens: 16384,
      },
      {
        id: 'gpt-4o-mini',
        name: 'GPT-4o Mini',
        supportsStructuredOutput: true,
        contextWindow: 128000,
        maxOutputTokens: 16384,
      },
      {
        id: 'o1',
        name: 'o1',
        supportsStructuredOutput: true,
        contextWindow: 200000,
        maxOutputTokens: 100000,
      },
    ],
  },

  grok: {
    id: 'grok',
    name: 'xAI Grok',
    description: 'Grok models via xAI — OpenAI-compatible API with regional endpoints',
    docsUrl: 'https://console.x.ai/',
    keyPlaceholder: 'Paste your XAI_API_KEY',
    icon: 'Sparkles',
    defaultBaseUrl: 'https://api.x.ai/v1',
    baseUrlPlaceholder: 'https://api.x.ai/v1',
    defaultModel: 'grok-4-0709',
    models: [
      {
        id: 'grok-4-0709',
        name: 'Grok 4',
        supportsStructuredOutput: true,
        contextWindow: 256000,
        maxOutputTokens: 16384,
      },
      {
        id: 'grok-4.20-reasoning',
        name: 'Grok 4.20 Reasoning',
        supportsStructuredOutput: true,
        contextWindow: 2000000,
        maxOutputTokens: 16384,
      },
    ],
  },

  gemini: {
    id: 'gemini',
    name: 'Google Gemini',
    description: 'Free tier available — 15 requests/minute',
    docsUrl: 'https://aistudio.google.com/apikey',
    keyPrefix: 'AI',
    keyPlaceholder: 'AIza...',
    icon: 'Gem',
    defaultModel: 'gemini-2.0-flash',
    models: [
      {
        id: 'gemini-2.0-flash',
        name: 'Gemini 2.0 Flash',
        supportsStructuredOutput: true,
        contextWindow: 1048576,
        maxOutputTokens: 8192,
      },
      {
        id: 'gemini-2.5-pro-preview-06-05',
        name: 'Gemini 2.5 Pro',
        supportsStructuredOutput: true,
        contextWindow: 1048576,
        maxOutputTokens: 65536,
      },
    ],
  },

  openrouter: {
    id: 'openrouter',
    name: 'OpenRouter',
    description: '100+ models with one API key — aggregate pricing',
    docsUrl: 'https://openrouter.ai/keys',
    keyPrefix: 'sk-or-',
    keyPlaceholder: 'sk-or-v1-...',
    icon: 'Route',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4',
    models: [
      {
        id: 'anthropic/claude-sonnet-4',
        name: 'Claude Sonnet 4 (via OR)',
        supportsStructuredOutput: true,
        contextWindow: 200000,
        maxOutputTokens: 8192,
      },
      {
        id: 'openai/gpt-4o',
        name: 'GPT-4o (via OR)',
        supportsStructuredOutput: true,
        contextWindow: 128000,
        maxOutputTokens: 16384,
      },
      {
        id: 'google/gemini-2.0-flash-001',
        name: 'Gemini 2.0 Flash (via OR)',
        supportsStructuredOutput: true,
        contextWindow: 1048576,
        maxOutputTokens: 8192,
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        name: 'Llama 3.3 70B (via OR)',
        supportsStructuredOutput: true,
        contextWindow: 131072,
        maxOutputTokens: 8192,
      },
      {
        id: 'deepseek/deepseek-chat-v3-0324',
        name: 'DeepSeek V3 (via OR)',
        supportsStructuredOutput: true,
        contextWindow: 65536,
        maxOutputTokens: 8192,
      },
    ],
  },

  ollama: {
    id: 'ollama',
    name: 'Ollama',
    description: 'Run models locally — no API key, no cost, full privacy',
    docsUrl: 'https://ollama.ai/download',
    icon: 'HardDrive',
    isLocal: true,
    isBrowserOnly: true,
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'llama3.2:3b',
    models: [
      // Populated dynamically via /api/tags
      {
        id: 'llama3.2:3b',
        name: 'Llama 3.2 (3B)',
        supportsStructuredOutput: false,
        contextWindow: 131072,
        maxOutputTokens: 8192,
      },
    ],
  },

  transformers: {
    id: 'transformers',
    name: 'In-Browser (Transformers.js)',
    description: 'Run models in the browser via WebGPU — no server, fully private',
    docsUrl: 'https://huggingface.co/docs/transformers.js',
    icon: 'Cpu',
    isLocal: true,
    isBrowserOnly: true,
    defaultModel: 'onnx-community/Qwen3.5-0.8B-ONNX',
    models: [
      {
        id: 'onnx-community/Qwen3.5-4B-ONNX',
        name: 'Qwen3.5 4B (best quality)',
        supportsStructuredOutput: true,
        contextWindow: 32768,
        maxOutputTokens: 4096,
      },
      {
        id: 'onnx-community/Qwen3.5-2B-ONNX',
        name: 'Qwen3.5 2B (balanced)',
        supportsStructuredOutput: true,
        contextWindow: 32768,
        maxOutputTokens: 4096,
      },
      {
        id: 'onnx-community/Qwen3.5-0.8B-ONNX',
        name: 'Qwen3.5 0.8B (recommended)',
        supportsStructuredOutput: false,
        contextWindow: 32768,
        maxOutputTokens: 2048,
      },
      {
        id: 'onnx-community/Qwen3-0.6B-ONNX',
        name: 'Qwen3 0.6B (lightweight)',
        supportsStructuredOutput: false,
        contextWindow: 32768,
        maxOutputTokens: 2048,
      },
      {
        id: 'onnx-community/granite-4.0-350m-ONNX-web',
        name: 'Granite 4.0 350M (fastest)',
        supportsStructuredOutput: false,
        contextWindow: 8192,
        maxOutputTokens: 2048,
      },
    ],
  },

  webllm: {
    id: 'webllm',
    name: 'In-Browser (WebLLM)',
    description: 'Run 3-8B models in the browser via WebGPU — structured JSON output capable',
    docsUrl: 'https://webllm.mlc.ai/',
    icon: 'Zap',
    isLocal: true,
    isBrowserOnly: true,
    defaultModel: 'Qwen3-4B-q4f16_1-MLC',
    models: [
      {
        id: 'Llama-3.2-3B-Instruct-q4f16_1-MLC',
        name: 'Llama 3.2 3B (2.3GB VRAM)',
        supportsStructuredOutput: true,
        contextWindow: 131072,
        maxOutputTokens: 4096,
      },
      {
        id: 'Qwen3-4B-q4f16_1-MLC',
        name: 'Qwen3 4B (3.4GB VRAM)',
        supportsStructuredOutput: true,
        contextWindow: 32768,
        maxOutputTokens: 4096,
      },
      {
        id: 'Phi-3.5-mini-instruct-q4f16_1-MLC',
        name: 'Phi-3.5 Mini 3.8B (3.7GB VRAM)',
        supportsStructuredOutput: true,
        contextWindow: 131072,
        maxOutputTokens: 4096,
      },
      {
        id: 'SmolLM2-1.7B-Instruct-q4f16_1-MLC',
        name: 'SmolLM2 1.7B (1.4GB VRAM)',
        supportsStructuredOutput: false,
        contextWindow: 8192,
        maxOutputTokens: 2048,
      },
    ],
  },

  'chrome-ai': {
    id: 'chrome-ai',
    name: 'Chrome Built-in AI',
    description: 'Uses Gemini Nano built into Chrome — zero download, instant',
    docsUrl: 'https://developer.chrome.com/docs/ai/built-in',
    icon: 'Globe',
    isLocal: true,
    isBrowserOnly: true,
    defaultModel: 'gemini-nano',
    models: [
      {
        id: 'gemini-nano',
        name: 'Gemini Nano (~4-6B)',
        supportsStructuredOutput: false,
        contextWindow: 6144,
        maxOutputTokens: 2048,
      },
    ],
  },
};

// ============================================================================
// Helpers
// ============================================================================

/** Get a flat list of all providers */
export function getAllProviders(): ProviderConfig[] {
  return Object.values(PROVIDERS);
}

/** Get providers that require an API key (server-side) */
export function getServerProviders(): ProviderConfig[] {
  return getAllProviders().filter(p => !p.isBrowserOnly);
}

/** Get providers that run in the browser */
export function getBrowserProviders(): ProviderConfig[] {
  return getAllProviders().filter(p => p.isBrowserOnly);
}

/** Get a specific provider by ID */
export function getProvider(id: ProviderId): ProviderConfig {
  return PROVIDERS[id];
}

/** Runtime guard for provider IDs loaded from storage */
export function isSupportedProviderId(value: string): value is ProviderId {
  return value in PROVIDERS;
}

/** Get the default model for a provider */
export function getDefaultModel(providerId: ProviderId): ModelConfig {
  const provider = PROVIDERS[providerId];
  return provider.models.find(m => m.id === provider.defaultModel) || provider.models[0];
}

/** Get a specific model config for a provider */
export function getModelConfig(providerId: ProviderId, modelId?: string | null): ModelConfig | undefined {
  const provider = PROVIDERS[providerId];
  if (!modelId) {
    return getDefaultModel(providerId);
  }

  return provider.models.find(model => model.id === modelId) || provider.models[0];
}

/** Get the default model ID for a provider */
export function getDefaultModelId(providerId: ProviderId): string {
  return getDefaultModel(providerId).id;
}

/** Get the default base URL for a provider, if it has one */
export function getDefaultBaseUrl(providerId: ProviderId): string | undefined {
  return PROVIDERS[providerId].defaultBaseUrl;
}

/** Find which provider an API key belongs to based on prefix */
export function detectProviderFromKey(key: string): ProviderId | null {
  if (key.startsWith('sk-ant-')) return 'anthropic';
  if (key.startsWith('sk-or-')) return 'openrouter';
  if (key.startsWith('AIza')) return 'gemini';
  if (key.startsWith('sk-')) return 'openai'; // Must be after sk-ant- and sk-or-
  return null;
}
