import type { APIRoute } from 'astro';
import { getFrameworkConfig, isValidFramework } from '@/data/framework-configs';
import {
  getCrosswalkIndexPayload,
  getFrameworkJsonPayload,
} from '@/lib/api-static-data';
import { getCrossFrameworkMappingsFromIndex } from '@/lib/client-framework-data';
import { controlToMarkdown } from '@/lib/control-markdown';
import { slugifyControlId } from '@/lib/slugify';

export const prerender = false;

const MARKDOWN_HEADERS = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
};

export const GET: APIRoute = async (context) => {
  const frameworkId = context.params.framework || '';
  const controlSlug = context.params.control || '';

  if (!frameworkId || !controlSlug || !isValidFramework(frameworkId)) {
    return new Response(`# Not Found\n\nUnknown framework "${frameworkId}".\n`, {
      status: 404,
      headers: MARKDOWN_HEADERS,
    });
  }

  const config = getFrameworkConfig(frameworkId);
  try {
    const [dataset, crosswalkIndex] = await Promise.all([
      getFrameworkJsonPayload(context, frameworkId),
      getCrosswalkIndexPayload(context),
    ]);

    const targetSlug = controlSlug.toLowerCase();
    const control = dataset.controls.find(
      (c) =>
        slugifyControlId(c.control_id) === targetSlug ||
        c.control_id.toLowerCase() === targetSlug,
    );

    if (!control) {
      return new Response(
        `# Not Found\n\nNo control matching "${controlSlug}" in ${config.name}.\n`,
        { status: 404, headers: MARKDOWN_HEADERS },
      );
    }

    const crosswalkMappings = getCrossFrameworkMappingsFromIndex({
      index: crosswalkIndex,
      controlId: control.control_id,
      frameworkId,
      stigNistMappings: dataset.stigNistMappings?.[control.control_id],
    });

    const markdown = controlToMarkdown({
      control,
      frameworkName: `${config.name} ${config.version}`.trim(),
      frameworkId,
      familyName: dataset.families[control.family] || control.family,
      basePath: dataset.basePath,
      crosswalkMappings,
      cloudImplementation: dataset.cloudImplementations?.[control.control_id],
      relevantTechnologies: dataset.relevantTechnologies?.[control.control_id],
    });

    return new Response(markdown, {
      status: 200,
      headers: MARKDOWN_HEADERS,
    });
  } catch {
    return new Response(`# Not Found\n\nUnable to load dataset for "${frameworkId}".\n`, {
      status: 404,
      headers: MARKDOWN_HEADERS,
    });
  }
};
