declare const __FRAMEWORK_NAMES__: Record<string, string>;

export function isKnownFramework(id: string): boolean {
  return Object.prototype.hasOwnProperty.call(__FRAMEWORK_NAMES__, id);
}

export function frameworkLabel(id: string): string {
  const name = __FRAMEWORK_NAMES__[id];
  return typeof name === 'string' ? name : id;
}
