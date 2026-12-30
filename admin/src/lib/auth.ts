import Cookies from 'js-cookie';

// The admin sign-in is two cookies (see lib/session.ts). This file can read the
// 1-hour access token; the refresh token is httpOnly and only the
// /api/session/* routes touch it.
const COOKIE_NAME = 'admin_access_token';
const EXPIRY_MARGIN_MS = 30_000;
const REFRESH_LOCK = 'bidden-admin-session-refresh';

export function getAdminToken(): string | undefined {
  return Cookies.get(COOKIE_NAME);
}

const expiresAt = (jwt: string): number | null => {
  try {
    const part = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(part.padEnd(part.length + ((4 - (part.length % 4)) % 4), '='))) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
};

/** The access token, if it has more than a few seconds left. */
export function freshAdminToken(): string | null {
  const token = getAdminToken();
  if (!token) return null;
  const exp = expiresAt(token);
  return exp !== null && exp > Date.now() + EXPIRY_MARGIN_MS ? token : null;
}

let refreshInFlight: Promise<string | null> | null = null;

const renew = async (): Promise<string | null> => {
  // Another tab may have renewed while this one waited for the lock.
  const renewed = freshAdminToken();
  if (renewed) return renewed;
  try {
    const res = await fetch('/api/session/refresh', { method: 'POST', credentials: 'same-origin' });
    return res.ok ? freshAdminToken() : null;
  } catch {
    return null;
  }
};

/**
 * Renews the admin sign-in quietly. One renewal runs at a time across every open
 * tab, because refresh tokens change on each use. null when the session is over.
 */
export function refreshAdminSession(): Promise<string | null> {
  if (!refreshInFlight) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    // locks.request resolves with the callback's settled value; TypeScript's DOM types nest the promise.
    const run = locks ? (locks.request(REFRESH_LOCK, renew) as unknown as Promise<string | null>) : renew();
    refreshInFlight = run.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
}

/** Signs out: retires the refresh token on the backend and clears both cookies. */
export async function logoutAdmin(): Promise<void> {
  try {
    await fetch('/api/session/logout', { method: 'POST', credentials: 'same-origin' });
  } finally {
    Cookies.remove(COOKIE_NAME);
  }
}
