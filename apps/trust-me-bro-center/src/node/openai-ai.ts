import type { AiBinding } from '../chatbot';

export interface OpenAiCompatibleConfig {
  /** Base URL of an OpenAI-compatible API, e.g. `http://ollama:11434/v1` or `https://api.openai.com/v1`. */
  baseUrl: string;
  model: string;
  apiKey?: string;
  timeoutMs?: number;
}

/**
 * Adapts any OpenAI-compatible `/chat/completions` endpoint (Ollama, vLLM, LiteLLM,
 * Azure OpenAI, OpenAI) to the `AiBinding` interface used by `src/chatbot.ts`.
 */
export class OpenAiCompatibleAi implements AiBinding {
  private readonly endpoint: string;
  private readonly timeoutMs: number;

  constructor(
    private readonly config: OpenAiCompatibleConfig,
    private readonly fetcher: typeof fetch = fetch
  ) {
    const trimmed = config.baseUrl.replace(/\/+$/, '');
    this.endpoint = trimmed.endsWith('/chat/completions') ? trimmed : `${trimmed}/chat/completions`;
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async run(_model: string, input: Record<string, unknown>): Promise<{ response: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const headers: Record<string, string> = { 'content-type': 'application/json' };
      if (this.config.apiKey) headers.authorization = `Bearer ${this.config.apiKey}`;
      const response = await this.fetcher(this.endpoint, {
        method: 'POST',
        headers,
        signal: controller.signal,
        body: JSON.stringify({
          model: this.config.model,
          messages: input.messages ?? [],
          max_tokens: typeof input.max_tokens === 'number' ? input.max_tokens : 320,
          temperature: 0.2
        })
      });
      if (!response.ok) {
        throw new Error(`AI provider returned ${response.status}`);
      }
      const payload = await response.json() as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const content = payload.choices?.[0]?.message?.content ?? '';
      return { response: content };
    } finally {
      clearTimeout(timer);
    }
  }
}
