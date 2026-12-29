import { NextRequest, NextResponse } from 'next/server';

// Only the login page is public. The /api/login route is also exempt.
const PUBLIC_PATHS = new Set(['/']);
const PUBLIC_PREFIXES = ['/api/login', '/api/session/', '/_next/', '/favicon.ico'];

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;

  if (PUBLIC_PATHS.has(pathname)) return NextResponse.next();
  if (PUBLIC_PREFIXES.some((p) => pathname.startsWith(p))) return NextResponse.next();

  // The 1-hour access cookie may have run out while the refresh cookie is still
  // good: let the page load and lib/api.ts renews the access token quietly.
  const hasSession =
    !!req.cookies.get('admin_access_token')?.value || !!req.cookies.get('admin_refresh_token')?.value;
  if (!hasSession) {
    return NextResponse.redirect(new URL('/', req.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
