import type { APIRoute, GetStaticPaths } from 'astro';
import { getTechnologiesByCategory, getTechnologyById } from '@/data/technology-guides';
import { techPlaybookToMarkdown } from '@/lib/playbook-markdown';

export const getStaticPaths: GetStaticPaths = () => {
  return getTechnologiesByCategory('cloud').map((tech) => ({
    params: { platform: tech.id },
  }));
};

export const GET: APIRoute = ({ params }) => {
  const tech = getTechnologyById(params.platform || '');
  if (!tech || tech.category !== 'cloud') {
    return new Response('# Not Found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }
  return new Response(techPlaybookToMarkdown(tech), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
