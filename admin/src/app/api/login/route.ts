import { NextRequest, NextResponse } from 'next/server';
import { backendUrl, setSessionCookies } from '@/lib/session';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { email, password } = body as { email?: string; password?: string };

  if (!email || !password) {
    return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 });
  }

  let data: { access?: string; refresh?: string; is_staff?: boolean; detail?: string };
  try {
    const djangoRes = await fetch(`${backendUrl()}/api/auth/login/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password }),
    });
    data = await djangoRes.json();
    if (!djangoRes.ok) {
      return NextResponse.json(
        { error: data.detail || 'Invalid email or password.' },
        { status: 401 },
      );
    }
  } catch {
    return NextResponse.json({ error: 'Could not reach backend.' }, { status: 502 });
  }

  if (!data.is_staff) {
    return NextResponse.json(
      { error: 'Access denied. Staff accounts only.' },
      { status: 403 },
    );
  }

  const res = NextResponse.json({ ok: true });
  setSessionCookies(res, { access: data.access!, refresh: data.refresh });
  return res;
}
