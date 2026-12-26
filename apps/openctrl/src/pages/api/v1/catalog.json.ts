import type { APIRoute } from 'astro';
import { catalogResponse } from '../../../lib/api';

export const GET: APIRoute = () => Response.json(catalogResponse());
