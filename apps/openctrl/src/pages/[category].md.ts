import type { APIRoute, GetStaticPaths } from 'astro';
import { categoryMarkdown } from '../lib/documents';
import { CATEGORIES } from '../lib/site';
import type { CategoryId } from '../lib/types';

export const getStaticPaths: GetStaticPaths = () => CATEGORIES.map((category) => ({ params: { category: category.id } }));

export const GET: APIRoute = ({ params }) =>
  new Response(categoryMarkdown(params.category as CategoryId), { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } });
