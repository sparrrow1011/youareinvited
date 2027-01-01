'use client';

import { useMemo, useState } from 'react';
import { invitationService, type Invitation } from '@/lib/api';

interface SendFromMyWhatsAppProps {
  eventId: string;
  guests: Invitation[];
  /** Called each time the host opens a guest's message. */
  onSent: () => void;
}

/**
 * Sends invitations from the host's own WhatsApp, one guest at a time. Each tap
 * opens WhatsApp on that guest's chat with the message written; the host presses
 * send there and comes back for the next guest.
 */
export default function SendFromMyWhatsApp({ eventId, guests, onSent }: SendFromMyWhatsAppProps) {
  // The invitation list can reload behind this screen; keep what was sent here.
  const [sentHere, setSentHere] = useState<Set<string>>(new Set());
  const [error, setError] = useState('');

  const isSent = (guest: Invitation) => sentHere.has(guest.id) || Boolean(guest.whatsapp_sent_at);
  const sentCount = guests.filter(isSent).length;
  const next = useMemo(
    () => guests.find((guest) => !sentHere.has(guest.id) && !guest.whatsapp_sent_at),
    [guests, sentHere],
  );

  const open = (guest: Invitation) => {
    window.open(guest.whatsapp_share_url, '_blank', 'noopener');
    setError('');
    setSentHere((prev) => new Set(prev).add(guest.id));
    onSent();
    invitationService.trackShare(guest.id, 'whatsapp').catch(() => undefined);
    invitationService.markSent(eventId, [guest.id]).catch(() => {
      setError(`We couldn't save that ${guest.name} was sent. They may show as not sent later.`);
    });
  };

  return (
    <div>
      <p className="text-sm text-on-surface-variant">
        Tap a guest and WhatsApp opens with their message and link ready. Press send there, then come back for the
        next one.
      </p>

      <div className="mt-4">
        <p className="text-sm font-semibold text-on-surface" role="status">
          {sentCount.toLocaleString()} of {guests.length.toLocaleString()} opened in WhatsApp
        </p>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-surface-container" aria-hidden="true">
          <div className="h-full rounded-full bg-brand" style={{ width: `${(sentCount / Math.max(guests.length, 1)) * 100}%` }} />
        </div>
      </div>

      {next ? (
        <button
          type="button"
          onClick={() => open(next)}
          className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-brand px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-dim"
        >
          <span className="material-symbols-outlined text-base" aria-hidden="true">send</span>
          <span className="min-w-0 truncate">Next: {next.name}</span>
        </button>
      ) : (
        <p className="mt-4 rounded-2xl bg-brand-container/10 p-4 text-sm text-on-surface">
          That&apos;s everyone you chose. You can send to any guest again below.
        </p>
      )}

      {error && <p className="mt-3 text-sm text-tertiary" role="alert">{error}</p>}

      <ul className="mt-4 max-h-60 divide-y divide-outline-variant/20 overflow-y-auto overscroll-contain rounded-2xl border border-outline-variant/30">
        {guests.map((guest) => (
          <li key={guest.id} className="flex items-center gap-3 px-4 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-on-surface">{guest.name}</p>
              <p className="text-xs text-on-surface-variant">
                {guest.phone_number || 'No number: pick the chat in WhatsApp'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => open(guest)}
              aria-label={isSent(guest) ? `Send to ${guest.name} again` : `Send to ${guest.name}`}
              className="min-h-11 shrink-0 px-2 text-sm font-semibold text-brand"
            >
              {isSent(guest) ? 'Send again' : 'Send'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
