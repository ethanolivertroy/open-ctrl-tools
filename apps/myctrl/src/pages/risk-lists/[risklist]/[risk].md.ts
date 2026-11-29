import type { APIRoute, GetStaticPaths } from 'astro';
import {
  getAllControls,
  getFamilyName,
  getFrameworkConfig,
  getRiskLists,
  slugify,
} from '@/data/controls';
import { getCrossFrameworkMappings } from '@/data/crosswalk';
import { getTechnologiesForControl, getTechnologyPath } from '@/data/technology-guides';
import { controlToMarkdown } from '@/lib/control-markdown';

interface RiskMarkdownProps {
  markdown: string;
  [key: string]: unknown;
}

export const getStaticPaths: GetStaticPaths = () => {
  const paths: Array<{ params: { risklist: string; risk: string }; props: RiskMarkdownProps }> = [];

  for (const config of getRiskLists()) {
    if (config.tags?.includes('TBD')) continue;
    const controls = getAllControls(config.id);
    for (const control of controls) {
      const techs = getTechnologiesForControl(control.control_id, config.id);
      const markdown = controlToMarkdown({
        control,
        frameworkName: `${config.name} ${config.version}`.trim(),
        frameworkId: config.id,
        familyName: getFamilyName(config.id, control.family),
        basePath: '/risk-lists',
        crosswalkMappings: getCrossFrameworkMappings(control.control_id, config.id),
        relevantTechnologies: techs.map((t) => ({
          id: t.id,
          name: t.name,
          path: getTechnologyPath(t),
        })),
      });

      paths.push({
        params: {
          risklist: config.id,
          risk: slugify(control.control_id),
        },
        props: { markdown },
      });
    }
  }

  return paths;
};

export const GET: APIRoute = ({ props }) => {
  const { markdown } = props as RiskMarkdownProps;
  return new Response(markdown, {
    headers: {
      'Content-Type': 'text/markdown; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
    },
  });
};
