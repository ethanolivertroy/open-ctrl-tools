export const prerender = false;

import type { APIRoute } from 'astro';
import { withReadOnlyApi } from '@/lib/api-route';
import { apiSuccess, apiError, getDataVersion, getQueryParams } from '@/lib/api-response';
import { findFramework, getControlSearchPayload } from '@/lib/api-static-data';

export const GET: APIRoute = withReadOnlyApi(async (context) => {
  const params = getQueryParams(context.request);

  const from = params.get('from')?.trim();
  if (!from) {
    return apiError('bad_request', 'Query parameter "from" (source framework slug) is required.');
  }

  const to = params.get('to')?.trim() || undefined;
  const controlId = params.get('control')?.trim() || undefined;

  const payload = await getControlSearchPayload(context);

  // Validate source framework exists
  if (!findFramework(payload, from)) {
    return apiError('not_found', `Framework '${from}' not found.`);
  }

  // Validate target framework if specified
  if (to && !findFramework(payload, to)) {
    return apiError('not_found', `Framework '${to}' not found.`);
  }

  const mappings: Array<{
    from: { framework_slug: string; control_id: string };
    to: { framework_slug: string; control_id: string };
    relationship: string;
  }> = [];

  if (!controlId && !to) {
    return apiError('bad_request', 'Either "control" or "to" parameter is required.');
  }

  return apiSuccess({
    query: { from, to: to || null, control: controlId || null },
    mappings,
    data_version: getDataVersion(),
  });
});
