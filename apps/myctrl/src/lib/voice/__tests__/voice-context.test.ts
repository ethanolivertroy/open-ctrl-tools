import { afterEach, expect, it, vi } from 'vitest';
import { executeVoiceTool } from '../voice-tools';
import { generateTextWithProvider } from '@/lib/services/ai-text-generation';

afterEach(() => vi.unstubAllGlobals());

it('uses the page slug to retrieve the control and its crosswalks', async () => {
  const page = { frameworkId: 'nist-800-53-r5', controlSlug: 'ac-2-6' };
  vi.stubGlobal('fetch', async (url: string) => {
    if (url === '/api/search/crosswalk-index.json') return Response.json({
      pairs: [['nist-800-53-r5', 'example', { 'AC-2(6)': ['TEST-1'] }, {}]],
      bridge: [],
    });
    if (url === '/data/frameworks/nist-800-53-r5.json') return Response.json({
      config: { name: 'NIST' },
      controls: [{ control_id: 'AC-2(6)', title: 'Dynamic Privilege Management', family: 'AC', description: 'Test statement.' }],
    });
    throw new Error('Unexpected request ' + url);
  });

  await expect(executeVoiceTool('get_control_context', {}, page)).resolves.toMatchObject({
    control_id: 'AC-2(6)', description: 'Test statement.',
  });
  await expect(executeVoiceTool('get_crosswalks', {}, page)).resolves.toMatchObject({
    mappings: [{ frameworkId: 'example', controlIds: ['TEST-1'] }],
  });
});

it('includes prior turns when Browser Speech uses a local Ollama provider', async () => {
  const request = vi.fn(async (_url: string, _init: RequestInit) =>
    new Response(JSON.stringify({ message: { content: 'A follow-up answer.' } })),
  );
  vi.stubGlobal('fetch', request);
  const conversation = [
    { role: 'user' as const, content: 'Which control handles dynamic privileges?' },
    { role: 'assistant' as const, content: 'AC-2(6).' },
  ];

  const reply = await generateTextWithProvider({
    provider: 'ollama', providerConfig: { providerId: 'ollama', model: 'test', updatedAt: 1 },
    systemPrompt: 'Answer briefly.', prompt: 'How does it work?', conversation,
  });

  expect(reply).toBe('A follow-up answer.');
  const body = JSON.parse(String(request.mock.calls[0][1].body));
  expect(body.messages).toEqual([
    { role: 'system', content: 'Answer briefly.' },
    ...conversation,
    { role: 'user', content: 'How does it work?' },
  ]);
});
