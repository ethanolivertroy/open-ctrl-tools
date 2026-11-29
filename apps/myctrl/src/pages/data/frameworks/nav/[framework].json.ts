import type { APIRoute } from 'astro';
import {
  getAllControls,
  getBasePath,
  getFrameworkConfig,
  getLoadedFrameworkIds,
} from '@/data/controls';
import { getFrameworkData } from '@/data/frameworks';

export const prerender = true;

export function getStaticPaths() {
  return getLoadedFrameworkIds().map((framework) => ({
    params: { framework },
  }));
}

export const GET: APIRoute = async ({ params }) => {
  const frameworkId = params.framework;
  if (!frameworkId) {
    return new Response(JSON.stringify({ error: 'Missing framework id' }), { status: 400 });
  }

  const config = getFrameworkConfig(frameworkId);
  const raw = getFrameworkData(frameworkId);
  const controls = getAllControls(frameworkId);

  return new Response(
    JSON.stringify({
      frameworkId,
      name: config.name,
      version: config.version,
      basePath: getBasePath(frameworkId),
      loaded: true,
      families: raw.families ?? {},
      controls: controls.map((c) => ({
        control_id: c.control_id,
        title: c.title,
        family: c.family,
      })),
    }),
    {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=31536000, immutable',
      },
    },
  );
};
