import Cookies from 'js-cookie';
import { isExpiredJwt } from './jwt';

// Two cookies hold a sign-in:
//   access_token   1-hour token sent with every API call
//   refresh_token  swapped for a new pair when the access token runs out (see api.ts)
// The refresh token lasts 14 days from its last use and changes every time it is used.
export const ACCESS_COOKIE = 'access_token';
export const REFRESH_COOKIE = 'refresh_token';
const SESSION_DAYS = 14;

const COOKIE_OPTIONS = {
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  expires: SESSION_DAYS,
};

export interface SessionTokens {
  access: string;
  refresh?: string;
}

export const getToken = (): string | undefined => Cookies.get(ACCESS_COOKIE);

export const getRefreshToken = (): string | undefined => Cookies.get(REFRESH_COOKIE);

export const setToken = (token: string): void => {
  Cookies.set(ACCESS_COOKIE, token, COOKIE_OPTIONS);
};

export const setTokens = ({ access, refresh }: SessionTokens): void => {
  setToken(access);
  if (refresh) Cookies.set(REFRESH_COOKIE, refresh, COOKIE_OPTIONS);
};

/** Signs this browser out: both cookies go. */
export const clearToken = (): void => {
  Cookies.remove(ACCESS_COOKIE);
  Cookies.remove(REFRESH_COOKIE);
};

/** True while either token can still be used (the access token may be renewed). */
export const hasSession = (): boolean => {
  const access = getToken();
  if (access && !isExpiredJwt(access)) return true;
  const refresh = getRefreshToken();
  return !!refresh && !isExpiredJwt(refresh);
};

export const isAuthenticated = hasSession;
