import type { APIRoute } from 'astro';
import { aiCatalog } from '../../lib/discovery';

export const GET: APIRoute = () => Response.json(aiCatalog());
