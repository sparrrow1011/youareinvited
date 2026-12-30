/**
 * Counts signups that came from a guest page. The source travels in the signup
 * link itself, so nothing is stored on the guest's device.
 */
export type SignupSource = { signup_source: string; signup_event?: string; signup_wording?: string };
/** What the signup call sends about where a new host came from. */
export type SignupOrigin = Partial<SignupSource> & { referral?: string };

/** Two wordings of the "host your own" prompt are being compared. */
export type Wording = 'a' | 'b';

/** Half the guests get each wording. Worked out from their link, so the same
 *  guest always sees the same one and nothing needs remembering. */
export const wordingFor = (guestId: string): Wording => {
  let sum = 0;
  for (let i = 0; i < guestId.length; i += 1) sum = (sum * 31 + guestId.charCodeAt(i)) % 65521;
  return sum % 2 === 0 ? 'a' : 'b';
};

export const signupHref = (source: string, eventId?: string, wording?: Wording): string => {
  const params = new URLSearchParams({ from: source });
  if (eventId) params.set('event', eventId);
  if (wording) params.set('w', wording);
  return `/signup?${params}`;
};

/** The current page's source, if its link had one. Browser only. */
const signupSourceFromLocation = (): SignupSource | null => {
  const params = new URLSearchParams(window.location.search);
  const source = params.get('from');
  if (!source) return null;
  const event = params.get('event');
  const wording = params.get('w');
  return {
    signup_source: source,
    ...(event ? { signup_event: event } : {}),
    ...(wording ? { signup_wording: wording } : {}),
  };
};

/** The guest page they came from and the host who shared their link, if any. Browser only. */
export const signupOrigin = (): SignupOrigin => {
  const referral = new URLSearchParams(window.location.search).get('ref');
  return { ...signupSourceFromLocation(), ...(referral ? { referral } : {}) };
};

/** Carries the source along when switching between sign up and sign in: signing
 *  in with Google can also create the account. Browser only. */
export const withSignupSource = (href: string): string => {
  const params = new URLSearchParams(window.location.search);
  const kept = new URLSearchParams();
  ['from', 'event', 'w', 'ref'].forEach((key) => {
    const value = params.get(key);
    if (value) kept.set(key, value);
  });
  const extra = kept.toString();
  return extra ? `${href}${href.includes('?') ? '&' : '?'}${extra}` : href;
};
