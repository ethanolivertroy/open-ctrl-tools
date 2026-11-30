import { validateVerificationUri, type XaiDeviceCode } from './xai-oauth-protocol';

const STORAGE_KEY = 'myctrl.xai.device-login';

export interface PendingXaiLogin extends XaiDeviceCode {
  page: string;
  model?: string;
  expiresAt: number;
  nextPollAt: number;
}

export function savePendingXaiLogin(login: PendingXaiLogin): void {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(login));
  } catch {
    // The live tab can still finish polling when session storage is unavailable.
  }
}

export function clearPendingXaiLogin(): void {
  try {
    sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // There is no saved request to resume if storage is disabled.
  }
}

export function readPendingXaiLogin(): PendingXaiLogin | null {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const login: PendingXaiLogin = JSON.parse(raw);
    if (!Number.isFinite(login.expiresAt) || login.expiresAt <= Date.now() ||
        !Number.isFinite(login.nextPollAt) || !Number.isFinite(login.intervalSeconds) ||
        login.intervalSeconds < 1 || typeof login.deviceCode !== 'string' || !login.deviceCode ||
        typeof login.userCode !== 'string' || !login.userCode) {
      clearPendingXaiLogin();
      return null;
    }
    validateVerificationUri(login.verificationUri);
    if (login.verificationUriComplete !== undefined) validateVerificationUri(login.verificationUriComplete);
    return login.page === location.pathname + location.search ? login : null;
  } catch {
    clearPendingXaiLogin();
    return null;
  }
}
