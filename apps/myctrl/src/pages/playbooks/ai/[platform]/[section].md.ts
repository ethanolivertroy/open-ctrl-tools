import type { APIRoute, GetStaticPaths } from 'astro';
import { getTechnologiesByCategory, getTechnologyById } from '@/data/technology-guides';
import { techPlaybookSectionToMarkdown } from '@/lib/playbook-markdown';

export const getStaticPaths: GetStaticPaths = () => {
  const paths: Array<{ params: { platform: string; section: string } }> = [];
  for (const tech of getTechnologiesByCategory('ai')) {
    for (const section of tech.sections ?? []) {
      paths.push({ params: { platform: tech.id, section: section.id } });
    }
  }
  return paths;
};

export const GET: APIRoute = ({ params }) => {
  const tech = getTechnologyById(params.platform || '');
  const section = tech?.sections?.find((s) => s.id === params.section);
  if (!tech || tech.category !== 'ai' || !section) {
    return new Response('# Not Found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }

  return new Response(techPlaybookSectionToMarkdown(tech, section), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
