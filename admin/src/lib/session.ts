// Server-side helpers for the admin sign-in cookies (used by the /api/login and
// /api/session/* routes, never in the browser).
//
//   admin_access_token   1-hour token; readable by the page so axios can send it
//   admin_refresh_token  swapped for a new pair when the access token runs out;
//                        httpOnly, so page scripts can never read it
import type { NextResponse } from 'next/server';

export const ACCESS_COOKIE = 'admin_access_token';
export const REFRESH_COOKIE = 'admin_refresh_token';
const SESSION_DAYS = 14; // matches the backend's web refresh lifetime

export const backendUrl = (): string =>
  process.env.BACKEND_URL ||
  process.env.NEXT_PUBLIC_BACKEND_URL ||
  (process.env.NODE_ENV === 'development'
    ? 'http://127.0.0.1:8000'
    : 'https://backend.v0.youare-invited.com');

export interface TokenPair {
  access: string;
  refresh?: string;
}

const secondsLeft = (jwt: string, fallback: number): number => {
  try {
    const payload = JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf-8')) as { exp?: number };
    if (typeof payload.exp === 'number') return Math.max(0, payload.exp - Math.floor(Date.now() / 1000));
  } catch {
    // unreadable token: use the fallback
  }
  return fallback;
};

export function setSessionCookies(res: NextResponse, { access, refresh }: TokenPair): void {
  const base = { sameSite: 'lax' as const, secure: process.env.NODE_ENV === 'production', path: '/' };
  res.cookies.set(ACCESS_COOKIE, access, { ...base, httpOnly: false, maxAge: secondsLeft(access, 3600) });
  if (refresh) {
    res.cookies.set(REFRESH_COOKIE, refresh, { ...base, httpOnly: true, maxAge: SESSION_DAYS * 86400 });
  }
}

export function clearSessionCookies(res: NextResponse): void {
  res.cookies.set(ACCESS_COOKIE, '', { path: '/', maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, '', { path: '/', maxAge: 0, httpOnly: true });
}

/** Swaps a refresh token for a new pair. null when the backend refuses it. */
export async function swapRefreshToken(refresh: string): Promise<TokenPair | null | 'unreachable'> {
  try {
    const res = await fetch(`${backendUrl()}/api/auth/refresh/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh }),
      cache: 'no-store',
    });
    if (res.ok) return (await res.json()) as TokenPair;
    return res.status >= 500 ? 'unreachable' : null;
  } catch {
    return 'unreachable';
  }
}
