export const prerender = false; // Mark as serverless function

import type { APIRoute } from 'astro';
import { streamText } from 'ai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createOpenAI } from '@ai-sdk/openai';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { z } from 'zod';
import { adaptPromptForProvider } from '@/lib/ai/prompt-adapters';
import {
  getDefaultBaseUrl,
  getDefaultModelId,
  type ProviderId,
} from '@/lib/ai/providers';

// Request validation schema — expanded for multi-provider support
export const GenerationRequestSchema = z.object({
  prompt: z.string().min(1).max(5000),
  context: z.object({
    frameworkId: z.string().optional(),
    controlId: z.string().optional(),
    family: z.string().optional(),
    assessmentId: z.string().optional(),
    baseline: z.string().optional(),
    systemName: z.string().optional(),
  }).optional(),
  includeUserData: z.boolean().default(false),
  userData: z.object({
    favorites: z.array(z.string()).optional(),
    noteCount: z.number().optional(),
    recentlyViewed: z.array(z.string()).optional(),
  }).optional(),
  // User-provided API key (BYOK)
  apiKey: z.string().optional(),
  // Multi-provider fields
  provider: z.enum(['anthropic', 'openai', 'grok', 'gemini', 'openrouter']).default('anthropic'),
  model: z.string().optional(),
  maxOutputTokens: z.number().int().min(1).max(4096).optional(),
  // Optional custom system prompt (for co-pilot/assessment mode — skips ViewSchema catalog prompt)
  systemPromptOverride: z.string().max(10000).optional(),
});

/**
 * Create an AI SDK LanguageModel from provider + model + apiKey.
 * The endpoint accepts request-scoped BYOK credentials only.
 */
function createProviderModel(
  provider: ProviderId,
  apiKey: string,
  model?: string,
) {
  switch (provider) {
    case 'openai': {
      const openai = createOpenAI({ apiKey });
      return openai(model || getDefaultModelId('openai'));
    }

    case 'grok': {
      const grok = createOpenAI({
        apiKey,
        baseURL: getDefaultBaseUrl('grok'),
      });
      return grok(model || getDefaultModelId('grok'));
    }

    case 'gemini': {
      const google = createGoogleGenerativeAI({ apiKey });
      return google(model || getDefaultModelId('gemini'));
    }

    case 'openrouter': {
      // OpenRouter uses its fixed OpenAI-compatible API endpoint.
      const openrouter = createOpenAI({
        apiKey,
        baseURL: getDefaultBaseUrl('openrouter'),
      });
      return openrouter(model || getDefaultModelId('openrouter'));
    }

    case 'anthropic':
    default: {
      const anthropic = createAnthropic({ apiKey });
      return anthropic(model || getDefaultModelId('anthropic'));
    }
  }
}

/**
 * Resolve only a request-scoped user key. Server environment keys are never
 * exposed through this unauthenticated endpoint.
 */
export function resolveRequestApiKey(userApiKey?: string): string | null {
  return userApiKey && userApiKey.length > 0 ? userApiKey : null;
}

export const POST: APIRoute = async ({ request }) => {
  try {
    // Parse and validate request
    const body = await request.json();
    const parseResult = GenerationRequestSchema.safeParse(body);

    if (!parseResult.success) {
      return new Response(
        JSON.stringify({ error: 'Invalid request', details: parseResult.error.issues }),
        { status: 400, headers: { 'Content-Type': 'application/json' } }
      );
    }

    const {
      prompt,
      context,
      includeUserData,
      userData,
      apiKey: userApiKey,
      provider,
      model,
      maxOutputTokens,
      systemPromptOverride,
    } = parseResult.data;

    // Resolve the API key for this provider
    const apiKey = resolveRequestApiKey(userApiKey);
    if (!apiKey) {
      return new Response(
        JSON.stringify({
          error: `A request-scoped API key is required for ${provider}. Please add your key in provider settings.`,
        }),
        { status: 401, headers: { 'Content-Type': 'application/json' } }
      );
    }

    // Build the user message with context
    const userMessage = buildUserMessage(prompt, context, includeUserData ? userData : undefined);

    // Use custom system prompt if provided (co-pilot mode), otherwise use a compact
    // server prompt. The full JSON-render catalog is kept client-side to avoid
    // bundling the framework dataset into the Cloudflare Worker.
    const systemPrompt = systemPromptOverride
      ? systemPromptOverride
      : adaptPromptForProvider(generateLightweightSystemPrompt(context), provider);

    // Create the appropriate model
    const aiModel = createProviderModel(provider, apiKey, model);

    // Stream the response
    const result = streamText({
      model: aiModel,
      system: systemPrompt,
      messages: [{ role: 'user', content: userMessage }],
      maxOutputTokens: maxOutputTokens || 4096,
    });

    // Stream the raw text response (AI SDK v6 — toDataStreamResponse was removed)
    return result.toTextStreamResponse();
  } catch (error) {
    console.error('Generate API error:', error);
    return new Response(
      JSON.stringify({ error: 'Internal server error' }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
};

function buildUserMessage(
  prompt: string,
  context?: {
    frameworkId?: string;
    controlId?: string;
    family?: string;
    assessmentId?: string;
    baseline?: string;
    systemName?: string;
  },
  userData?: { favorites?: string[]; noteCount?: number; recentlyViewed?: string[] }
): string {
  const parts: string[] = [];

  // Add context if provided
  if (context) {
    const contextParts: string[] = [];
    if (context.frameworkId) {
      contextParts.push(`Current framework: ${context.frameworkId}`);
    }
    if (context.controlId) {
      contextParts.push(`Current control: ${context.controlId}`);
    }
    if (context.family) {
      contextParts.push(`Current family: ${context.family}`);
    }
    if (context.assessmentId) {
      contextParts.push(`Current assessment: ${context.assessmentId}`);
    }
    if (context.baseline) {
      contextParts.push(`Current baseline: ${context.baseline}`);
    }
    if (context.systemName) {
      contextParts.push(`Current system: ${context.systemName}`);
    }
    if (contextParts.length > 0) {
      parts.push(`<context>\n${contextParts.join('\n')}\n</context>`);
    }
  }

  // Add user data if provided and opted-in
  if (userData) {
    const userParts: string[] = [];
    if (userData.favorites && userData.favorites.length > 0) {
      userParts.push(`User's favorite frameworks: ${userData.favorites.join(', ')}`);
    }
    if (userData.noteCount && userData.noteCount > 0) {
      userParts.push(`User has ${userData.noteCount} control notes saved`);
    }
    if (userData.recentlyViewed && userData.recentlyViewed.length > 0) {
      userParts.push(`Recently viewed: ${userData.recentlyViewed.slice(0, 5).join(', ')}`);
    }
    if (userParts.length > 0) {
      parts.push(`<user_preferences>\n${userParts.join('\n')}\n</user_preferences>`);
    }
  }

  // Add the main prompt
  parts.push(prompt);

  return parts.join('\n\n');
}

function generateLightweightSystemPrompt(context?: {
  frameworkId?: string;
  controlId?: string;
  family?: string;
  assessmentId?: string;
  baseline?: string;
  systemName?: string;
}): string {
  const contextLines = [
    context?.frameworkId ? `Framework: ${context.frameworkId}` : null,
    context?.controlId ? `Control: ${context.controlId}` : null,
    context?.family ? `Family: ${context.family}` : null,
    context?.baseline ? `Baseline: ${context.baseline}` : null,
    context?.systemName ? `System: ${context.systemName}` : null,
  ].filter(Boolean);

  return `You are a security compliance assistant for selfgap.

Answer questions about security controls, regulatory requirements, assessment evidence, and implementation guidance. Be concise, factual, and practical.

When useful, respond as JSON in this shape:
{"title":"Brief title","components":[{"type":"TextBlock","content":"Markdown content","variant":"default"}]}

Use only TextBlock, Section, and StatCard component types unless the user explicitly asks for plain text.
${contextLines.length > 0 ? `\nCurrent context:\n${contextLines.join('\n')}` : ''}`;
}
