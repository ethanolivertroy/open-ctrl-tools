import type { APIRoute, GetStaticPaths } from 'astro';
import {
  getAllTechnologyGuides,
  getCategoryMeta,
  getTechnologyById,
} from '@/data/technology-guides';
import { techPlaybookToMarkdown } from '@/lib/playbook-markdown';

export const getStaticPaths: GetStaticPaths = () => {
  return getAllTechnologyGuides()
    .filter((tech) => !getCategoryMeta(tech.category)?.detailPathPrefix)
    .map((tech) => ({ params: { technology: tech.id } }));
};

export const GET: APIRoute = ({ params }) => {
  const tech = getTechnologyById(params.technology || '');
  if (!tech) {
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
