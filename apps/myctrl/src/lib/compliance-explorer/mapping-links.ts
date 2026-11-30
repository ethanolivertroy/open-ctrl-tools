export const MAPPING_BROWSER_URL = '/explore/#mappings';

export function mappingPairUrl(from: string, to: string): string {
  return `${MAPPING_BROWSER_URL}/${encodeURIComponent(from)}/${encodeURIComponent(to)}`;
}

export function mappingLookupUrl(frameworkId: string, controlId: string): string {
  return `/explore/#lookup?${new URLSearchParams({ framework: frameworkId, control: controlId })}`;
}
