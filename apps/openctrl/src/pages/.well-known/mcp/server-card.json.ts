import type { APIRoute } from 'astro';
import { mcpServerCard } from '../../../lib/discovery';

export const GET: APIRoute = () => Response.json(mcpServerCard());
