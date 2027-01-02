import { NextRequest, NextResponse } from 'next/server';
import { isExpiredJwt } from '@/lib/jwt';

const PUBLIC_PATHS = new Set([
  '/', '/login', '/logout', '/signup', '/verify-email', '/privacy', '/terms', '/cookies', '/features', '/how-it-works', '/guest-experience', '/faq', '/csv-import-guide', '/template-design-guide', '/templates', '/pricing', '/support', '/support/status',
]);

const HOME_PAGE_ROUTE = '/home-page';

// /join/ shows what a team invite is for before sign-in; accepting needs an account.
// /invitation/ is the old guest link; it redirects to /invite/.
// /c/ is a celebration guest's own page (all their events in one link).
// /a/ is an aso-ebi order page anyone with the link can use; /o/ is a buyer's own order.
// /g/ is a gift page anyone with the link can give on; /gift/ is a giver's own gift.
// /wall/ is the gift wall for a screen at the venue (secret link); /photo-wall/ the photo one.
const PUBLIC_PREFIXES = ['/invite/', '/invitation/', '/security/event/', '/templates/', '/join/', '/c/', '/a/', '/o/', '/g/', '/gift/', '/wall/', '/photo-wall/'];
// The venue's photo code: guests add photos with their invitation, not an account.
const GUEST_PHOTOS = /^\/events\/[^/]+\/photos\/?$/;
const PUBLIC_API_PATTERNS = [
  /^\/api\/events\/[^/]+\/public_info\/?$/,
  /^\/api\/events\/[^/]+\/verify_security_pin\/?$/,
  /^\/api\/celebration-guests\/[^/]+\/(?:remove-my-details\/)?$/,
  /^\/api\/aso-ebi-shop\/[^/]+\/(?:orders\/)?$/,
  /^\/api\/aso-ebi-orders\/[^/]+\/(?:transfer-sent\/|remove-my-details\/|pay\/|verify\/)?$/,
  /^\/api\/gift-shop\/[^/]+\/(?:gifts\/)?$/,
  /^\/api\/gifts\/[^/]+\/(?:transfer-sent\/|remove-my-details\/|wall\/|pay\/|verify\/)?$/,
  /^\/api\/gift-wall\/[^/]+\/$/,
  /^\/api\/photo-wall\/[^/]+\/$/,
  /^\/api\/signup-prompts\/$/,
];

// The pages that need an account: a signed-out visitor is sent to log in.
// Any other address goes through, so a made-up one gets the 404 page
// (app/not-found.tsx) instead of a login form. Add new private pages here.
const PRIVATE_SECTIONS = new Set([
  'dashboard', 'events', 'planner', 'settings', 'analytics', 'celebrations', 'aso-ebi', 'gifts', 'home-page',
]);

const isPrivatePage = (pathname: string): boolean => PRIVATE_SECTIONS.has(pathname.split('/')[1] ?? '');

const isPublicAsset =(pathname: string): boolean => {
  if (pathname.startsWith('/_next/')) return true;
  if (pathname.startsWith('/api/auth/')) return true;
  if (pathname === '/favicon.ico') return true;
  return /\.[a-zA-Z0-9]+$/.test(pathname);
};

const addSecurityHeaders = (res: NextResponse): NextResponse => {
  res.headers.set('X-Frame-Options', 'DENY');
  res.headers.set('X-Content-Type-Options', 'nosniff');
  res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  return res;
};

export function middleware(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const jwt = req.cookies.get('access_token')?.value;
  const refreshJwt = req.cookies.get('refresh_token')?.value;
  // The 1-hour access token may have run out while the 14-day refresh token is
  // still good: the page loads and api.ts renews the access token quietly.
  const canRenew = !!refreshJwt && !isExpiredJwt(refreshJwt);
  const signedIn = (!!jwt && !isExpiredJwt(jwt)) || canRenew;
  const hasExpiredJwt = !signedIn && (!!jwt || !!refreshJwt);

  const buildExpiredSessionRedirect = (): NextResponse => {
    const loginUrl = new URL('/login', req.url);
    loginUrl.searchParams.set('reason', 'session-expired');
    loginUrl.searchParams.set('next', `${pathname}${search}`);
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete('access_token');
    res.cookies.delete('refresh_token');
    return addSecurityHeaders(res);
  };

  // Homepage: everyone, signed in or not, gets the bidden landing page
  // (public/loopwell.html, served by app/home-page). Signed-in visitors see a
  // Dashboard link there instead of "Log in".
  if (pathname === '/') {
    return addSecurityHeaders(NextResponse.rewrite(new URL(`${HOME_PAGE_ROUTE}${search}`, req.url)));
  }

  if (PUBLIC_PATHS.has(pathname) || isPublicAsset(pathname)) {
    return addSecurityHeaders(NextResponse.next());
  }

  if (PUBLIC_API_PATTERNS.some((pattern) => pattern.test(pathname))) {
    return addSecurityHeaders(NextResponse.next());
  }

  // Per-event checkin guard: must run before the public-prefix early return
  const isCheckinPath = /^\/security\/event\/[^/]+\/checkin/.test(pathname);
  if (isCheckinPath) {
    const hasToken = !!req.cookies.get('security_token')?.value;
    if (!hasToken) {
      // redirect to PIN page — strip /checkin suffix
      const pinPage = pathname.replace(/\/checkin.*$/, '');
      return NextResponse.redirect(new URL(pinPage, req.url));
    }
  }

  if (PUBLIC_PREFIXES.some((prefix) => pathname.startsWith(prefix)) || GUEST_PHOTOS.test(pathname)) {
    return addSecurityHeaders(NextResponse.next());
  }

  if (!pathname.startsWith('/security/') && !isPrivatePage(pathname)) {
    return addSecurityHeaders(NextResponse.next());
  }

  if (!pathname.startsWith('/security/')) {
    // JWT auth — check for access_token cookie
    if (hasExpiredJwt) {
      return buildExpiredSessionRedirect();
    }

    if (!signedIn) {
      const loginUrl = new URL('/login', req.url);
      loginUrl.searchParams.set('next', `${pathname}${search}`);
      return NextResponse.redirect(loginUrl);
    }
  }

  const res = NextResponse.next();
  res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.headers.set('Pragma', 'no-cache');
  res.headers.set('Expires', '0');
  res.headers.set('Vary', 'Cookie');
  addSecurityHeaders(res);

  return res;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico).*)'],
};
