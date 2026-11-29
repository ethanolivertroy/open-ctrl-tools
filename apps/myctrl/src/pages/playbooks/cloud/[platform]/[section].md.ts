import type { APIRoute, GetStaticPaths } from 'astro';
import {
  AWS_RSC_DATA,
  getTechnologiesByCategory,
  getTechnologyById,
} from '@/data/technology-guides';
import { techPlaybookSectionToMarkdown } from '@/lib/playbook-markdown';

export const getStaticPaths: GetStaticPaths = () => {
  const paths: Array<{ params: { platform: string; section: string } }> = [];
  for (const tech of getTechnologiesByCategory('cloud')) {
    for (const section of tech.sections ?? []) {
      paths.push({ params: { platform: tech.id, section: section.id } });
    }
  }
  return paths;
};

export const GET: APIRoute = ({ params }) => {
  const tech = getTechnologyById(params.platform || '');
  const section = tech?.sections?.find((s) => s.id === params.section);
  if (!tech || tech.category !== 'cloud' || !section) {
    return new Response('# Not Found\n', {
      status: 404,
      headers: { 'Content-Type': 'text/markdown; charset=utf-8' },
    });
  }

  const rscData = section.rscServiceId ? AWS_RSC_DATA[section.rscServiceId] : undefined;
  return new Response(techPlaybookSectionToMarkdown(tech, section, rscData), {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
