export interface CredentialResolution {
  key: string | null;
  isServerManaged: boolean;
}

/**
 * Hosted server-managed AI credentials are disabled by default so public
 * deployments never incur unexpected AI API bills unless explicitly opted in.
 */
export function isHostedAiEnabled(flag: unknown): boolean {
  return flag === true || flag === 'true';
}

/**
 * Resolve a credential from a user-supplied BYOK/OAuth token first, falling
 * back to a server environment credential only when `ENABLE_HOSTED_AI=true`.
 */
export function resolveCredentialWithHostedGuard(
  userApiKey: string | undefined,
  serverEnvKey: string | undefined,
  hostedEnabled: unknown,
): CredentialResolution {
  const trimmedUserKey = userApiKey?.trim();
  if (trimmedUserKey) {
    return { key: trimmedUserKey, isServerManaged: false };
  }

  if (isHostedAiEnabled(hostedEnabled)) {
    const trimmedServerKey = serverEnvKey?.trim();
    if (trimmedServerKey) {
      return { key: trimmedServerKey, isServerManaged: true };
    }
  }

  return { key: null, isServerManaged: false };
}
