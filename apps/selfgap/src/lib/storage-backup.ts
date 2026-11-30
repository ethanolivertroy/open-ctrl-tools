function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Remove both the secret and the endpoint it is scoped to from a sanitized backup. */
export function sanitizeProviderConfigForBackup(record: unknown): unknown {
  if (!isRecord(record)) return record;
  const { apiKey: _apiKey, baseUrl: _baseUrl, ...sanitized } = record;
  return sanitized;
}

/**
 * A default backup intentionally omits provider secrets. Preserve a key that is
 * already present in the destination browser instead of replacing the record
 * with a sanitized keyless copy during restore.
 */
export async function mergeProviderConfigsForRestore(
  records: unknown[],
  getExisting: (providerId: string) => Promise<unknown>,
): Promise<unknown[]> {
  return Promise.all(records.map(async (record) => {
    if (!isRecord(record) || typeof record.providerId !== 'string') return record;
    if (Object.prototype.hasOwnProperty.call(record, 'apiKey')) return record;

    const { baseUrl: _importedBaseUrl, ...recordWithoutEndpoint } = record;
    const existing = await getExisting(record.providerId);
    if (!isRecord(existing) || typeof existing.apiKey !== 'string' || existing.apiKey.length === 0) {
      return recordWithoutEndpoint;
    }

    return {
      ...recordWithoutEndpoint,
      apiKey: existing.apiKey,
      ...(typeof existing.baseUrl === 'string' && existing.baseUrl.length > 0
        ? { baseUrl: existing.baseUrl }
        : {}),
    };
  }));
}
