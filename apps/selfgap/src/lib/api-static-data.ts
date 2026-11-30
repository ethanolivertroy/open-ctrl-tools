import type { APIContext } from 'astro';

export type SerializedControlSearchEntry = [
  id: string,
  title: string,
  family: string,
  description: string,
  frameworkId: string,
  href: string,
  baselines: string[],
];

export type SerializedFrameworkSearchEntry = [
  frameworkId: string,
  title: string,
  description: string,
  href: string,
  controlCount: number,
  version: string,
  tags: string[],
];

export interface ControlSearchPayload {
  entries: SerializedControlSearchEntry[];
  frameworkEntries: SerializedFrameworkSearchEntry[];
}

let controlSearchPayloadPromise: Promise<ControlSearchPayload> | null = null;

async function fetchStaticJson<T>(context: APIContext, path: string): Promise<T> {
  const url = new URL(path, context.request.url);
  // Astro 6+ removed `locals.runtime.env`; Worker bindings come from the
  // `cloudflare:workers` module. Imported lazily so Node-based tooling that
  // loads this module without the Workers runtime does not fail at import time.
  const { env } = await import('cloudflare:workers');
  const init = { headers: { accept: 'application/json' } };
  const response = env.ASSETS
    ? await env.ASSETS.fetch(url.href, init)
    : await fetch(url, init);

  if (!response.ok) {
    throw new Error(`Unable to load static API artifact ${path}`);
  }

  return response.json() as Promise<T>;
}

export function getControlSearchPayload(context: APIContext): Promise<ControlSearchPayload> {
  controlSearchPayloadPromise ??= fetchStaticJson<ControlSearchPayload>(
    context,
    '/api/search/control-index.json',
  );

  return controlSearchPayloadPromise;
}

export function slugifyControlId(controlId: string): string {
  return controlId
    .toLowerCase()
    .replace(/\((\d+)\)/g, '-$1')
    .replace(/\./g, '-')
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .replace(/-0+(\d)/g, '-$1');
}

export function findFramework(
  payload: ControlSearchPayload,
  frameworkId: string,
): SerializedFrameworkSearchEntry | undefined {
  return payload.frameworkEntries.find((entry) => entry[0] === frameworkId);
}

export function isRiskListHref(href: string): boolean {
  return href.startsWith('/risk-lists/');
}
