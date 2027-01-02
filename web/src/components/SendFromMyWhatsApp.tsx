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
      <p className="ba-dlg-p">
        Tap a guest and WhatsApp opens with their message and link ready. Press send there, then come back for the
        next one.
      </p>

      <p className="ba-dlg-row" role="status">
        <b>{sentCount.toLocaleString()} of {guests.length.toLocaleString()}</b>
        <span>opened in WhatsApp</span>
      </p>
      <div className="ba-bar" aria-hidden="true">
        <i style={{ width: `${(sentCount / Math.max(guests.length, 1)) * 100}%` }} />
      </div>

      {next ? (
        <button
          type="button"
          onClick={() => open(next)}
          className="fx-pill ba-dlg-full"
        >
          <span className="material-symbols-outlined" aria-hidden="true">send</span>
          <span>Next: {next.name}</span>
        </button>
      ) : (
        <p className="ba-dlg-note">
          That&apos;s everyone you chose. You can send to any guest again below.
        </p>
      )}

      {error && <p className="ba-dlg-err" role="alert">{error}</p>}

      <ul className="ba-dlg-list">
        {guests.map((guest) => (
          <li key={guest.id}>
            <div>
              <p>{guest.name}</p>
              <p>
                {guest.phone_number || 'No number: pick the chat in WhatsApp'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => open(guest)}
              aria-label={isSent(guest) ? `Send to ${guest.name} again` : `Send to ${guest.name}`}
              className="ba-dlg-link"
            >
              {isSent(guest) ? 'Send again' : 'Send'}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
