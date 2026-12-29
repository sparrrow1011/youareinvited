'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { teamService, ROLE_DESCRIPTIONS, ROLE_LABELS, type InvitePreview } from '@/lib/api';
import { getToken } from '@/lib/auth';
import { isExpiredJwt } from '@/lib/jwt';
import Wordmark from '@/components/bidden/Wordmark';
import '@/components/bidden/solo.css';

const DEAD_LINK_TEXT: Record<string, string> = {
  accepted: 'This invite link has already been used.',
  revoked: 'The host cancelled this invite link.',
  expired: 'This invite link has expired.',
};

const ROLE_ICONS: Record<string, string> = { co_host: 'diversity_3', planner: 'edit_calendar', usher: 'qr_code_scanner' };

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
    <div className="ba-solo">
      <header className="ba-solo-top">
        <Link href="/" aria-label="bidden home">
          <Wordmark clipId="wm-join" className="h-7 w-[100px]" />
        </Link>
      </header>

      <main className="ba-solo-main">
        <div className="ba-card ba-solo-card">
          {notFound && (
            <>
              <span className="ba-solo-icon is-bad" aria-hidden="true"><span className="material-symbols-outlined">link_off</span></span>
              <h1 className="ba-solo-h">Invite <em>not found</em></h1>
              <p className="ba-solo-sub">Check the link, or ask the host to send a new one.</p>
            </>
          )}

          {!notFound && !preview && (
            <div role="status">
              <span className="ba-solo-spin" aria-hidden="true" />
              <p className="ba-solo-sub">Loading invite…</p>
            </div>
          )}

          {preview && (
            <>
              <p className="ba-join-k">Team invite</p>
              <h1 className="ba-solo-h">{preview.celebration?.name ?? preview.event?.name}</h1>
              {preview.event && <p className="ba-solo-sub">{formatDate(preview.event.date)}</p>}
              {preview.celebration && (
                <ul className="ba-join-events">
                  {preview.celebration.events.map((event) => (
                    <li key={event.id}>
                      <b>{event.name}</b> · {formatDate(event.date)}
                    </li>
                  ))}
                </ul>
              )}

              <div className="ba-join-role">
                <span className="ba-join-role-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">{ROLE_ICONS[preview.role] ?? 'group'}</span>
                </span>
                <div>
                  <p className="ba-join-role-text">
                    <b>{preview.invited_by || 'The host'}</b> invited you to join as{' '}
                    <b>{ROLE_LABELS[preview.role].toLowerCase()}</b>
                    {isCelebration ? ' for every event in this celebration.' : '.'}
                  </p>
                  <p className="ba-join-role-desc">{ROLE_DESCRIPTIONS[preview.role]}</p>
                </div>
              </div>

              {preview.your_role ? (
                <>
                  <p className="ba-solo-note">
                    You&apos;re already on this {noun} as {ROLE_LABELS[preview.your_role].toLowerCase()}.
                  </p>
                  <div className="ba-solo-acts">
                    <Link href={destinationFor(target, preview.your_role)} className="fx-pill">
                      Open the {noun}
                    </Link>
                  </div>
                </>
              ) : preview.status !== 'pending' ? (
                <p className="ba-solo-err" role="alert">
                  {DEAD_LINK_TEXT[preview.status]} Ask the host for a new one.
                </p>
              ) : signedIn ? (
                <div className="ba-solo-acts">
                  <button type="button" onClick={handleJoin} disabled={joining} className="fx-pill">
                    {joining ? 'Joining…' : `Join ${noun}`}
                  </button>
                  {error && <p className="ba-solo-err" role="alert">{error}</p>}
                </div>
              ) : (
                <>
                  <p className="ba-solo-note">Sign in or create a free account to join.</p>
                  <div className="ba-solo-acts">
                    <Link href={`/signup?next=${nextParam}`} className="fx-pill">Create an account</Link>
                    <Link href={`/login?next=${nextParam}`} className="ba-ghost">I already have an account</Link>
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
