'use client';

import Link from 'next/link';
import Dialog from '@/components/Dialog';

interface GuestConsentDialogProps {
  open: boolean;
  busy: boolean;
  error: string;
  onCancel: () => void;
  onConfirm: () => void;
  /** What the guests are being added to: "event" (default) or "celebration". */
  noun?: 'event' | 'celebration';
}

/** Asked once per event before the first guest is added (Nigeria Data Protection Act). */
export default function GuestConsentDialog({ open, busy, error, onCancel, onConfirm, noun = 'event' }: GuestConsentDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      labelledBy="guest-consent-title"
      busy={busy}
      backdropClassName="ba-dlg-back"
      panelClassName="bidden fx ba-app ba-dlg"
    >
      <div className="ba-dlg-hd">
        <div>
          <p className="ba-kicker">Before you add guests</p>
          <h2 id="guest-consent-title" className="ba-dlg-h">
            Do you have your guests&apos; <em>permission?</em>
          </h2>
        </div>
      </div>
      <p className="ba-dlg-sub">
        We store your guests&apos; names and phone numbers only to send their invitations, reminders and
        gate passes for this {noun}. Guests can remove their details from their invitation page at any time.
      </p>
      <p className="ba-dlg-quote">
        I have my guests&apos; permission to share their names and phone numbers with bidden so it can send
        their invitations.
      </p>
      <p className="ba-dlg-fine">
        Read our{' '}
        <Link href="/privacy" target="_blank">Privacy Policy</Link>.
        We ask once for each {noun}.
      </p>
      {error && <p className="ba-dlg-err" role="alert">{error}</p>}
      <div className="ba-dlg-acts is-apart">
        <button type="button" onClick={onConfirm} disabled={busy} className="fx-pill">
          {busy ? 'Saving…' : 'I confirm'}
        </button>
        <button type="button" onClick={onCancel} disabled={busy} className="ba-ghost">
          Not now
        </button>
      </div>
    </Dialog>
  );
}
