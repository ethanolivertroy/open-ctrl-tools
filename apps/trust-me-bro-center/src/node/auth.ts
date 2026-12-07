import { timingSafeEqual } from 'node:crypto';
import type { AdminIdentity } from '../services';

export interface ProxyHeaderAuthConfig {
  /** Header populated by a trusted OIDC reverse proxy (e.g. `x-auth-request-email`). */
  userHeader: string;
  /** Optional shared-secret header verified before trusting `userHeader`. */
  secretHeader?: string;
  /** Expected secret value when `secretHeader` is configured. */
  secretValue?: string;
}

function constantTimeEquals(left: string, right: string): boolean {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

/**
 * Authenticates admin requests forwarded by an enterprise OIDC reverse proxy
 * (oauth2-proxy, Pomerium, Authelia, Authentik, Envoy ext_authz, etc.).
 *
 * Only enable when the container port is unreachable directly by untrusted clients,
 * or pair with `secretHeader` + `secretValue` injected by the ingress controller.
 */
export function createProxyHeaderAuthenticator(
  config: ProxyHeaderAuthConfig
): (request: Request) => Promise<AdminIdentity | null> {
  const userHeader = config.userHeader.trim().toLowerCase();
  const secretHeader = config.secretHeader?.trim().toLowerCase();
  const secretValue = config.secretValue ?? '';

  return async (request: Request): Promise<AdminIdentity | null> => {
    if (!userHeader) return null;
    if (secretHeader) {
      const provided = request.headers.get(secretHeader) ?? '';
      if (!secretValue || !constantTimeEquals(provided, secretValue)) return null;
    }
    const actor = request.headers.get(userHeader)?.trim();
    if (!actor || /[\r\n\0]/.test(actor)) return null;
    return { actor: actor.slice(0, 120) };
  };
}

export function composeAuthenticators(
  authenticators: Array<(request: Request) => Promise<AdminIdentity | null>>
): ((request: Request) => Promise<AdminIdentity | null>) | undefined {
  if (authenticators.length === 0) return undefined;
  if (authenticators.length === 1) return authenticators[0];
  return async (request: Request): Promise<AdminIdentity | null> => {
    for (const auth of authenticators) {
      const identity = await auth(request);
      if (identity) return identity;
    }
    return null;
  };
}
