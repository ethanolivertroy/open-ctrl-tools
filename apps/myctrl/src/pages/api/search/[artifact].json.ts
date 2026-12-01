import type { APIRoute, InferGetStaticPropsType } from 'astro';
import { buildControlSearchPayload, buildUnifiedSearchPayload } from '@/lib/search/build-artifacts';
import { compactIndex } from '@/lib/search/compact-index';

export const prerender = true;

export function getStaticPaths() {
  return [
    { params: { artifact: 'control-v1' }, props: { build: buildControlSearchPayload } },
    { params: { artifact: 'unified-v1' }, props: { build: buildUnifiedSearchPayload } },
  ];
}

export const GET: APIRoute<InferGetStaticPropsType<typeof getStaticPaths>> = ({ props }) => {
  const payload = props.build();
  return Response.json({ ...payload, index: compactIndex(payload.index, payload.entries) });
};
