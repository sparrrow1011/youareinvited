'use client';

import { useState } from 'react';
import Link from 'next/link';
import { invitationService, type Invitation } from '@/lib/api';

interface GuestPrivacyNoticeProps {
  invitation: Invitation;
  onRemoved: (updated: Invitation) => void;
}

/** What the host sees about a guest, and a way for the guest to erase it (NDPA). */
export default function GuestPrivacyNotice({ invitation, onRemoved }: GuestPrivacyNoticeProps) {
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState('');
  const removed = Boolean(invitation.details_removed_at);

  const removeDetails = async () => {
    const ok = window.confirm(
      'Remove your phone number, meal choice and notes? The host keeps your name so you can still get in at the gate, '
      + 'but you will not get messages about this event.',
    );
    if (!ok) return;
    setRemoving(true);
    setError('');
    try {
      onRemoved(await invitationService.removeMyDetails(invitation.id));
    } catch {
      setError('Could not remove your details. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="w-full rounded-3xl border border-white/40 bg-white/70 p-5 text-sm shadow-xl sm:p-6">
      <p className="text-xs font-label font-semibold uppercase tracking-widest text-brand">Your details</p>
      {removed ? (
        <p className="mt-2 text-on-surface-variant">
          You removed your details. The host only has your name for the gate.
        </p>
      ) : (
        <>
          <p className="mt-2 leading-6 text-on-surface-variant">
            The host added your name and phone number to send you this invitation. Your RSVP, meal choice and
            notes are shared only with the host and their team for this event.
          </p>
          <button
            type="button"
            onClick={removeDetails}
            disabled={removing}
            className="mt-3 inline-flex h-10 items-center gap-2 rounded-full bg-surface-container px-4 text-sm font-semibold text-on-surface transition hover:bg-surface-container-high disabled:opacity-50"
          >
            <span className="material-symbols-outlined text-[18px]" aria-hidden="true">person_remove</span>
            {removing ? 'Removing…' : 'Remove my details'}
          </button>
        </>
      )}
      <p className="mt-3 text-xs text-on-surface-variant">
        See our <Link href="/privacy" className="font-semibold text-brand hover:underline">Privacy Policy</Link>.
      </p>
      {error && <p className="mt-2 text-xs text-tertiary">{error}</p>}
    </div>
  );
}
