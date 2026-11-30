import type { RecordEntryArrayItem } from 'fuse.js';
import type { SerializedFuseIndex } from './build-artifacts';

type EntryRows = readonly (readonly unknown[])[];

type CompactFields = Record<string, { v: string | number; n: number } | RecordEntryArrayItem>;
interface CompactIndex {
  keys: SerializedFuseIndex['keys'];
  records: { i: number; $: CompactFields }[];
}

export type CompactPayload<T> = Omit<T, 'index'> & { index: CompactIndex };

// A numeric value refers to a string in the same entry's display row.
// Keep array fields intact because they can contain index-only terms and positions.
export function compactIndex(index: SerializedFuseIndex, entries: EntryRows): CompactIndex {
  const records = index.records.map((record) => {
    const fields: CompactFields = { ...record.$ };
    for (const key in fields) {
      const field = record.$[key];
      if ('v' in field) {
        const column = entries[record.i].indexOf(field.v);
        if (column >= 0) fields[key] = { ...field, v: column };
      }
    }
    return { ...record, $: fields };
  });
  return { keys: index.keys, records };
}

// Restore the freshly parsed wire data in place before handing the index to Fuse.
export function restoreIndex(index: CompactIndex, entries: EntryRows): SerializedFuseIndex {
  for (const { i, $: fields } of index.records) {
    for (const key in fields) {
      const field = fields[key];
      if ('v' in field && typeof field.v === 'number') {
        const value = entries[i][field.v];
        if (typeof value !== 'string') throw new Error('Invalid search index reference');
        field.v = value;
      }
    }
  }
  return index as SerializedFuseIndex;
}
