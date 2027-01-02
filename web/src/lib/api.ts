import axios from 'axios';
import { getToken, getRefreshToken, setTokens, clearToken, type SessionTokens } from './auth';
import { isExpiredJwt } from './jwt';
import type { GuestRef } from './guestRef';
import { signupOrigin } from './signupSource';

// Local runs must never fall back to production: in `next dev` (and in a
// browser on localhost) the default is the local Django server. Set
// BACKEND_URL / NEXT_PUBLIC_API_URL explicitly to point somewhere else.
const PRODUCTION_BACKEND_URL = 'https://backend.v0.youare-invited.com';
const LOCAL_BACKEND_PORT = 8000;
const DEFAULT_SERVER_BACKEND_URL =
  process.env.NODE_ENV === 'development'
    ? `http://127.0.0.1:${LOCAL_BACKEND_PORT}`
    : PRODUCTION_BACKEND_URL;
const PRODUCTION_DIRECT_API_BASE_URL = `${PRODUCTION_BACKEND_URL}/api`;
const PRODUCTION_BROWSER_API_HOSTS = new Set([
  'bidden.live',
  'www.bidden.live',
  'youare-invited.com',
  'www.youare-invited.com',
]);
const LOCAL_BROWSER_API_HOSTS = new Set(['localhost', '127.0.0.1']);

const getDefaultApiBaseUrl = (): string => {
  if (typeof window === 'undefined') {
    return `${(process.env.BACKEND_URL || DEFAULT_SERVER_BACKEND_URL).replace(/\/$/, '')}/api`;
  }

  const { hostname } = window.location;
  if (LOCAL_BROWSER_API_HOSTS.has(hostname)) {
    return `http://${hostname}:${LOCAL_BACKEND_PORT}/api`;
  }

  if (PRODUCTION_BROWSER_API_HOSTS.has(hostname)) {
    return PRODUCTION_DIRECT_API_BASE_URL;
  }

  return '/api';
};

const normalizeApiBaseUrl = (rawUrl?: string): string => {
  const candidate = (rawUrl || getDefaultApiBaseUrl()).trim();

  if (candidate.startsWith('/')) {
    return candidate.replace(/\/$/, '');
  }

  try {
    const parsed = new URL(candidate);
    const isLocalHttp =
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (!isLocalHttp && parsed.protocol === 'http:') {
      parsed.protocol = 'https:';
      return parsed.toString().replace(/\/$/, '');
    }

    return parsed.toString().replace(/\/$/, '');
  } catch {
    return getDefaultApiBaseUrl();
  }
};

const API_BASE_URL = normalizeApiBaseUrl(process.env.NEXT_PUBLIC_API_URL);
const API_ORIGIN = (() => {
  if (API_BASE_URL.startsWith('/')) {
    if (typeof window !== 'undefined') {
      return window.location.origin;
    }
    return (process.env.BACKEND_URL || DEFAULT_SERVER_BACKEND_URL).replace(/\/$/, '');
  }

  try {
    return new URL(API_BASE_URL).origin;
  } catch {
    return (process.env.BACKEND_URL || DEFAULT_SERVER_BACKEND_URL).replace(/\/$/, '');
  }
})();

export const resolveMediaUrl = (pathOrUrl?: string | null): string => {
  if (!pathOrUrl) return '';
  const value = pathOrUrl.trim();

  if (/^https?:\/\//i.test(value)) return value;

  const normalizedPath = value.startsWith('/') ? value : `/${value}`;
  if (API_BASE_URL.startsWith('/')) return normalizedPath;
  return `${API_ORIGIN}${normalizedPath}`;
};

export const buildApiUrl = (path: string): string => {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  return `${API_BASE_URL}${normalizedPath}`;
};

export const api = axios.create({
  baseURL: API_BASE_URL,
  headers: {
    'Content-Type': 'application/json',
  },
});

const AUTH_FREE_PATHS = ['/auth/login/', '/auth/register/', '/auth/refresh/', '/auth/google/', '/auth/verify-email/'];
let hasRedirectedForExpiredSession = false;

const isAuthFreePath = (url?: string): boolean => {
  if (!url) return false;
  return AUTH_FREE_PATHS.some((path) => url.includes(path));
};

// Guest pages work without an account. Someone who once signed in on this
// browser and whose session has expired should still see them, not the login.
const GUEST_PAGE_PREFIXES = ['/invite/', '/invitation/', '/c/', '/a/', '/o/', '/g/', '/gift/', '/wall/', '/photo-wall/'];

const onGuestPage = (): boolean =>
  typeof window !== 'undefined' && (
    GUEST_PAGE_PREFIXES.some((prefix) => window.location.pathname.startsWith(prefix))
    || /^\/events\/[^/]+\/photos\/?$/.test(window.location.pathname)  // the venue's photo code
  );

const redirectToSessionExpiredLogin = (): void => {
  if (typeof window === 'undefined' || hasRedirectedForExpiredSession || onGuestPage()) {
    return;
  }

  hasRedirectedForExpiredSession = true;
  const next = encodeURIComponent(`${window.location.pathname}${window.location.search}`);
  window.location.href = `/login?reason=session-expired&next=${next}`;
};

// Quiet renewal. When the 1-hour access token is close to running out, the
// refresh token is swapped for a new pair before the request goes out. One swap
// runs at a time, across every open tab: refresh tokens change on each use, so
// two tabs spending the same one would sign the second tab out.
const EXPIRY_MARGIN_MS = 30_000;
const REFRESH_LOCK = 'bidden-session-refresh';
let refreshInFlight: Promise<string | null> | null = null;

const freshAccess = (): string | null => {
  const access = getToken();
  return access && !isExpiredJwt(access, Date.now() + EXPIRY_MARGIN_MS) ? access : null;
};

const swapRefreshToken = async (): Promise<string | null> => {
  // Another tab may have renewed while this one waited for the lock.
  const renewed = freshAccess();
  if (renewed) return renewed;

  const refresh = getRefreshToken();
  if (!refresh || isExpiredJwt(refresh)) return null;
  try {
    const response = await axios.post<SessionTokens>(`${API_BASE_URL}/auth/refresh/`, { refresh });
    setTokens(response.data);
    return response.data.access;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response && [400, 401].includes(error.response.status)) {
      clearToken();  // ended, used elsewhere, or the account is gone
    }
    return null;  // offline or a server error: keep the tokens and let the call fail
  }
};

export const refreshSession = (): Promise<string | null> => {
  if (!refreshInFlight) {
    const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
    // locks.request resolves with the callback's settled value; TypeScript's DOM types nest the promise.
    const run = locks
      ? (locks.request(REFRESH_LOCK, swapRefreshToken) as unknown as Promise<string | null>)
      : swapRefreshToken();
    refreshInFlight = run.finally(() => {
      refreshInFlight = null;
    });
  }
  return refreshInFlight;
};

/** A usable access token, renewed first if needed; null when signed out. */
export const getFreshToken = async (): Promise<string | null> => freshAccess() ?? refreshSession();

const hadSession = (): boolean => !!(getToken() || getRefreshToken());

// Attach JWT to every request
api.interceptors.request.use(async (config) => {
  if (isAuthFreePath(config.url) || !hadSession()) {
    return config;
  }

  const token = await getFreshToken();
  if (!token) {
    clearToken();
    if (onGuestPage()) return config;  // carry on signed out
    redirectToSessionExpiredLogin();
    return Promise.reject(new axios.CanceledError('Session expired.'));
  }

  config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const config = error.config as (typeof error.config & { _renewed?: boolean }) | undefined;
    if (error.response?.status === 401 && config && !isAuthFreePath(config.url)) {
      // The access token was refused early (a password change elsewhere, a clock
      // that runs fast). Renew once and retry; if that fails the session is over.
      if (!config._renewed && getRefreshToken()) {
        config._renewed = true;
        const token = await refreshSession();
        if (token) {
          config.headers.Authorization = `Bearer ${token}`;
          return api.request(config);
        }
      }
      clearToken();
      redirectToSessionExpiredLogin();
    }
    return Promise.reject(error);
  }
);

// Auth service
export interface AuthTokens {
  access: string;
  refresh: string;
}

export interface AuthUser {
  id: number;
  email: string;
  username: string;
  display_name: string;
  avatar_initial: string;
  brand_name: string;
  brand_logo_url: string | null;
  show_event_branding: boolean;
  email_verified: boolean;
  /** The most credit one new host can earn them, or 0 when referrals are off. */
  referral_max_kobo: number;
}

export interface AccountSettings extends AuthUser {
  /** False for hosts who only sign in with Google. */
  has_password: boolean;
  watermark_override: boolean;
  default_whatsapp_message_template: string;
  total_events: number;
  protected_events: number;
  frontend_url: string;
  backend_url: string;
  media_storage: 'local' | 's3' | 'unconfigured';
  can_upload_brand_logo: boolean;
  team_access_mode: 'security_pin_links';
}

export interface AccountSettingsUpdate {
  display_name?: string;
  email?: string;
  brand_name?: string;
  show_event_branding?: boolean;
  default_whatsapp_message_template?: string;
  current_password?: string;
  new_password?: string;
  clear_brand_logo?: boolean;
}

export const authService = {
  register: async (email: string, password: string): Promise<void> => {
    // Tells us when a host came from a guest page or another host's link (see signupSource.ts).
    const response = await api.post<AuthTokens>('/auth/register/', { email, password, ...signupOrigin() });
    setTokens(response.data);
  },

  login: async (email: string, password: string): Promise<void> => {
    const response = await api.post<AuthTokens>('/auth/login/', { email, password });
    setTokens(response.data);
  },

  logout: async (): Promise<void> => {
    try {
      // Retires this browser's refresh token so it can't be used again.
      await api.post('/auth/logout/', { refresh: getRefreshToken() });
    } catch {
      // ignore errors on logout
    } finally {
      clearToken();
    }
  },

  /** Ends every session on every device, this browser included. */
  logoutEverywhere: async (): Promise<void> => {
    try {
      await api.post('/auth/logout/', { everywhere: true });
    } finally {
      clearToken();
    }
  },

  me: async (): Promise<AuthUser> => {
    const response = await api.get<AuthUser>('/auth/me/');
    return response.data;
  },

  getSettings: async (): Promise<AccountSettings> => {
    const response = await api.get<AccountSettings>('/auth/settings/');
    return response.data;
  },

  updateSettings: async (data: AccountSettingsUpdate | FormData): Promise<AccountSettings> => {
    const isMultipart = typeof FormData !== 'undefined' && data instanceof FormData;
    const response = await api.patch<AccountSettings & { tokens?: AuthTokens }>(
      '/auth/settings/',
      data,
      isMultipart ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined
    );
    // A new password signs out every other device; this one gets fresh tokens.
    const { tokens, ...settings } = response.data;
    if (tokens) setTokens(tokens);
    return settings;
  },

  exportData: async (): Promise<Blob> => {
    const response = await api.get('/auth/export/', {
      responseType: 'blob',
    });
    return response.data;
  },

  /** Confirm with the password, or with the email for hosts who only sign in with Google. */
  deleteAccount: async (confirmation: { password: string } | { email: string }): Promise<void> => {
    await api.delete('/auth/delete/', {
      data: confirmation,
    });
  },

  google: async (idToken: string): Promise<void> => {
    // Google also creates accounts, so say where a new host came from.
    const response = await api.post<AuthTokens>('/auth/google/', { id_token: idToken, ...signupOrigin() });
    setTokens(response.data);
  },

  resendVerification: async (): Promise<void> => {
    await api.post('/auth/resend-verification/');
  },
};

/** Adds one to today's totals for a "host your own" prompt. Never blocks the page. */
export const countSignupPrompt = (place: string, wording: string, action: 'shown' | 'tapped'): void => {
  api.post('/signup-prompts/', { place, wording, action }).catch(() => undefined);
};

// Event types
export type Occasion = 'wedding' | 'trad' | 'introduction' | 'birthday' | 'owambe' | 'naming' | 'graduation' | 'thanksgiving' | 'remembrance' | 'other';

/** Same list and order as the backend's Occasion choices. */
export const OCCASIONS: { id: Occasion; label: string; icon: string }[] = [
  { id: 'wedding', label: 'Wedding', icon: 'favorite' },
  { id: 'trad', label: 'Traditional engagement', icon: 'diversity_1' },
  { id: 'introduction', label: 'Introduction', icon: 'handshake' },
  { id: 'birthday', label: 'Birthday', icon: 'cake' },
  { id: 'owambe', label: 'Owambe party', icon: 'celebration' },
  { id: 'naming', label: 'Naming ceremony', icon: 'child_care' },
  { id: 'graduation', label: 'Graduation', icon: 'school' },
  { id: 'thanksgiving', label: 'Thanksgiving service', icon: 'church' },
  { id: 'remembrance', label: 'Celebration of life', icon: 'local_florist' },
  { id: 'other', label: 'Something else', icon: 'event' },
];

export interface Event {
  id: string;
  owner: number;
  name: string;
  date: string;
  start_time: string | null;
  description: string;
  venue_name: string;
  venue_address: string;
  google_maps_url: string;
  parking_info: string;
  hotel_info: string;
  travel_note: string;
  dress_code?: string;
  background_image: string | null;
  theme_hero_image: string | null;
  theme_secondary_image: string | null;
  qr_zone: Record<string, number> | null;
  name_zone: Record<string, number | string> | null;
  tag_zone: Record<string, number | string> | null;
  has_security_pin: boolean;
  whatsapp_message_template: string;
  theme: string;
  theme_data: Record<string, unknown>;
  guest_app_template: 'classic' | 'spotlight';
  schedule_items: EventScheduleItem[];
  gift_links: EventGiftLink[];
  /** Shown on the guest page, e.g. "#AdeAndTolu2027". Empty means none. */
  hashtag?: string;
  /** Shown on the guest page from the day after the event. Empty = a default message. */
  thank_you_message?: string;
  meal_menu?: MealDish[];
  /** The wishes guestbook on the guest page. */
  wishes_mode?: WishesMode;
  /** What kind of event: picks the starting template and invite wording. */
  occasion?: Occasion | '';
  /** When a host confirmed they may share their guests' details (NDPA). Needed before adding guests. */
  guest_consent_at?: string | null;
  created_at: string;
  features: Record<string, boolean>;
  /** What this event's plan allows. Set by the backend from payments. */
  plan?: EventPlan;
  /** The signed-in user's role on this event. */
  my_role?: EventRole | null;
  owner_name?: string;
  /** Set when the event is part of a celebration (several events, one guest list). */
  celebration?: { id: string; name: string } | null;
}

export interface EventScheduleItem {
  id?: string;
  time: string;
  title: string;
  description: string;
  sort_order: number;
}

export interface EventGiftLink {
  id?: string;
  title: string;
  url: string;
  description: string;
  is_active: boolean;
  sort_order: number;
}

export interface EventCreate {
  name: string;
  date: string;
  description?: string;
  start_time?: string | null;
  venue_name?: string;
  venue_address?: string;
  google_maps_url?: string;
  parking_info?: string;
  hotel_info?: string;
  travel_note?: string;
  dress_code?: string;
  hashtag?: string;
  /** Leave a dish's id out to add a new one. */
  meal_menu?: Array<Omit<MealDish, 'id'> & { id?: string }>;
  thank_you_message?: string;
  wishes_mode?: WishesMode;
  occasion?: Occasion | '';
  theme_hero_image?: File | string | null;
  theme_secondary_image?: File | string | null;
  theme?: string;
  theme_data?: Record<string, unknown>;
  guest_app_template?: 'classic' | 'spotlight';
  schedule_items?: EventScheduleItem[];
  gift_links?: EventGiftLink[];
}

// Event service
// ── Event home checklist ───────────────────────────────────

/** Where a step is done: an event page tab, or 'upgrade' for checkout. */
export type ChecklistTab = 'guests' | 'reminders' | 'design' | 'guest_app' | 'sharing' | 'team' | 'upgrade' | 'home';

export interface ChecklistStep {
  key: string;
  title: string;
  detail: string;
  optional: boolean;
  tab: ChecklistTab;
  done: boolean;
  skipped: boolean;
}

export interface EventChecklist {
  steps: ChecklistStep[];
  progress: { done: number; total: number };
  next_step: ChecklistStep | null;
  days_to_go: number;
  guests: number;
  sent: number;
  replied: number;
  failed_messages: number;
}

export interface EventSummary {
  id: string;
  name: string;
  date: string;
  days_to_go: number;
  progress: { done: number; total: number };
  next_step: Pick<ChecklistStep, 'key' | 'title' | 'tab'> | null;
}

export interface AttentionItem {
  event_id: string;
  event_name: string;
  kind: 'countdown' | 'unsent' | 'unanswered' | 'failed';
  text: string;
  tab: ChecklistTab;
  count: number;
}

export interface Attention {
  events: EventSummary[];
  items: AttentionItem[];
}

export const eventService = {
  getAll: async (): Promise<Event[]> => {
    const response = await api.get<Event[]>('/events/');
    return response.data;
  },

  /** The host confirms they may share their guests' details (NDPA), once per event. */
  giveGuestConsent: async (id: string): Promise<{ guest_consent_at: string; consent_text: string }> => {
    const response = await api.post<{ guest_consent_at: string; consent_text: string }>(`/events/${id}/guest-consent/`);
    return response.data;
  },

  checklist: async (id: string): Promise<EventChecklist> => {
    const response = await api.get<EventChecklist>(`/events/${id}/checklist/`);
    return response.data;
  },

  skipChecklistStep: async (id: string, key: string, skipped = true): Promise<EventChecklist> => {
    const response = await api.post<EventChecklist>(`/events/${id}/checklist/skip/`, { key, skipped });
    return response.data;
  },

  /** The dashboard: progress per event and what needs doing soon. */
  attention: async (): Promise<Attention> => {
    const response = await api.get<Attention>('/events/attention/');
    return response.data;
  },

  getById: async (id: string): Promise<Event> => {
    const response = await api.get<Event>(`/events/${id}/`);
    return response.data;
  },

  create: async (data: EventCreate): Promise<Event> => {
    const response = await api.post<Event>('/events/', data);
    return response.data;
  },

  update: async (id: string, data: Partial<EventCreate> | FormData): Promise<Event> => {
    const isMultipart = typeof FormData !== 'undefined' && data instanceof FormData;
    const response = await api.patch<Event>(
      `/events/${id}/`,
      data,
      isMultipart ? { headers: { 'Content-Type': 'multipart/form-data' } } : undefined
    );
    return response.data;
  },

  delete: async (id: string): Promise<void> => {
    await api.delete(`/events/${id}/`);
  },

  setSecurityPin: (id: string, pin: string | null) =>
    api.post(`/events/${id}/set_security_pin/`, { pin }),

  listPhotos: async (eventId: string, invitationId: string): Promise<EventPhoto[]> => {
    const res = await api.get<EventPhoto[]>(`/events/${eventId}/photos/`, {
      params: { invitation: invitationId },
    });
    return res.data;
  },

  listPhotosAsOwner: async (eventId: string): Promise<EventPhoto[]> => {
    const res = await api.get<EventPhoto[]>(`/events/${eventId}/photos/`);
    return res.data;
  },

  uploadPhoto: async (eventId: string, invitationId: string, file: File): Promise<EventPhoto> => {
    const fd = new FormData();
    fd.append('image', file);
    const res = await api.post<EventPhoto>(
      `/events/${eventId}/photos/?invitation=${invitationId}`,
      fd,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  deletePhoto: async (eventId: string, photoId: string): Promise<void> => {
    await api.delete(`/events/${eventId}/photos/${photoId}/`);
  },

  /** What guests chose from the menu. */
  meals: async (eventId: string): Promise<EventMeals> => (await api.get(`/events/${eventId}/meals/`)).data,

  mealsExport: async (eventId: string): Promise<Blob> =>
    (await api.get(`/events/${eventId}/meals/export/`, { responseType: 'blob' })).data,

  /** These album photos as a zip. Null if they have all been deleted. */
  photosZip: async (eventId: string, photoIds: string[]): Promise<Blob | null> => {
    const res = await api.get(`/events/${eventId}/photos-download/`, {
      params: { photos: photoIds.join(',') }, responseType: 'blob', validateStatus: (status) => status === 200 || status === 404,
    });
    return res.status === 404 ? null : res.data;
  },

  photoQrUrl: (eventId: string): string =>
    buildApiUrl(`/events/${eventId}/photo-qr/`),

  /** Fetch the venue QR PNG via axios (carries JWT) and return a blob object URL. */
  fetchPhotoQrBlob: async (eventId: string): Promise<string> => {
    const res = await api.get(`/events/${eventId}/photo-qr/`, { responseType: 'blob' });
    return URL.createObjectURL(res.data);
  },
};

export interface MealDish {
  id: string;
  name: string;
  description: string;
}

type MealGuest = { id: string; name: string; table: string };

export interface EventMeals {
  dishes: Array<MealDish & { count: number }>;
  /** Everyone coming, and how many of them have a meal. */
  people: number;
  chosen: number;
  /** `wrote` is the meal a guest typed before there was a menu. */
  waiting: Array<MealGuest & { missing: number; people: number; wrote: string }>;
  allergies: Array<MealGuest & { allergies: string }>;
  /** Invitations with no reply yet. */
  not_replied: number;
}

export interface Invitation {
  id: string;
  event: string;
  event_name: string;
  event_date: string;
  event_start_time: string | null;
  event_venue_name: string;
  event_venue_address: string;
  event_google_maps_url: string;
  event_parking_info: string;
  event_hotel_info: string;
  event_travel_note: string;
  event_dress_code?: string;
  event_theme: string;
  event_theme_data: Record<string, unknown>;
  event_theme_hero_image: string | null;
  event_theme_secondary_image: string | null;
  event_guest_app_template: 'classic' | 'spotlight';
  event_schedule_items: EventScheduleItem[];
  event_gift_links: EventGiftLink[];
  /** Dishes to choose from. Empty: guests type a meal instead. */
  event_meal_menu?: MealDish[];
  gift_page?: { id: string; title: string } | null;
  /** Aso-ebi this guest can order now: the event's own and its celebration's. */
  aso_ebis?: { id: string; title: string }[];
  /** Stands in for the id on gift and aso-ebi links, which get shared. */
  guest_ref?: string;
  event_hashtag?: string;
  /** The host's thank-you, shown from the day after the event (B5). Empty = a default. */
  event_thank_you_message?: string;
  /** True from the day after the event: the guest page becomes a thank-you. */
  event_is_over?: boolean;
  /** Photos the guest adds also show on a screen at the venue. */
  event_photo_wall_on?: boolean;
  /** The wishes guestbook: hidden from the page when off. */
  event_wishes_mode?: WishesMode;
  event_occasion?: Occasion | '';
  /** Set when the guest removed their details from their invitation page. */
  details_removed_at?: string | null;
  /** Which wallets the entry pass can be added to (each is off until its keys are set). */
  wallet?: { apple: boolean; google: boolean };
  event_has_template: boolean;
  name: string;
  seat_number: string;
  tag: string;
  table_number: string;
  group_label: string;
  phone_number: string | null;
  qr_code: string;
  e_invite_image: string;
  view_count: number;
  first_viewed_at: string | null;
  last_viewed_at: string | null;
  checked_in: boolean;
  checked_in_at: string | null;
  rsvp_attending: boolean;
  rsvp_responded_at: string | null;
  rsvp_guest_count: number;
  /** How many people this invitation admits (host sets it). */
  party_size: number;
  /** People who have come through the gate (can exceed party_size: flagged). */
  arrived_count: number;
  meal_preference: string;
  /** Dish id to how many, for the whole party. */
  meal_choices?: Record<string, number>;
  allergies: string;
  /** When the guest agreed to share their allergies with the host. */
  allergies_consent_at: string | null;
  needs_parking: boolean;
  needs_hotel_info: boolean;
  rsvp_note: string;
  created_at: string;
  updated_at: string;
  invitation_url: string;
  whatsapp_share_url: string;
  /** When the invitation last went out on WhatsApp, from the app or by the host. */
  whatsapp_sent_at?: string | null;
  brand_name: string;
  brand_logo_url: string | null;
  show_event_branding: boolean;
  /** Whose brand it is: the host's own, or their planner's. */
  brand_by?: 'host' | 'planner' | '';
  event_features: Record<string, boolean>;
}

export interface EventPhoto {
  id: string;
  image_url: string;
  uploaded_at: string;
  uploaded_by_name?: string | null;
  /** Hosts only. '' = not checked yet. */
  wall_state?: '' | 'shown' | 'hidden';
}

// Live photo wall ----------------------------------------------------------------

/** The photo wall as its hosts see it. */
export interface PhotoWallSettings {
  /** False when the event's plan has no photo album. */
  available: boolean;
  on: boolean;
  review: boolean;
  /** The screen's secret link. Empty while it is off. */
  key: string;
  waiting: number;
}

export interface WallPhoto {
  id: string;
  image_url: string;
  by: string;
}

/** What the screen at the venue shows. */
export interface PhotoWall {
  event: string;
  name: string;
  hashtag: string;
  occasion: Occasion | '';
  look: string;
  colourway: string;
  count: number;
  photos: WallPhoto[];
}

export const photoWallService = {
  wall: async (key: string): Promise<PhotoWall> => (await api.get(`/photo-wall/${key}/`)).data,
  settings: async (eventId: string): Promise<PhotoWallSettings> => (await api.get(`/events/${eventId}/photo-wall/`)).data,
  update: async (eventId: string, data: { on?: boolean; review?: boolean; new_link?: boolean }): Promise<PhotoWallSettings> =>
    (await api.patch(`/events/${eventId}/photo-wall/`, data)).data,
  setPhoto: async (eventId: string, photoId: string, state: 'shown' | 'hidden'): Promise<void> => {
    await api.patch(`/events/${eventId}/photos/${photoId}/`, { wall_state: state });
  },
};

export interface InvitationCreate {
  name: string;
  seat_number?: string;
  tag?: string;
  phone_number?: string;
}

export interface InvitationStats {
  total_invitations: number;
  checked_in: number;
  pending: number;
  check_in_rate: number;
}

export interface PaginatedInvitations {
  count: number;
  page: number;
  page_size: number;
  total_pages: number;
  results: Invitation[];
  stats?: InvitationStats;
}

export interface AnalyticsTotals {
  total_events: number;
  invitations_sent: number;
  invitation_opens: number;
  viewed_invitations: number;
  whatsapp_shares: number;
  link_shares: number;
  total_shares: number;
  checked_in: number;
  pending: number;
  check_in_rate: number;
  view_rate: number;
}

export interface AnalyticsFunnel {
  created: number;
  viewed: number;
  arrived: number;
}

export interface AnalyticsGuestStatus {
  checked_in: number;
  pending: number;
}

export interface AnalyticsTagBreakdown {
  tag: string;
  count: number;
  checked_in: number;
  pending: number;
  check_in_rate: number;
}

export interface AnalyticsEventComparison {
  event_id: string;
  event_name: string;
  event_date: string;
  invitations_sent: number;
  viewed_invitations: number;
  invitation_opens: number;
  whatsapp_shares: number;
  link_shares: number;
  total_shares: number;
  checked_in: number;
  pending: number;
  view_rate: number;
  check_in_rate: number;
}

export interface AnalyticsCheckInHour {
  hour: number;
  label: string;
  count: number;
}

export interface InvitationAnalytics {
  totals: AnalyticsTotals;
  funnel: AnalyticsFunnel;
  guest_status: AnalyticsGuestStatus;
  tag_breakdown: AnalyticsTagBreakdown[];
  event_comparison: AnalyticsEventComparison[];
  peak_check_in_times: AnalyticsCheckInHour[];
  check_in_by_hour: AnalyticsCheckInHour[];
  warning?: string;
}

export const invitationService = {
  /** Link that downloads the guest's entry pass as an Apple Wallet .pkpass. */
  appleWalletUrl: (id: string): string => buildApiUrl(`/invitations/${id}/wallet/apple/`),

  /** The "Save to Google Wallet" link for the guest's entry pass. */
  googleWalletUrl: async (id: string): Promise<string> => {
    const response = await api.get<{ url: string }>(`/invitations/${id}/wallet/google/`);
    return response.data.url;
  },

  // Get all invitations
  getAll: async (): Promise<Invitation[]> => {
    const response = await api.get<Invitation[]>('/invitations/');
    return response.data;
  },

  getForEvent: async (
    eventId: string,
    options?: {
      page?: number;
      pageSize?: number;
      search?: string;
      rsvp?: 'attending' | 'not_attending' | 'no_response' | '';
      checkInStatus?: 'checked_in' | 'pending' | '';
      openStatus?: 'opened' | 'not_opened' | '';
    }
  ): Promise<PaginatedInvitations> => {
    const response = await api.get<PaginatedInvitations>('/invitations/', {
      params: {
        event: eventId,
        page: options?.page ?? 1,
        page_size: options?.pageSize ?? 20,
        search: options?.search || undefined,
        rsvp: options?.rsvp || undefined,
        check_in_status: options?.checkInStatus || undefined,
        open_status: options?.openStatus || undefined,
      },
    });
    return response.data;
  },

  // Get single invitation
  getById: async (id: string, options?: { trackView?: boolean }): Promise<Invitation> => {
    const response = await api.get<Invitation>(`/invitations/${id}/`, {
      params: options?.trackView ? { track_view: '1' } : undefined,
    });
    return response.data;
  },

  // Create new invitation
  create: async (data: InvitationCreate): Promise<Invitation> => {
    const response = await api.post<Invitation>('/invitations/', data);
    return response.data;
  },

  // Update invitation
  update: async (id: string, data: Partial<InvitationCreate>): Promise<Invitation> => {
    const response = await api.patch<Invitation>(`/invitations/${id}/`, data);
    return response.data;
  },

  // Delete invitation
  delete: async (id: string): Promise<void> => {
    await api.delete(`/invitations/${id}/`);
  },

  bulkDelete: async (
    eventId: string,
    invitationIds: string[]
  ): Promise<{ deleted: number }> => {
    const response = await api.post('/invitations/bulk_delete/', {
      event: eventId,
      invitation_ids: invitationIds,
    });
    return response.data;
  },

  // Check in guest
  checkIn: async (id: string, securityToken?: string): Promise<Invitation> => {
    const response = await api.post<Invitation>(`/invitations/${id}/check_in/`, {}, {
      headers: securityToken ? { 'X-Security-Token': securityToken } : {},
    });
    return response.data;
  },

  // Admin undo check-in
  undoCheckIn: async (id: string): Promise<Invitation> => {
    const response = await api.post<Invitation>(`/invitations/${id}/admin_undo_check_in/`);
    return response.data;
  },

  // Regenerate images
  regenerateImages: async (id: string): Promise<Invitation> => {
    const response = await api.post<Invitation>(`/invitations/${id}/regenerate_images/`);
    return response.data;
  },

  // Get stats
  getStats: async (): Promise<InvitationStats> => {
    const response = await api.get<InvitationStats>('/invitations/stats/');
    return response.data;
  },

  getAnalytics: async (): Promise<InvitationAnalytics> => {
    const response = await api.get<InvitationAnalytics>('/invitations/analytics/');
    return response.data;
  },

  exportAnalytics: async (): Promise<Blob> => {
    const response = await api.get('/invitations/analytics/export/', {
      responseType: 'blob',
    });
    return response.data;
  },

  trackShare: async (id: string, channel: 'whatsapp' | 'link'): Promise<void> => {
    await api.post(`/invitations/${id}/track_share/`, { channel });
  },

  /** The guest erases their phone number, meal and notes (NDPA). */
  removeMyDetails: async (id: string): Promise<Invitation> => {
    const response = await api.post<Invitation>(`/invitations/${id}/remove-my-details/`);
    return response.data;
  },

  rsvp: async (
    id: string,
    data: {
      attending: boolean;
      guest_count?: number;
      meal_preference?: string;
      meal_choices?: Record<string, number>;
      allergies?: string;
      /** Required when allergies is filled in: they are health data. */
      allergies_consent?: boolean;
      needs_parking?: boolean;
      needs_hotel_info?: boolean;
      note?: string;
    }
  ): Promise<Invitation> => {
    const response = await api.post<Invitation>(`/invitations/${id}/rsvp/`, data);
    return response.data;
  },

  // Bulk import from CSV
  bulkImport: async (
    eventId: string,
    file: File,
  ): Promise<{ created: number; errors: string[]; warnings?: string[]; pending_images: number }> => {
    const form = new FormData();
    form.append('event', eventId);
    form.append('file', file);
    const response = await api.post('/invitations/bulk_import/', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return response.data;
  },

  // Bulk send WhatsApp messages
  /** Plans that send for the host. Others use each guest's whatsapp_share_url and markSent. */
  bulkSendWhatsApp: async (
    eventId: string,
    invitationIds: string[],
    channel?: SendChannel,
  ): Promise<{
    invitation_count: number;
    failed_count: number;
    link_preview: string;
    timestamp: string;
    sent_via: 'termii' | 'meta' | 'twilio' | 'sms' | 'wa_me';
    channel?: SendChannel;
    /** Guests left out because the app already sent theirs. */
    already_sent_count?: number;
    /** True when messages are being sent by a background job. */
    queued?: boolean;
  }> => {
    const response = await api.post('/invitations/bulk_send_whatsapp/', {
      event: eventId,
      invitation_ids: invitationIds,
      ...(channel ? { channel } : {}),
    });
    return response.data;
  },

  /** The host opened WhatsApp to send these guests their invitation themselves. */
  markSent: async (eventId: string, invitationIds: string[]): Promise<void> => {
    await api.post('/invitations/mark_sent/', { event: eventId, invitation_ids: invitationIds });
  },
};

// ── Messaging (WhatsApp and SMS) ───────────────
/** whatsapp_sms = WhatsApp first, SMS if WhatsApp fails. */
export type SendChannel = 'whatsapp' | 'sms' | 'whatsapp_sms';

export interface MessagingChannels {
  whatsapp: boolean;
  sms: boolean;
  whatsapp_sms: boolean;
  whatsapp_provider: 'termii' | 'meta' | 'twilio';
}

export const messagingService = {
  /** Which channels automatic sending can use right now. */
  getChannels: async (): Promise<MessagingChannels> => {
    const response = await api.get('/messaging/channels/');
    return response.data;
  },
};

// ── Gates ─────────────────────────────────────────────────────

export interface Gate {
  id: number;
  name: string;
}

export interface GateArrivals {
  invitations: number;
  expected_people: number;
  arrived_people: number;
  parties_arrived: number;
  parties_over: number;
  by_gate: { gate_id: number | null; name: string; people: number }[];
  by_table: { table: string; expected: number; arrived: number }[];
}

export interface EventGates {
  gates: Gate[];
  /** False on free events: one gate only. */
  multiple_gates: boolean;
  max_gates: number;
  totals: GateArrivals;
}

export const gateService = {
  list: async (eventId: string): Promise<EventGates> => {
    const response = await api.get(`/events/${eventId}/gates/`);
    return response.data;
  },
  create: async (eventId: string, name: string): Promise<EventGates> => {
    const response = await api.post(`/events/${eventId}/gates/`, { name });
    return response.data;
  },
  rename: async (eventId: string, gateId: number, name: string): Promise<EventGates> => {
    const response = await api.patch(`/events/${eventId}/gates/${gateId}/`, { name });
    return response.data;
  },
  remove: async (eventId: string, gateId: number): Promise<EventGates> => {
    const response = await api.delete(`/events/${eventId}/gates/${gateId}/`);
    return response.data;
  },
};

// ── RSVP reminders ────────────────────────────────────────────

export interface Reminder {
  id: number;
  days_before: number;
  /** "HH:MM", Lagos time */
  send_time: string;
  /** ISO datetime the reminder goes out */
  send_at: string;
  enabled: boolean;
  channel: SendChannel;
  status: 'scheduled' | 'sending' | 'sent' | 'skipped';
  skip_reason: string;
  sent_at: string | null;
  recipient_count: number;
  sent_count: number;
  failed_count: number;
  /** Guests it reached who have RSVP'd since; null until sent. */
  rsvp_since: number | null;
}

export interface EventReminders {
  /** False on free events: reminders come with a paid plan. */
  available: boolean;
  channels: MessagingChannels;
  /** Guests with no RSVP, a phone number and no reminder yet: who the next one goes to. */
  audience_count: number;
  /** Reminders left on the plan; null = no limit. */
  reminders_left: number | null;
  max_reminders: number;
  reminders: Reminder[];
}

export type ReminderInput = Partial<Pick<Reminder, 'days_before' | 'send_time' | 'enabled' | 'channel'>>;

export const reminderService = {
  list: async (eventId: string): Promise<EventReminders> => {
    const response = await api.get(`/events/${eventId}/reminders/`);
    return response.data;
  },
  create: async (eventId: string, data: ReminderInput): Promise<Reminder> => {
    const response = await api.post(`/events/${eventId}/reminders/`, data);
    return response.data;
  },
  update: async (eventId: string, reminderId: number, data: ReminderInput): Promise<Reminder> => {
    const response = await api.patch(`/events/${eventId}/reminders/${reminderId}/`, data);
    return response.data;
  },
  remove: async (eventId: string, reminderId: number): Promise<void> => {
    await api.delete(`/events/${eventId}/reminders/${reminderId}/`);
  },
};

// ── Plans & payments (Paystack) ───────────────────────────────

export interface EventPlan {
  source: 'free' | 'paid' | 'planner';
  is_paid: boolean;
  tier: string | null;
  tier_name: string;
  /** null = unlimited */
  guest_limit: number | null;
  guest_count: number;
  watermark: boolean;
  auto_send: boolean;
  auto_reminders: boolean;
  /** Invitations the app can still send for this event; null = no limit. */
  invites_left: number | null;
  gallery: boolean;
  /** Paid events can name several gates. */
  multiple_gates: boolean;
  /** Guests bought on top of the tier's limit (already included in guest_limit). */
  extra_guests: number;
  pack_size: number;
  /** Price of `pack_size` more guests, when this event's plan sells them. */
  pack_price_kobo: number | null;
}

export interface PlanTier {
  code: string;
  name: string;
  price_kobo: number;
  guest_limit: number | null;
  /** Price of 100 more guests on top of guest_limit, when sold. */
  extra_pack_price_kobo: number | null;
  removes_watermark: boolean;
  /** The app messages the guests. False: the host sends from their own WhatsApp. */
  auto_send: boolean;
  auto_reminders: boolean;
  gallery: boolean;
  /** Why the event can't buy this plan, when plans are fetched for an event. */
  problem?: { code: 'already_unlocked' | 'already_on_tier' | 'loses_features' | 'too_small' | 'not_ready'; detail: string } | null;
  /** Present when plans are fetched for an event: what upgrading would cost. 0 = already included. */
  upgrade_price_kobo?: number;
  /** Referral credit that comes off that price at checkout. */
  credit_kobo?: number;
}

export interface PlansResponse {
  free_guest_limit: number;
  payments_enabled: boolean;
  tiers: PlanTier[];
  event_plan?: EventPlan;
}

export interface PaymentRecord {
  id: string;
  reference: string;
  kind: 'event_plan' | 'planner_pass' | 'guest_pack';
  event: string | null;
  event_name: string;
  tier: string | null;
  /** What was bought: the event tier's name, the planner plan's, or "300 extra guests". */
  tier_name: string;
  /** Extra guests bought (guest packs only). */
  guests: number;
  /** What was charged, after any credit. */
  amount_kobo: number;
  credit_kobo: number;
  refunded_kobo: number;
  currency: string;
  status: 'pending' | 'success' | 'failed';
  channel: string;
  paid_at: string | null;
  created_at: string;
}

/** Error body when an event is at its guest limit, or a planner at their month's guests (HTTP 402). */
export interface GuestLimitError {
  detail: string;
  code: 'guest_limit_reached' | 'planner_guest_limit_reached';
  guest_limit: number;
  guest_count: number;
  requested: number;
  /** Price of 100 more guests, when they can be bought. */
  pack_price_kobo: number | null;
}

export const isGuestLimitError = (data: unknown): data is GuestLimitError => {
  const code = typeof data === 'object' && data !== null ? (data as { code?: string }).code : undefined;
  return code === 'guest_limit_reached' || code === 'planner_guest_limit_reached';
};

const NAIRA = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });

export const formatNaira = (kobo: number): string => NAIRA.format(kobo / 100);

export const billingService = {
  getPlans: async (eventId?: string): Promise<PlansResponse> => {
    const response = await api.get('/plans/', { params: eventId ? { event: eventId } : undefined });
    return response.data;
  },

  /** Starts a Paystack checkout; send the browser to `authorization_url`. */
  checkout: async (
    eventId: string,
    tier: string,
  ): Promise<{ authorization_url: string; reference: string; amount_kobo: number; tier: string }> => {
    const response = await api.post(`/events/${eventId}/checkout/`, { tier });
    return response.data;
  },

  /** Starts a Paystack checkout for `packs` × 100 more guests on this event. */
  buyGuests: async (
    eventId: string,
    packs: number,
  ): Promise<{ authorization_url: string; reference: string; amount_kobo: number; guests: number }> =>
    (await api.post(`/events/${eventId}/guest_pack/`, { packs })).data,

  verify: async (reference: string): Promise<{ payment: PaymentRecord; event_plan?: EventPlan }> => {
    const response = await api.post('/payments/verify/', { reference });
    return response.data;
  },

  listPayments: async (): Promise<PaymentRecord[]> => {
    const response = await api.get('/payments/');
    return response.data;
  },
};

export type EventRole = 'owner' | 'co_host' | 'planner' | 'usher';
export type MemberRole = Exclude<EventRole, 'owner'>;

export const ROLE_LABELS: Record<EventRole, string> = {
  owner: 'Owner',
  co_host: 'Co-host',
  planner: 'Planner',
  usher: 'Usher',
};

export const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  co_host: 'Edits the event, manages guests, sends invites and sees analytics.',
  planner: 'Same as a co-host. For the planner or coordinator running the day.',
  usher: 'Checks guests in at the gate. Sees names, tables and seats only.',
};

/** Owner, co-host and planner can run the event; ushers only check guests in. */
export const canManageEvent = (event?: Pick<Event, 'my_role'> | null): boolean =>
  !event?.my_role || event.my_role !== 'usher';

export const isEventOwner = (event?: Pick<Event, 'my_role'> | null): boolean =>
  !event?.my_role || event.my_role === 'owner';

export interface TeamMember {
  id: number;
  user_id: number;
  name: string;
  email: string;
  role: MemberRole;
  created_at: string;
}

export interface TeamInvite {
  id: string;
  role: MemberRole;
  label: string;
  url: string;
  status: 'pending' | 'accepted' | 'revoked' | 'expired';
  created_at: string;
  expires_at: string;
}

export interface EventTeam {
  owner: { user_id: number; name: string; email: string; role: 'owner' };
  members: TeamMember[];
  invites: TeamInvite[];
  can_manage_team: boolean;
}

export interface InvitePreview {
  /** Exactly one of event and celebration is set. */
  event?: { id: string; name: string; date: string };
  celebration?: { id: string; name: string; events: { id: string; name: string; date: string }[] };
  role: MemberRole;
  invited_by: string;
  status: TeamInvite['status'];
  your_role?: EventRole | null;
}

export interface AcceptInviteResult {
  detail: string;
  code: 'joined' | 'already_member';
  event_id?: string;
  celebration_id?: string;
  role?: EventRole;
}

export const teamService = {
  get: async (eventId: string): Promise<EventTeam> => {
    const response = await api.get(`/events/${eventId}/members/`);
    return response.data;
  },

  createInvite: async (eventId: string, role: MemberRole, label = ''): Promise<TeamInvite> => {
    const response = await api.post(`/events/${eventId}/invites/`, { role, label });
    return response.data;
  },

  revokeInvite: async (eventId: string, inviteId: string): Promise<void> => {
    await api.delete(`/events/${eventId}/invites/${inviteId}/`);
  },

  changeRole: async (eventId: string, memberId: number, role: MemberRole): Promise<TeamMember> => {
    const response = await api.patch(`/events/${eventId}/members/${memberId}/`, { role });
    return response.data;
  },

  /** Owner removes a member, or a member removes themselves (leave). */
  removeMember: async (eventId: string, memberId: number): Promise<void> => {
    await api.delete(`/events/${eventId}/members/${memberId}/`);
  },

  previewInvite: async (token: string): Promise<InvitePreview> => {
    const response = await api.get(`/member-invites/${token}/`);
    return response.data;
  },

  acceptInvite: async (token: string): Promise<AcceptInviteResult> => {
    const response = await api.post(`/member-invites/${token}/accept/`);
    return response.data;
  },

  /** The gate token a PIN would give, for anyone signed in with a role on the event. */
  gateToken: async (eventId: string): Promise<string> => {
    const response = await api.post(`/events/${eventId}/gate_token/`);
    return response.data.token;
  },
};

export default invitationService;

// Celebrations (roadmap 2.1): several events with one guest list and one team.

export interface CelebrationEventSummary {
  id: string;
  name: string;
  date: string;
  start_time?: string | null;
  venue_name?: string;
  theme?: string;
  invited?: number;
  rsvp_yes?: number;
  rsvp_no?: number;
  arrived?: number;
}

export interface Celebration {
  id: string;
  name: string;
  description: string;
  /** The event whose theme dresses the guest's one page; null = first with a theme. */
  look_event: string | null;
  guest_consent_at: string | null;
  created_at: string;
  owner_name: string;
  my_role: EventRole | null;
  guest_count: number;
  events: CelebrationEventSummary[];
}

export interface CelebrationGuestEvent {
  invitation_id: string;
  rsvp: 'yes' | 'no' | null;
  arrived_count: number;
}

export interface CelebrationGuest {
  id: string;
  name: string;
  phone_number: string;
  party_size: number;
  details_removed_at: string | null;
  /** Keyed by event id: the events this guest is ticked for. */
  events: Record<string, CelebrationGuestEvent>;
}

export interface CelebrationGuestInput {
  name?: string;
  phone_number?: string;
  party_size?: number;
  events?: string[];
}

export interface PublicCelebrationEvent {
  event_id: string;
  name: string;
  date: string;
  start_time: string | null;
  venue_name: string;
  venue_address: string;
  google_maps_url: string;
  theme?: string;
  invitation_id: string;
  rsvp: 'yes' | 'no' | null;
  rsvp_guest_count: number;
  party_size: number;
}

export interface PublicCelebrationGuest {
  celebration: { name: string; description: string };
  /** Which of the guest's invitations dresses the page (theme and card). */
  look_invitation_id?: string | null;
  guest: { id: string; ref?: string; name: string; party_size: number; details_removed_at: string | null };
  events: PublicCelebrationEvent[];
  aso_ebis: { id: string; title: string }[];
  gift_page?: { id: string; title: string; remembrance?: boolean } | null;
  /** Each event's full guest page, in the same order as events. */
  invitations?: Invitation[];
  /** The tab to open first: the event the link names, else the next one. */
  open_invitation_id?: string | null;
}

export const canManageCelebration = (celebration?: Pick<Celebration, 'my_role'> | null): boolean =>
  ['owner', 'co_host', 'planner'].includes(celebration?.my_role ?? '');

export const celebrationService = {
  list: async (): Promise<Celebration[]> => (await api.get('/celebrations/')).data,
  get: async (id: string): Promise<Celebration> => (await api.get(`/celebrations/${id}/`)).data,
  create: async (name: string, description = ''): Promise<Celebration> =>
    (await api.post('/celebrations/', { name, description })).data,
  update: async (id: string, data: Partial<Pick<Celebration, 'name' | 'description' | 'look_event'>>): Promise<Celebration> =>
    (await api.patch(`/celebrations/${id}/`, data)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/celebrations/${id}/`);
  },
  addEvent: async (id: string, eventId: string): Promise<Celebration> =>
    (await api.post(`/celebrations/${id}/events/`, { event_id: eventId })).data,
  removeEvent: async (id: string, eventId: string): Promise<Celebration> =>
    (await api.delete(`/celebrations/${id}/events/${eventId}/`)).data,

  guests: async (id: string): Promise<CelebrationGuest[]> => (await api.get(`/celebrations/${id}/guests/`)).data,
  addGuest: async (id: string, data: CelebrationGuestInput): Promise<CelebrationGuest> =>
    (await api.post(`/celebrations/${id}/guests/`, data)).data,
  updateGuest: async (id: string, guestId: string, data: CelebrationGuestInput): Promise<CelebrationGuest> =>
    (await api.patch(`/celebrations/${id}/guests/${guestId}/`, data)).data,
  removeGuest: async (id: string, guestId: string): Promise<void> => {
    await api.delete(`/celebrations/${id}/guests/${guestId}/`);
  },
  importGuests: async (id: string, eventId: string): Promise<{ created: number; linked: number }> =>
    (await api.post(`/celebrations/${id}/guests/import/`, { event_id: eventId })).data,
  giveGuestConsent: async (id: string): Promise<{ guest_consent_at: string; consent_text: string }> =>
    (await api.post(`/celebrations/${id}/guest-consent/`)).data,

  team: async (id: string): Promise<EventTeam> => (await api.get(`/celebrations/${id}/members/`)).data,
  createInvite: async (id: string, role: MemberRole, label = ''): Promise<TeamInvite> =>
    (await api.post(`/celebrations/${id}/invites/`, { role, label })).data,
  revokeInvite: async (id: string, inviteId: string): Promise<void> => {
    await api.delete(`/celebrations/${id}/invites/${inviteId}/`);
  },
  changeRole: async (id: string, memberId: number, role: MemberRole): Promise<void> => {
    await api.patch(`/celebrations/${id}/members/${memberId}/`, { role });
  },
  removeMember: async (id: string, memberId: number): Promise<void> => {
    await api.delete(`/celebrations/${id}/members/${memberId}/`);
  },

  /** One request for the whole page. `open` names the event to open first and
   *  counts that view; `view` counts a view of another tab. */
  publicGuest: async (
    guestId: string,
    options?: { open?: string | null; view?: string },
  ): Promise<PublicCelebrationGuest> =>
    (await api.get(`/celebration-guests/${guestId}/`, {
      params: options?.view
        ? { view: options.view }
        : options && 'open' in options ? { track_view: '1', ...(options.open ? { e: options.open } : {}) } : undefined,
    })).data,
  removeMyDetails: async (guestId: string): Promise<PublicCelebrationGuest> =>
    (await api.post(`/celebration-guests/${guestId}/remove-my-details/`)).data,
};

// Wishes guestbook ---------------------------------------------------------------

/** off: no guestbook. open: wishes show at once. review: a host checks each one first. */
export type WishesMode = 'off' | 'open' | 'review';

export interface Wish {
  id: string;
  name: string;
  message: string;
  created_at: string;
}

/** The guest's own wish. Neither showing nor waiting = the host hid it. */
export interface MyWish extends Wish {
  showing: boolean;
  waiting: boolean;
}

export interface Guestbook {
  mode: WishesMode;
  count: number;
  mine: MyWish | null;
  results: Wish[];
  /** Pass back as `before` for the next page. Null on the last one. */
  older: string | null;
}

export interface HostWish extends Wish {
  state: 'new' | 'shown' | 'hidden';
  showing: boolean;
}

export interface HostGuestbook {
  mode: WishesMode;
  count: number;
  waiting: number;
  results: HostWish[];
  older: string | null;
}

export const wishService = {
  // Guests: the invitation id is their key.
  list: async (invitationId: string, before?: string): Promise<Guestbook> =>
    (await api.get(`/invitations/${invitationId}/wishes/`, { params: { before } })).data,
  save: async (invitationId: string, message: string): Promise<MyWish> =>
    (await api.put(`/invitations/${invitationId}/wishes/`, { message })).data,
  removeMine: async (invitationId: string): Promise<void> => {
    await api.delete(`/invitations/${invitationId}/wishes/`);
  },
  // Hosts.
  listForHost: async (eventId: string, options: { before?: string; waiting?: boolean } = {}): Promise<HostGuestbook> =>
    (await api.get(`/events/${eventId}/wishes/`, {
      params: { before: options.before, waiting: options.waiting ? 1 : undefined },
    })).data,
  setState: async (eventId: string, wishId: string, state: 'shown' | 'hidden'): Promise<HostWish> =>
    (await api.patch(`/events/${eventId}/wishes/${wishId}/`, { state })).data,
  remove: async (eventId: string, wishId: string): Promise<void> => {
    await api.delete(`/events/${eventId}/wishes/${wishId}/`);
  },
  exportCsv: async (eventId: string): Promise<Blob> =>
    (await api.get(`/events/${eventId}/wishes/export/`, { responseType: 'blob' })).data,
};

// Aso-ebi (roadmap 2.2) ---------------------------------------------------------

export interface AsoEbiTarget {
  type: 'celebration' | 'event';
  id: string;
  name: string;
  date: string | null;
  occasion?: Occasion | '';
  /** The theme the event's guest page wears, so this screen can match it. */
  look?: string;
  /** The host's colour option for that theme (B6). */
  colourway?: string;
}

export interface AsoEbiOption {
  id: string;
  name: string;
  colour: string;
  description: string;
  price_kobo: number;
  image_url: string | null;
  remaining: number | null;
  quantity_available?: number | null;
  is_active?: boolean;
  sort_order?: number;
  ordered?: number;
}

export interface AsoEbiSummary {
  orders: number;
  paid_orders: number;
  pending_orders: number;
  transfers_to_confirm: number;
  collected: number;
  paid_kobo: number;
  pending_kobo: number;
  refunds_needed: number;
}

export interface AsoEbi {
  id: string;
  title: string;
  description: string;
  order_deadline: string | null;
  collection_note: string;
  bank_name: string;
  account_number: string;
  account_name: string;
  is_open: boolean;
  accepting_orders: boolean;
  online_payments: boolean;
  target: AsoEbiTarget;
  is_owner: boolean;
  summary: AsoEbiSummary;
  created_at: string;
  options?: AsoEbiOption[];
  online?: {
    switched_on: boolean;
    payout_ready: boolean;
    active: boolean;
    fee_percent: number;
    fee_flat_kobo: number;
  };
}

export type AsoEbiSettings = Partial<Pick<AsoEbi,
  'title' | 'description' | 'order_deadline' | 'collection_note' | 'bank_name' | 'account_number' |
  'account_name' | 'is_open' | 'online_payments'>>;

export type AsoEbiOrderStatus = 'pending' | 'paid' | 'cancelled';
export type AsoEbiPaymentMethod = '' | 'transfer' | 'cash' | 'online';

export interface AsoEbiOrderItem {
  option: string;
  name: string;
  unit_price_kobo: number;
  quantity: number;
}

export interface AsoEbiOrder {
  id: string;
  buyer_name: string;
  buyer_phone: string;
  buyer_email: string;
  note: string;
  status: AsoEbiOrderStatus;
  payment_method: AsoEbiPaymentMethod;
  subtotal_kobo: number;
  fee_kobo: number;
  total_kobo: number;
  transfer_claimed_at: string | null;
  paid_at: string | null;
  collected_at: string | null;
  added_by_host: boolean;
  created_at: string;
  items: AsoEbiOrderItem[];
}

export interface AsoEbiOrderInput {
  buyer_name: string;
  buyer_phone?: string;
  buyer_email?: string;
  note?: string;
  items: { option: string; quantity: number }[];
}

export interface PublicAsoEbi {
  id: string;
  title: string;
  description: string;
  order_deadline: string | null;
  collection_note: string;
  accepting_orders: boolean;
  target: AsoEbiTarget;
  host_name: string;
  options: AsoEbiOption[];
  can_pay_online: boolean;
  fee_percent: number;
  fee_flat_kobo: number;
}

export interface PublicAsoEbiOrder extends Omit<AsoEbiOrder, 'added_by_host'> {
  aso_ebi: { id: string; title: string; target: AsoEbiTarget; collection_note: string; host_name: string };
  can_pay_online: boolean;
  online_total_kobo: number;
  bank?: { bank_name: string; account_number: string; account_name: string } | null;
  authorization_url?: string | null;
  payment_error?: string;
}

export interface PayoutAccountInfo {
  switched_on: boolean;
  account: {
    bank_code: string;
    bank_name: string;
    account_number: string;
    account_name: string;
    ready: boolean;
  } | null;
}

/** Same rule as the backend: percent rounded up, plus a flat amount. */
export const asoEbiFee = (subtotalKobo: number, percent: number, flatKobo: number): number =>
  subtotalKobo > 0 ? Math.ceil((subtotalKobo * percent) / 100) + flatKobo : 0;

const MULTIPART = { headers: { 'Content-Type': 'multipart/form-data' } };

/** JSON, or multipart when a photo is attached. In multipart, null is sent as an
 * empty value, which the API reads as null (e.g. clearing a stock limit). */
const optionBody = (data: Record<string, unknown>, image?: File | null): [FormData | Record<string, unknown>, object | undefined] => {
  if (!image) return [data, undefined];
  const form = new FormData();
  Object.entries(data).forEach(([key, value]) => {
    if (value !== undefined) form.append(key, value === null ? '' : String(value));
  });
  form.append('image', image);
  return [form, MULTIPART];
};

export const asoEbiService = {
  list: async (target: { celebration?: string; event?: string }): Promise<AsoEbi[]> =>
    (await api.get('/aso-ebi/', { params: target })).data,
  get: async (id: string): Promise<AsoEbi> => (await api.get(`/aso-ebi/${id}/`)).data,
  create: async (target: { celebration?: string; event?: string }, title: string): Promise<AsoEbi> =>
    (await api.post('/aso-ebi/', { ...target, title })).data,
  update: async (id: string, data: AsoEbiSettings): Promise<AsoEbi> =>
    (await api.patch(`/aso-ebi/${id}/`, data)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/aso-ebi/${id}/`);
  },

  addOption: async (id: string, data: Record<string, unknown>, image?: File | null): Promise<AsoEbiOption> =>
    (await api.post(`/aso-ebi/${id}/options/`, ...optionBody(data, image))).data,
  updateOption: async (id: string, optionId: string, data: Record<string, unknown>, image?: File | null): Promise<AsoEbiOption> =>
    (await api.patch(`/aso-ebi/${id}/options/${optionId}/`, ...optionBody(data, image))).data,
  removeOption: async (id: string, optionId: string): Promise<AsoEbiOption | null> =>
    (await api.delete(`/aso-ebi/${id}/options/${optionId}/`)).data || null,

  orders: async (id: string): Promise<AsoEbiOrder[]> => (await api.get(`/aso-ebi/${id}/orders/`)).data,
  addOrder: async (id: string, data: AsoEbiOrderInput & { payment_method?: 'transfer' | 'cash' | '' }): Promise<AsoEbiOrder> =>
    (await api.post(`/aso-ebi/${id}/orders/`, data)).data,
  updateOrder: async (
    id: string,
    orderId: string,
    data: { status?: AsoEbiOrderStatus; payment_method?: 'transfer' | 'cash'; collected?: boolean; note?: string },
  ): Promise<AsoEbiOrder> => (await api.patch(`/aso-ebi/${id}/orders/${orderId}/`, data)).data,
  exportOrders: async (id: string): Promise<Blob> =>
    (await api.get(`/aso-ebi/${id}/orders/export/`, { responseType: 'blob' })).data,

  payoutAccount: async (): Promise<PayoutAccountInfo> => (await api.get('/payout-account/')).data,
  savePayoutAccount: async (bankCode: string, accountNumber: string): Promise<PayoutAccountInfo> =>
    (await api.put('/payout-account/', { bank_code: bankCode, account_number: accountNumber })).data,
  banks: async (): Promise<{ name: string; code: string }[]> => (await api.get('/payout-account/banks/')).data,

  publicGet: async (id: string): Promise<PublicAsoEbi> => (await api.get(`/aso-ebi-shop/${id}/`)).data,
  publicOrder: async (
    id: string,
    data: AsoEbiOrderInput & { consent: boolean; pay_online: boolean } & GuestRef,
  ): Promise<PublicAsoEbiOrder> => (await api.post(`/aso-ebi-shop/${id}/orders/`, data)).data,
  myOrder: async (orderId: string): Promise<PublicAsoEbiOrder> => (await api.get(`/aso-ebi-orders/${orderId}/`)).data,
  transferSent: async (orderId: string): Promise<PublicAsoEbiOrder> =>
    (await api.post(`/aso-ebi-orders/${orderId}/transfer-sent/`)).data,
  removeMyDetails: async (orderId: string): Promise<PublicAsoEbiOrder> =>
    (await api.post(`/aso-ebi-orders/${orderId}/remove-my-details/`)).data,
  pay: async (orderId: string, email: string): Promise<{ authorization_url: string }> =>
    (await api.post(`/aso-ebi-orders/${orderId}/pay/`, { email })).data,
  verify: async (orderId: string): Promise<PublicAsoEbiOrder> =>
    (await api.post(`/aso-ebi-orders/${orderId}/verify/`)).data,
};

// Digital gifts (roadmap 2.3) ---------------------------------------------------

export interface WishlistItem {
  id: string;
  name: string;
  description: string;
  price_kobo: number;
  allow_partial: boolean;
  image_url: string | null;
  percent: number;
  remaining_kobo: number;
  given_kobo?: number;
  is_active?: boolean;
  sort_order?: number;
}

export interface GiftSummary {
  gifts: number;
  received: number;
  received_kobo: number;
  pending: number;
  pending_kobo: number;
  transfers_to_confirm: number;
  to_thank: number;
}

export interface GiftPage {
  id: string;
  title: string;
  message: string;
  accepts_cash: boolean;
  bank_name: string;
  account_number: string;
  account_name: string;
  is_open: boolean;
  online_payments: boolean;
  target: AsoEbiTarget;
  is_owner: boolean;
  summary: GiftSummary;
  wall: GiftWallSettings;
  created_at: string;
  items?: WishlistItem[];
  online?: AsoEbi['online'];
}

/** The live gift wall, as its hosts see it. */
export interface GiftWallSettings {
  available: boolean;
  on: boolean;
  review: boolean;
  key: string;
  showing: number;
  waiting: number;
}

export type GiftPageSettings = Partial<Pick<GiftPage,
  'title' | 'message' | 'accepts_cash' | 'bank_name' | 'account_number' | 'account_name' | 'is_open' | 'online_payments'>>;

export type GiftStatus = 'pending' | 'received' | 'cancelled';

export interface Gift {
  id: string;
  giver_name: string;
  giver_phone: string;
  giver_email: string;
  message: string;
  amount_kobo: number;
  fee_kobo: number;
  total_kobo: number;
  item: { id: string; name: string } | null;
  status: GiftStatus;
  payment_method: AsoEbiPaymentMethod;
  transfer_claimed_at: string | null;
  received_at: string | null;
  thanked_at: string | null;
  added_by_host: boolean;
  wall: { agreed: boolean; show_amount: boolean; state: '' | 'shown' | 'hidden' };
  created_at: string;
}

/** One gift on the screen at the venue. The id is the wall's own, not the gift's. */
export interface WallGift {
  id: string;
  name: string;
  message: string;
  amount_kobo: number | null;
  item: string | null;
  received_at: string;
}

export interface GiftWall {
  gift_page: string;
  is_open: boolean;
  target: AsoEbiTarget;
  count: number;
  gifts: WallGift[];
}

export interface GiftInput {
  giver_name: string;
  giver_phone?: string;
  giver_email?: string;
  message?: string;
  amount_kobo: number;
  item?: string | null;
}

export interface PublicGiftPage {
  id: string;
  title: string;
  message: string;
  accepts_cash: boolean;
  is_open: boolean;
  target: AsoEbiTarget;
  host_name: string;
  items: WishlistItem[];
  can_pay_online: boolean;
  wall_on: boolean;
  fee_percent: number;
  fee_flat_kobo: number;
}

export interface PublicGift extends Omit<Gift, 'added_by_host' | 'thanked_at' | 'wall'> {
  wall: { available: boolean; show: boolean; show_amount: boolean };
  gift_page: { id: string; title: string; target: AsoEbiTarget; host_name: string };
  can_pay_online: boolean;
  online_total_kobo: number;
  bank?: { bank_name: string; account_number: string; account_name: string } | null;
  authorization_url?: string | null;
  payment_error?: string;
}

export const giftService = {
  list: async (target: { celebration?: string; event?: string }): Promise<GiftPage[]> =>
    (await api.get('/gift-pages/', { params: target })).data,
  get: async (id: string): Promise<GiftPage> => (await api.get(`/gift-pages/${id}/`)).data,
  create: async (target: { celebration?: string; event?: string }): Promise<GiftPage> =>
    (await api.post('/gift-pages/', target)).data,
  update: async (id: string, data: GiftPageSettings): Promise<GiftPage> =>
    (await api.patch(`/gift-pages/${id}/`, data)).data,
  remove: async (id: string): Promise<void> => {
    await api.delete(`/gift-pages/${id}/`);
  },

  addItem: async (id: string, data: Record<string, unknown>, image?: File | null): Promise<WishlistItem> =>
    (await api.post(`/gift-pages/${id}/items/`, ...optionBody(data, image))).data,
  updateItem: async (id: string, itemId: string, data: Record<string, unknown>, image?: File | null): Promise<WishlistItem> =>
    (await api.patch(`/gift-pages/${id}/items/${itemId}/`, ...optionBody(data, image))).data,
  removeItem: async (id: string, itemId: string): Promise<WishlistItem | null> =>
    (await api.delete(`/gift-pages/${id}/items/${itemId}/`)).data || null,

  gifts: async (id: string): Promise<Gift[]> => (await api.get(`/gift-pages/${id}/gifts/`)).data,
  addGift: async (id: string, data: GiftInput & { payment_method: 'transfer' | 'cash' }): Promise<Gift> =>
    (await api.post(`/gift-pages/${id}/gifts/`, data)).data,
  updateGift: async (
    id: string,
    giftId: string,
    data: { status?: GiftStatus; payment_method?: 'transfer' | 'cash'; thanked?: boolean; wall_state?: 'shown' | 'hidden' },
  ): Promise<Gift> => (await api.patch(`/gift-pages/${id}/gifts/${giftId}/`, data)).data,
  exportGifts: async (id: string): Promise<Blob> =>
    (await api.get(`/gift-pages/${id}/gifts/export/`, { responseType: 'blob' })).data,

  publicGet: async (id: string): Promise<PublicGiftPage> => (await api.get(`/gift-shop/${id}/`)).data,
  give: async (
    id: string,
    data: GiftInput & { consent: boolean; pay_online: boolean; wall?: boolean; wall_amount?: boolean } & GuestRef,
  ): Promise<PublicGift> => (await api.post(`/gift-shop/${id}/gifts/`, data)).data,
  myGift: async (giftId: string): Promise<PublicGift> => (await api.get(`/gifts/${giftId}/`)).data,
  transferSent: async (giftId: string): Promise<PublicGift> => (await api.post(`/gifts/${giftId}/transfer-sent/`)).data,
  wall: async (key: string): Promise<GiftWall> => (await api.get(`/gift-wall/${key}/`)).data,
  updateWall: async (id: string, data: { on?: boolean; review?: boolean; new_link?: boolean }): Promise<GiftPage> =>
    (await api.patch(`/gift-pages/${id}/wall/`, data)).data,
  wallChoice: async (giftId: string, data: { show: boolean; show_amount: boolean }): Promise<PublicGift> =>
    (await api.post(`/gifts/${giftId}/wall/`, data)).data,
  removeMyDetails: async (giftId: string): Promise<PublicGift> => (await api.post(`/gifts/${giftId}/remove-my-details/`)).data,
  pay: async (giftId: string, email: string): Promise<{ authorization_url: string }> =>
    (await api.post(`/gifts/${giftId}/pay/`, { email })).data,
  verify: async (giftId: string): Promise<PublicGift> => (await api.post(`/gifts/${giftId}/verify/`)).data,
};

// ── Printable cards (roadmap 2.5) ───────────────────────────────────────────

export type CardPrintLayout = 'a5' | 'a4';
export type CardPrintStatus = 'queued' | 'running' | 'done' | 'failed';

export interface CardPrint {
  id: string;
  layout: CardPrintLayout;
  tag: string;
  status: CardPrintStatus;
  card_count: number;
  error: string;
  created_at: string;
  finished_at: string | null;
  download_url: string | null;
}

export interface CardPrintList {
  prints: CardPrint[];
  tags: string[];
  guest_count: number;
}

export const cardPrintService = {
  list: async (eventId: string): Promise<CardPrintList> =>
    (await api.get(`/events/${eventId}/card-prints/`)).data,
  create: async (eventId: string, data: { layout: CardPrintLayout; tag?: string }): Promise<CardPrint> =>
    (await api.post(`/events/${eventId}/card-prints/`, data)).data,
  get: async (eventId: string, printId: string): Promise<CardPrint> =>
    (await api.get(`/events/${eventId}/card-prints/${printId}/`)).data,
  /** The finished PDF. Signed-in only: it holds every guest's gate QR. */
  download: async (eventId: string, printId: string): Promise<Blob> =>
    (await api.get(`/events/${eventId}/card-prints/${printId}/download/`, { responseType: 'blob' })).data,
};

// ── Planner workspace (roadmap 2.6) ───────────────────────────

export interface PlannerPlan {
  code: string;
  name: string;
  days: number;
  price_kobo: number;
  event_limit: number;
  /** Guests a month across covered events; null = no limit. */
  monthly_guest_limit: number | null;
  extra_pack_price_kobo: number | null;
  /** Referral credit that comes off the price at checkout. */
  credit_kobo?: number;
}

/** The planner's guests this month across the events their pass covers. */
export interface PlannerGuests {
  monthly_limit: number | null;
  /** Bought for this month. */
  extra: number;
  /** monthly_limit + extra; null = no limit. */
  limit: number | null;
  used: number;
  pack_size: number;
  pack_price_kobo: number | null;
}

export interface PlannerPass {
  /** They have a brand name or logo to show on client events. */
  has_brand: boolean;
  active: boolean;
  plan: PlannerPlan | null;
  until: string | null;
  days_left: number | null;
  event_limit: number;
  covered_count: number;
  guests: PlannerGuests;
  plans: PlannerPlan[];
  payments_enabled: boolean;
}

export interface PlannerBoardEvent {
  id: string;
  name: string;
  date: string;
  start_time: string | null;
  venue_name: string;
  days_to_go: number;
  role: 'owner' | 'co_host' | 'planner' | 'usher' | null;
  celebration: { id: string; name: string } | null;
  can_cover: boolean;
  client: { id: string; name: string } | null;
  covered: boolean;
  /** Guests see the planner's brand on this event. */
  show_brand: boolean;
  plan: { source: EventPlan['source']; tier_name: string; is_paid: boolean };
  guests: number;
  sent: number;
  replied: number;
  attending: number;
  arrived: number;
  collected_kobo: number;
  failed_messages: number;
  progress: { done: number; total: number };
  next_step: { key: string; title: string; tab: string } | null;
}

export interface PlannerBoard {
  upcoming: PlannerBoardEvent[];
  past: PlannerBoardEvent[];
  totals: { upcoming: number; this_month: number; guests: number; collected_kobo: number };
  planner: PlannerPass;
}

export interface PlannerClient {
  id: string;
  name: string;
  phone: string;
  email: string;
  notes: string;
  events: { id: string; name: string; date: string }[];
  created_at: string;
}

export type PlannerClientInput = Pick<PlannerClient, 'name' | 'phone' | 'email' | 'notes'>;

/** Hosts bring hosts: this host's link and the credit it earned. */
export interface ReferralSummary {
  on: boolean;
  code: string;
  link: string;
  percent: number;
  max_kobo: number;
  balance_kobo: number;
  /** Set aside for checkouts started but not paid yet. */
  held_kobo: number;
  earned_kobo: number;
  joined: number;
  paid: number;
  recent: { amount_kobo: number; at: string }[];
}

export const referralService = {
  get: async (): Promise<ReferralSummary> => (await api.get('/referrals/')).data,
};

export const plannerService = {
  getPass: async (): Promise<PlannerPass> => (await api.get('/planner/')).data,
  /** Starts a Paystack checkout for a pass; send the browser to `authorization_url`. */
  checkout: async (plan: string): Promise<{ authorization_url: string; reference: string }> =>
    (await api.post('/planner/checkout/', { plan })).data,
  /** Starts a Paystack checkout for `packs` × 100 more guests this month. */
  buyGuests: async (packs: number): Promise<{ authorization_url: string; reference: string }> =>
    (await api.post('/planner/guest_pack/', { packs })).data,
  verify: async (reference: string): Promise<{ payment: PaymentRecord; planner?: PlannerPass }> =>
    (await api.post('/payments/verify/', { reference })).data,
  getBoard: async (): Promise<PlannerBoard> => (await api.get('/planner/events/')).data,
  updateEvent: async (
    eventId: string,
    data: { client?: string | null; covered?: boolean; show_brand?: boolean },
  ): Promise<PlannerBoardEvent> => (await api.patch(`/planner/events/${eventId}/`, data)).data,
  listClients: async (): Promise<PlannerClient[]> => (await api.get('/planner/clients/')).data,
  createClient: async (data: PlannerClientInput): Promise<PlannerClient> =>
    (await api.post('/planner/clients/', data)).data,
  updateClient: async (id: string, data: Partial<PlannerClientInput>): Promise<PlannerClient> =>
    (await api.patch(`/planner/clients/${id}/`, data)).data,
  deleteClient: async (id: string): Promise<void> => {
    await api.delete(`/planner/clients/${id}/`);
  },
};
