import type { APIRoute } from 'astro';
import { apiCatalog } from '../../lib/discovery';

// RFC 9727. Served without a file extension; the Worker sets application/linkset+json.
export const GET: APIRoute = () =>
  new Response(JSON.stringify(apiCatalog(), null, 2), { headers: { 'Content-Type': 'application/linkset+json' } });
