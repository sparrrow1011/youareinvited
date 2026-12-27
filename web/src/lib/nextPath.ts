/** Where to send someone after they sign in or sign up. Only our own app pages. */
const DEFAULT_NEXT_PATH = '/dashboard';

const ALLOWED_NEXT_PATTERNS = [
  /^\/dashboard(?:\/|$|\?)/,
  /^\/events(?:\/|$|\?)/,
  /^\/join\/[A-Za-z0-9_-]+\/?$/,
];

export const resolveNextPath = (next: string | null | undefined): string => {
  if (!next || !next.startsWith('/') || next.startsWith('//')) {
    return DEFAULT_NEXT_PATH;
  }
  return ALLOWED_NEXT_PATTERNS.some((pattern) => pattern.test(next)) ? next : DEFAULT_NEXT_PATH;
};

/** The current page's ?next=, checked. Browser only. */
export const nextPathFromLocation = (): string =>
  resolveNextPath(typeof window === 'undefined' ? null : new URLSearchParams(window.location.search).get('next'));

/** Adds ?next= to an auth page link when it isn't the default. */
export const withNext = (path: string, next: string): string =>
  next === DEFAULT_NEXT_PATH ? path : `${path}?next=${encodeURIComponent(next)}`;
