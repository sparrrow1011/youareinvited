/**
 * Remembers where a new host came from, so signups from guest pages can be counted.
 * Stored for 30 days; anything older or malformed is ignored.
 */
const KEY = 'signup_source';
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

export type SignupSource = { signup_source: string; signup_event?: string };

export function rememberSignupSource(source: string, eventId?: string) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ source, eventId, at: Date.now() }));
  } catch {
    // Private mode or storage full: tracking is optional.
  }
}

export function readSignupSource(): SignupSource | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (typeof saved?.source !== 'string' || Date.now() - Number(saved.at) > MAX_AGE_MS) {
      localStorage.removeItem(KEY);
      return null;
    }
    return {
      signup_source: saved.source,
      ...(typeof saved.eventId === 'string' ? { signup_event: saved.eventId } : {}),
    };
  } catch {
    return null;
  }
}

export function clearSignupSource() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // ignore
  }
}
