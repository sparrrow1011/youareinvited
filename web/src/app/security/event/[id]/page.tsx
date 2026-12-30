'use client';

import { useState, useEffect } from 'react';
import Wordmark from '@/components/bidden/Wordmark';
import { useParams, useRouter } from 'next/navigation';
import { buildApiUrl, getFreshToken, resolveMediaUrl } from '@/lib/api';
import { hasSession } from '@/lib/auth';

type PublicEventInfo = {
  name: string;
  brand_name: string;
  brand_logo_url: string | null;
  show_event_branding: boolean;
};

export default function SecurityPinPage() {
  const params = useParams();
  const router = useRouter();
  const eventId = params.id as string;

  const [eventInfo, setEventInfo] = useState<PublicEventInfo | null>(null);
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState(false);

  const [checkingAccount, setCheckingAccount] = useState(true);

  const startGateSession = async (token: string) => {
    // Store token in localStorage so the session persists across browser restarts
    localStorage.setItem(`security_token_${eventId}`, token);

    // Set httpOnly cookie via Next.js API route (for middleware gating only)
    await fetch('/api/auth/security/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId, token }),
    });

    router.push(`/security/event/${eventId}/checkin`);
  };

  // If a token is already saved, skip PIN entry and go straight to check-in.
  // Signed-in team members (ushers included) get a gate token without a PIN.
  useEffect(() => {
    const stored = localStorage.getItem(`security_token_${eventId}`);
    if (stored) {
      router.replace(`/security/event/${eventId}/checkin`);
      return;
    }
    if (!hasSession()) {
      setCheckingAccount(false);
      return;
    }
    let cancelled = false;
    // Plain fetch: a 404 here just means "not on this event's team", so show the PIN form.
    getFreshToken()
      .then((jwt) => (jwt
        ? fetch(buildApiUrl(`/events/${eventId}/gate_token/`), {
          method: 'POST',
          headers: { Authorization: `Bearer ${jwt}` },
        })
        : null))
      .then((res) => (res?.ok ? res.json() : null))
      .then(async (data) => {
        if (cancelled) return;
        if (data?.token) {
          await startGateSession(data.token);
        } else {
          setCheckingAccount(false);
        }
      })
      .catch(() => {
        if (!cancelled) setCheckingAccount(false);
      });
    return () => {
      cancelled = true;
    };
    // startGateSession only depends on eventId and router.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [eventId, router]);

  useEffect(() => {
    fetch(buildApiUrl(`/events/${eventId}/public_info/`))
      .then(r => r.ok ? r.json() : Promise.reject(r.status))
      .then(data => setEventInfo(data))
      .catch(() => setFetchError(true));
  }, [eventId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(null);

    try {
      const res = await fetch(buildApiUrl(`/events/${eventId}/verify_security_pin/`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin }),
      });

      if (res.status === 401) {
        setError('Invalid PIN. Please try again.');
        return;
      }
      if (res.status === 429) {
        setError('Too many wrong tries. Please wait 10 minutes, then try again.');
        return;
      }
      if (res.status === 403) {
        setError('No security PIN is configured for this event.');
        return;
      }
      if (!res.ok) {
        setError('Something went wrong. Please try again.');
        return;
      }

      const { token } = await res.json();
      await startGateSession(token);
    } catch {
      setError('Network error. Please check your connection.');
    } finally {
      setLoading(false);
    }
  };

  if (fetchError) {
    return (
      <div className="min-h-screen bg-lp-background flex items-center justify-center px-4 sm:px-6">
        <div className="ba-card p-6 sm:p-10 max-w-sm w-full text-center">
          <span className="material-symbols-outlined text-[#a8432b] text-4xl mb-4 block" aria-hidden="true">error</span>
          <h1 className="ba-card-title mb-2">Event not found</h1>
          <p className="text-on-surface-variant text-sm">This event doesn&apos;t exist or the link is invalid.</p>
        </div>
      </div>
    );
  }

  if (checkingAccount) {
    return (
      <div className="min-h-screen bg-lp-background flex items-center justify-center px-4 sm:px-6">
        <p className="text-on-surface-variant text-sm" role="status">Opening the gate…</p>
      </div>
    );
  }

  const showEventBranding = eventInfo?.show_event_branding;
  const publicBrandName = eventInfo?.brand_name?.trim() || '';
  const publicBrandLogoUrl = resolveMediaUrl(eventInfo?.brand_logo_url);
  const publicBrandLabel = publicBrandName || eventInfo?.name || 'Event Host';

  return (
    <div className="min-h-screen bg-lp-background flex items-center justify-center px-4 sm:px-6 py-8 sm:py-10">
      <div className="w-full max-w-sm">
        {/* Wordmark */}
        <div className="text-center mb-6 sm:mb-8">
          {showEventBranding ? (
            <div className="ba-card inline-flex items-center gap-3 !rounded-full px-4 py-2">
              {publicBrandLogoUrl && (
                <img
                  src={publicBrandLogoUrl}
                  alt={`${publicBrandLabel} logo`}
                  className="h-9 w-9 rounded-2xl object-cover border border-white/60 bg-white"
                />
              )}
              <div className="text-left">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-on-surface-variant">Event Access</p>
                <p className="text-sm font-semibold text-on-lp-background">{publicBrandLabel}</p>
              </div>
            </div>
          ) : (
            <span role="img" aria-label="bidden" className="inline-flex">
              <Wordmark clipId="wm-gate" className="h-7 w-auto text-[#2b1c24]" />
            </span>
          )}
        </div>

        {/* Card */}
        <div className="ba-card p-6 sm:p-8">
          {/* Lock icon */}
          <div className="ba-gate-ico mx-auto mb-6" aria-hidden="true">
            <span className="material-symbols-outlined">lock</span>
          </div>

          {/* Event name */}
          {eventInfo?.name ? (
            <div className="text-center mb-6">
              <p className="ba-kicker">Security access</p>
              <h1 className="ba-card-title">{eventInfo.name}</h1>
              {showEventBranding && (
                <p className="text-xs text-on-surface-variant mt-2">
                  Check-in flow powered by <span className="font-semibold text-on-lp-background">{publicBrandLabel}</span>
                </p>
              )}
            </div>
          ) : (
            <div className="text-center mb-6">
              <div className="h-4 bg-surface-container rounded animate-pulse w-32 mx-auto mb-2" />
              <div className="h-7 bg-surface-container rounded animate-pulse w-48 mx-auto" />
            </div>
          )}

          {/* PIN form */}
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="security-pin" className="ba-field-lbl">
                Security PIN
              </label>
              <input
                id="security-pin"
                name="security-pin"
                type="password"
                inputMode="numeric"
                autoComplete="one-time-code"
                spellCheck={false}
                pattern="\d{4,6}"
                minLength={4}
                maxLength={6}
                value={pin}
                onChange={e => setPin(e.target.value.replace(/\D/g, ''))}
                required
                aria-invalid={error ? true : undefined}
                aria-describedby={error ? 'security-pin-hint security-pin-error' : 'security-pin-hint'}
                placeholder="••••"
                className="fx-input w-full h-14 text-center text-xl font-normal tracking-[0.5em]"
                disabled={loading}
              />
              <p id="security-pin-hint" className="sr-only">Enter the 4 to 6 digit PIN provided by the event organizer.</p>
            </div>

            {/* Error */}
            {error && (
              <div id="security-pin-error" role="alert" className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
                <span className="material-symbols-outlined text-red-400 text-base mt-0.5 shrink-0" aria-hidden="true">warning</span>
                <p className="text-sm text-red-700">{error}</p>
              </div>
            )}

            {/* Submit button */}
            <button
              type="submit"
              disabled={loading || pin.length < 4}
              className="fx-pill ba-pill-full"
            >
              {loading ? (
                <>
                  <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                  Unlocking check-in…
                </>
              ) : (
                <>
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">lock_open</span>
                  Unlock check-in
                </>
              )}
            </button>
          </form>

          {/* Helper */}
          <p className="text-center text-sm text-on-surface-variant mt-5">
            Enter the PIN provided by the event organizer
          </p>
        </div>
      </div>
    </div>
  );
}
