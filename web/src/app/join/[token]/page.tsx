'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { teamService, ROLE_DESCRIPTIONS, ROLE_LABELS, type InvitePreview } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { isExpiredJwt } from '@/lib/jwt';

const DEAD_LINK_TEXT: Record<string, string> = {
  accepted: 'This invite link has already been used.',
  revoked: 'The host cancelled this invite link.',
  expired: 'This invite link has expired.',
};

const formatDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });

/** Where each role lands after joining: ushers go to the gate, everyone else to the event.
 *  A celebration invite lands on the celebration page (ushers on the dashboard, which lists its events). */
const destinationFor = (
  target: { eventId?: string; celebrationId?: string },
  role?: string | null,
): string => {
  if (target.celebrationId) return role === 'usher' ? '/dashboard' : `/celebrations/${target.celebrationId}`;
  return role === 'usher' ? `/security/event/${target.eventId}` : `/events/${target.eventId}`;
};

export default function JoinEventPage() {
  const params = useParams();
  const router = useRouter();
  const token = params.token as string;

  const [preview, setPreview] = useState<InvitePreview | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const jwt = getToken();
    setSignedIn(Boolean(jwt && !isExpiredJwt(jwt)));
    teamService
      .previewInvite(token)
      .then(setPreview)
      .catch(() => setNotFound(true));
  }, [token]);

  const handleJoin = async () => {
    setJoining(true);
    setError(null);
    try {
      const result = await teamService.acceptInvite(token);
      router.push(destinationFor(
        { eventId: result.event_id, celebrationId: result.celebration_id },
        result.role ?? preview?.role,
      ));
    } catch (err) {
      const detail = isAxiosError(err) ? (err.response?.data as { detail?: string } | undefined)?.detail : undefined;
      setError(detail ?? 'Could not join. Try again.');
      setJoining(false);
    }
  };

  const nextParam = encodeURIComponent(`/join/${token}`);
  const isCelebration = Boolean(preview?.celebration);
  const noun = isCelebration ? 'celebration' : 'event';
  const target = { eventId: preview?.event?.id, celebrationId: preview?.celebration?.id };

  return (
    <main className="min-h-screen bg-lp-background flex items-center justify-center px-4 sm:px-6 py-10">
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full bg-brand-container/40 blur-[120px]" />
        <div className="absolute -bottom-32 left-1/3 w-[480px] h-[480px] rounded-full bg-secondary-container/35 blur-[110px]" />
      </div>

      <div className="w-full max-w-md bg-white/75 backdrop-blur-xl rounded-3xl border border-white/40 shadow-2xl p-6 sm:p-8">
        {notFound && (
          <>
            <h1 className="font-headline text-2xl text-on-surface mb-2">Invite not found</h1>
            <p className="text-sm text-on-surface-variant">Check the link, or ask the host to send a new one.</p>
          </>
        )}

        {!notFound && !preview && <p className="text-sm text-on-surface-variant" role="status">Loading invite…</p>}

        {preview && (
          <>
            <p className="text-xs font-semibold uppercase tracking-widest text-brand mb-3">Team invite</p>
            <h1 className="font-headline text-3xl text-on-surface leading-tight">
              {preview.celebration?.name ?? preview.event?.name}
            </h1>
            {preview.event && <p className="mt-1 text-sm text-on-surface-variant">{formatDate(preview.event.date)}</p>}
            {preview.celebration && (
              <ul className="mt-3 space-y-1 text-sm text-on-surface-variant">
                {preview.celebration.events.map((event) => (
                  <li key={event.id}>
                    <span className="font-semibold text-on-surface">{event.name}</span> · {formatDate(event.date)}
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-6 rounded-2xl bg-surface-container/60 px-4 py-3">
              <p className="text-sm text-on-surface">
                <span className="font-semibold">{preview.invited_by || 'The host'}</span> invited you to join as{' '}
                <span className="font-semibold">{ROLE_LABELS[preview.role].toLowerCase()}</span>
                {isCelebration ? ' for every event in this celebration.' : '.'}
              </p>
              <p className="mt-1 text-xs text-on-surface-variant">{ROLE_DESCRIPTIONS[preview.role]}</p>
            </div>

            {preview.your_role ? (
              <div className="mt-6">
                <p className="text-sm text-on-surface-variant mb-4">
                  You&apos;re already on this {noun} as {ROLE_LABELS[preview.your_role].toLowerCase()}.
                </p>
                <Link
                  href={destinationFor(target, preview.your_role)}
                  className="flex h-12 w-full items-center justify-center rounded-full bg-brand text-white text-sm font-semibold hover:bg-brand-dim transition-colors"
                >
                  Open the {noun}
                </Link>
              </div>
            ) : preview.status !== 'pending' ? (
              <p className="mt-6 text-sm text-red-600" role="alert">
                {DEAD_LINK_TEXT[preview.status]} Ask the host for a new one.
              </p>
            ) : signedIn ? (
              <div className="mt-6">
                <button
                  type="button"
                  onClick={handleJoin}
                  disabled={joining}
                  className="h-12 w-full rounded-full bg-brand text-white text-sm font-semibold hover:bg-brand-dim transition-colors disabled:opacity-60"
                >
                  {joining ? 'Joining…' : `Join ${noun}`}
                </button>
                {error && <p className="mt-3 text-sm text-red-600" role="alert">{error}</p>}
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                <p className="text-sm text-on-surface-variant">Sign in or create a free account to join.</p>
                <Link
                  href={`/signup?next=${nextParam}`}
                  className="flex h-12 w-full items-center justify-center rounded-full bg-brand text-white text-sm font-semibold hover:bg-brand-dim transition-colors"
                >
                  Create an account
                </Link>
                <Link
                  href={`/login?next=${nextParam}`}
                  className="flex h-12 w-full items-center justify-center rounded-full border border-outline-variant/40 text-sm font-semibold text-on-surface hover:border-brand/40 transition-colors"
                >
                  I already have an account
                </Link>
              </div>
            )}
          </>
        )}
      </div>
    </main>
  );
}
