import { NextRequest, NextResponse } from 'next/server';
import { REFRESH_COOKIE, clearSessionCookies, setSessionCookies, swapRefreshToken } from '@/lib/session';

// POST /api/session/refresh: renews the admin sign-in from the httpOnly refresh cookie.
export async function POST(req: NextRequest) {
  const refresh = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refresh) {
    return NextResponse.json({ error: 'Not signed in.' }, { status: 401 });
  }

  const tokens = await swapRefreshToken(refresh);
  if (tokens === 'unreachable') {
    // Keep the cookies: the backend may just be restarting.
    return NextResponse.json({ error: 'Could not reach backend.' }, { status: 502 });
  }
  if (!tokens) {
    const res = NextResponse.json({ error: 'Session ended.' }, { status: 401 });
    clearSessionCookies(res);
    return res;
  }

  const res = NextResponse.json({ ok: true });
  setSessionCookies(res, tokens);
  return res;
}
