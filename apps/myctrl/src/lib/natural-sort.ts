const idCollator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: 'base',
});

/** Sort control or enhancement identifiers naturally (e.g. AC-2(2) before AC-2(10)). */
export function naturalSortIds(ids: readonly string[]): string[] {
  return [...ids].sort((a, b) => idCollator.compare(a, b));
}
