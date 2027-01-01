import axios from 'axios';
import { freshAdminToken, logoutAdmin, refreshAdminSession } from './auth';

const api = axios.create({
  baseURL: '/api',
});

let hasRedirectedForAuthFailure = false;

// Attach JWT as Bearer token on every request, renewing it first when it is
// about to run out (the 1-hour token is swapped quietly; see lib/auth.ts).
api.interceptors.request.use(async (config) => {
  const token = freshAdminToken() ?? (typeof window !== 'undefined' ? await refreshAdminSession() : null);
  if (token) {
    config.headers['Authorization'] = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const status = error.response?.status;
    const config = error.config as (typeof error.config & { _renewed?: boolean }) | undefined;

    // Refused early (a password change elsewhere, a fast clock): renew once and retry.
    if (typeof window !== 'undefined' && status === 401 && config && !config._renewed) {
      config._renewed = true;
      const token = await refreshAdminSession();
      if (token) {
        config.headers['Authorization'] = `Bearer ${token}`;
        return api.request(config);
      }
    }

    if (typeof window !== 'undefined' && (status === 401 || status === 403)) {
      await logoutAdmin();

      if (!hasRedirectedForAuthFailure) {
        hasRedirectedForAuthFailure = true;
        const reason = status === 403 ? 'access-denied' : 'session-expired';
        const next = encodeURIComponent(window.location.pathname);
        window.location.href = `/?reason=${reason}&next=${next}`;
      }
    }

    return Promise.reject(error);
  },
);

// ── Types ─────────────────────────────────────────────────────────────────────

export interface PlatformStats {
  total_users: number;
  total_events: number;
  total_invitations: number;
  checkins_today: number;
  checkin_rate: number;
}

export interface GrowthPoint {
  date: string;
  new_users: number;
  new_events: number;
}

export interface SignupSources {
  days: number;
  new_hosts: number;
  from_guest_pages: number;
  from_referrals: number;
  share_percent: number;
  places: {
    place: string;
    label: string;
    signups: number;
    wordings: { wording: string; shown: number; tapped: number; signups: number; signup_rate: number }[];
  }[];
}

export interface AdminUser {
  id: number;
  email: string;
  plan: 'free' | 'pro';
  watermark_override: boolean;
  event_count: number;
  invitation_count: number;
  created_at: string;
}

export interface UserEvent {
  id: string;
  name: string;
  date: string;
  invitation_count: number;
  has_template: boolean;
  features: Record<string, boolean>;
}

// ── API helpers ───────────────────────────────────────────────────────────────

export const statsApi = {
  getStats: () => api.get<PlatformStats>('/superadmin/stats/').then((r) => r.data),
  getGrowth: () => api.get<GrowthPoint[]>('/superadmin/growth/').then((r) => r.data),
  getSignupSources: () => api.get<SignupSources>('/superadmin/signup-sources/').then((r) => r.data),
};

export const usersApi = {
  getAll: () => api.get<AdminUser[]>('/superadmin/users/').then((r) => r.data),
  update: (id: number, data: Partial<Pick<AdminUser, 'plan' | 'watermark_override'>>) =>
    api.patch<AdminUser>(`/superadmin/users/${id}/`, data).then((r) => r.data),
  delete: (id: number) => api.delete(`/superadmin/users/${id}/`),
  getEvents: (id: number) =>
    api.get<UserEvent[]>(`/superadmin/users/${id}/events/`).then((r) => r.data),
};

export const eventsApi = {
  updateFeatures: (eventId: string, features: Record<string, boolean>) =>
    api
      .patch<{ id: string; features: Record<string, boolean> }>(
        `/superadmin/events/${eventId}/`,
        { features },
      )
      .then((r) => r.data),
};

// ── Money (roadmap 2.7) ───────────────────────────────────────────────────────

export interface AdminRefund {
  id: string;
  amount_kobo: number;
  reason: string;
  status: 'pending' | 'processed' | 'failed';
  failure_reason: string;
  undid_purchase: boolean;
  requested_by: string;
  created_at: string;
  processed_at: string | null;
}

export interface AdminPayment {
  id: string;
  reference: string;
  kind: 'event_plan' | 'planner_pass' | 'guest_pack';
  label: string;
  user: { id: number; email: string };
  event: { id: string; name: string } | null;
  event_name: string;
  amount_kobo: number;
  refunded_kobo: number;
  refundable_kobo: number;
  status: 'pending' | 'success' | 'failed';
  channel: string;
  failure_reason: string;
  paid_at: string | null;
  created_at: string;
  refunds: AdminRefund[];
}

export interface AdminPaymentList {
  results: AdminPayment[];
  count: number;
  page: number;
  page_size: number;
  totals: {
    paid_count: number;
    gross_kobo: number;
    refunded_kobo: number;
    net_kobo: number;
    pending_refunds: number;
  };
  can_refund: boolean;
}

export interface PaymentFilters {
  status?: string;
  kind?: string;
  q?: string;
  page?: number;
}

export interface GuestPayment {
  type: 'asoebi' | 'gift';
  id: string;
  payer: string;
  host: string;
  for: string;
  amount_kobo: number;
  fee_kobo: number;
  status: string;
  paid: boolean;
  channel: string;
  reference: string;
  date: string;
}

export interface GuestPaymentList {
  results: GuestPayment[];
  totals: { paid_count: number; to_hosts_kobo: number; fees_kobo: number };
}

export interface PayoutRow {
  id: number;
  host: { id: number; email: string };
  bank_name: string;
  account_number: string;
  account_name: string;
  ready: boolean;
  updated_at: string;
  count: number;
  to_host_kobo: number;
  fees_kobo: number;
}

export interface PayoutList {
  results: PayoutRow[];
  online_payments_on: boolean;
  totals: { accounts: number; ready: number; to_hosts_kobo: number; fees_kobo: number };
}

const clean = (params: Record<string, string | number | undefined>) =>
  Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== ''));

export const moneyApi = {
  payments: (filters: PaymentFilters = {}) =>
    api.get<AdminPaymentList>('/superadmin/payments/', { params: clean({ ...filters }) }).then((r) => r.data),
  refund: (id: string, data: { reason: string; amount_kobo?: number }) =>
    api.post<AdminPayment>(`/superadmin/payments/${id}/refund/`, data).then((r) => r.data),
  guestPayments: (params: { type?: string; q?: string } = {}) =>
    api.get<GuestPaymentList>('/superadmin/guest-payments/', { params: clean(params) }).then((r) => r.data),
  payouts: () => api.get<PayoutList>('/superadmin/payouts/').then((r) => r.data),
};

const NAIRA = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 2 });
export const naira = (kobo: number) => NAIRA.format(kobo / 100);

export default api;
