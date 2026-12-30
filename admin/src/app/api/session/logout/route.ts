import { NextRequest, NextResponse } from 'next/server';
import { REFRESH_COOKIE, backendUrl, clearSessionCookies, swapRefreshToken } from '@/lib/session';

// POST /api/session/logout: retires the refresh token on the backend, then clears both cookies.
export async function POST(req: NextRequest) {
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (refresh) {
    // The backend's logout needs a live access token, so renew first; the
    // renewal itself already retires the old refresh token.
    const tokens = await swapRefreshToken(refresh);
    if (tokens && tokens !== 'unreachable' && tokens.refresh) {
      await fetch(`${backendUrl()}/api/auth/logout/`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tokens.access}` },
        body: JSON.stringify({ refresh: tokens.refresh }),
        cache: 'no-store',
      }).catch(() => undefined);
    }
  }

  const res = NextResponse.json({ ok: true });
  clearSessionCookies(res);
  return res;
}
