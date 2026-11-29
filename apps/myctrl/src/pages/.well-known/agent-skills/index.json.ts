import { createHash } from 'node:crypto';
import type { APIRoute } from 'astro';
import { SKILL_MD_CONTENT } from '@/lib/agent-api-doc';

export const GET: APIRoute = () => {
  const sha256 = createHash('sha256').update(SKILL_MD_CONTENT, 'utf8').digest('hex');

  const body =
    JSON.stringify(
      {
        $schema: 'https://schemas.agentskills.io/index/v1',
        version: '1.0.0',
        skills: [
          {
            name: 'myctrl',
            description:
              'Query public-domain and open-license cybersecurity compliance frameworks, control crosswalks, risk lists, and technology hardening playbooks from myctrl.tools over static Markdown, JSON, and read-only MCP.',
            type: 'skill-md',
            url: 'https://myctrl.tools/SKILL.md',
            sha256,
            digest: `sha256:${sha256}`,
          },
        ],
        mcp: {
          url: 'https://myctrl.tools/mcp',
          transport: 'streamable-http',
          readOnly: true,
        },
        llmsTxt: 'https://myctrl.tools/llms.txt',
      },
      null,
      2,
    ) + '\n';

  return new Response(body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
