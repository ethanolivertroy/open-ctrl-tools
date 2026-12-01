import Fuse from 'fuse.js';
import { expect, it } from 'vitest';
import type { SerializedFuseIndex } from '../build-artifacts';
import { compactIndex, restoreIndex } from '../compact-index';

it('restores the original Fuse records, including index-only terms, norms and tag positions', () => {
  const documents = [
    { title: 'Access control', alias: 'AC', tags: ['identity', 'permissions'] },
    { title: '', alias: '007', tags: [] },
  ];
  const entries = [['Access control'], ['007']];
  const index = Fuse.createIndex(['title', 'alias', 'tags'], documents).toJSON() as SerializedFuseIndex;
  const original = structuredClone(index);
  const compact = compactIndex(index, entries);

  expect(index).toEqual(original);
  expect(compact.records[0].$[0]).toMatchObject({ v: 0 });
  expect(compact.records[0].$[1]).toMatchObject({ v: 'AC' });
  expect(restoreIndex(JSON.parse(JSON.stringify(compact)), entries)).toEqual(original);
});

it('rejects a reference to a missing column', () => {
  const index = { keys: ['title'], records: [{ i: 0, $: { 0: { v: 1, n: 1 } } }] };
  expect(() => restoreIndex(index, [['title']])).toThrow('Invalid search index reference');
});
