import type { APIRoute } from 'astro';
import { openApi } from '../lib/discovery';

export const GET: APIRoute = () => Response.json(openApi());
