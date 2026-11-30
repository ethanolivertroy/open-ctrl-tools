import type { APIRoute } from 'astro';
import { getAllControls, getLoadedFrameworkIds } from '@/data/controls';

export const prerender = true;

// The published IDs distinguish an unmapped control from an unknown one, even
// when Explore has only loaded its starter catalog. No standard prose is needed.
export const GET: APIRoute = () =>
  Response.json(
    Object.fromEntries(
      getLoadedFrameworkIds().map((id) => [
        id,
        getAllControls(id).map((control) => control.control_id),
      ]),
    ),
  );
