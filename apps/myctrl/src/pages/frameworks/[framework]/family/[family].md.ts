import type { APIRoute, GetStaticPaths } from 'astro';
import {
  getAllFamilies,
  getControlsByFamily,
  getFamilyName,
  getFrameworkConfig,
  getFrameworks,
  slugify,
} from '@/data/controls';
import { naturalSortIds } from '@/lib/control-markdown';

interface FamilyMarkdownProps {
  frameworkId: string;
  familyAbbr: string;
  [key: string]: unknown;
}

const MARKDOWN_HEADERS = {
  'Content-Type': 'text/markdown; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'public, max-age=3600, stale-while-revalidate=86400',
};

export const getStaticPaths: GetStaticPaths = () => {
  const paths: Array<{
    params: { framework: string; family: string };
    props: FamilyMarkdownProps;
  }> = [];

  for (const config of getFrameworks()) {
    if (config.tags?.includes('TBD')) continue;
    for (const family of getAllFamilies(config.id)) {
      paths.push({
        params: { framework: config.id, family: family.toLowerCase() },
        props: { frameworkId: config.id, familyAbbr: family },
      });
    }
  }

  return paths;
};

export const GET: APIRoute = ({ props }) => {
  const { frameworkId, familyAbbr } = props as FamilyMarkdownProps;
  const config = getFrameworkConfig(frameworkId);
  const familyName = getFamilyName(frameworkId, familyAbbr);
  const familyControls = getControlsByFamily(frameworkId, familyAbbr);

  const orderMap = new Map(
    naturalSortIds(familyControls.map((c) => c.control_id)).map((id, idx) => [id, idx]),
  );
  const sorted = [...familyControls].sort(
    (a, b) => (orderMap.get(a.control_id) ?? 0) - (orderMap.get(b.control_id) ?? 0),
  );

  const familySlug = familyAbbr.toLowerCase();
  const lines: string[] = [
    `# ${familyAbbr} — ${familyName}`,
    '',
    `> ${config.name} ${config.version} · ${sorted.length} ${config.itemLabel}`,
    '',
    `- **Framework:** [${config.name}](https://myctrl.tools/frameworks/${frameworkId}.md)`,
    `- **Canonical URL:** https://myctrl.tools/frameworks/${frameworkId}/family/${familySlug}`,
    `- **Markdown URL:** https://myctrl.tools/frameworks/${frameworkId}/family/${familySlug}.md`,
    '',
    '## Controls',
    '',
  ];

  for (const c of sorted) {
    const cSlug = slugify(c.control_id);
    const summary = c.description.replace(/\s+/g, ' ').trim().slice(0, 220);
    lines.push(
      `### ${c.control_id}: ${c.title}`,
      '',
      `- Markdown: [\`/frameworks/${frameworkId}/${cSlug}.md\`](https://myctrl.tools/frameworks/${frameworkId}/${cSlug}.md)`,
      `- Web: https://myctrl.tools/frameworks/${frameworkId}/${cSlug}`,
      '',
      summary + (c.description.length > 220 ? '...' : ''),
      '',
    );
  }

  return new Response(lines.join('\n').trimEnd() + '\n', {
    status: 200,
    headers: MARKDOWN_HEADERS,
  });
};
