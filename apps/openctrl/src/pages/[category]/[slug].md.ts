import type { APIRoute, GetStaticPaths } from 'astro';
import { getPackage, packages } from '../../lib/catalog';
import { packageMarkdown } from '../../lib/documents';

export const getStaticPaths: GetStaticPaths = () =>
  packages.map((pkg) => ({ params: { category: pkg.category, slug: pkg.slug } }));

export const GET: APIRoute = ({ params }) =>
  new Response(packageMarkdown(getPackage(params.slug!)!), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
