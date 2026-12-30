/**
 * Counts signups that came from a guest page. The source travels in the signup
 * link itself, so nothing is stored on the guest's device.
 */
export type SignupSource = { signup_source: string; signup_event?: string };

export const signupHref = (source: string, eventId?: string): string => {
  const params = new URLSearchParams({ from: source });
  if (eventId) params.set('event', eventId);
  return `/signup?${params}`;
};

/** The current signup page's source, if its link had one. Browser only. */
export const signupSourceFromLocation = (): SignupSource | null => {
  const params = new URLSearchParams(window.location.search);
  const source = params.get('from');
  if (!source) return null;
  const event = params.get('event');
  return { signup_source: source, ...(event ? { signup_event: event } : {}) };
};
