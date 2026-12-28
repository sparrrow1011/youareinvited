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
      backdropClassName="z-50 flex items-center justify-center bg-on-lp-background/40 p-4 backdrop-blur-sm"
      panelClassName="w-full max-w-md rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-8"
    >
      <p className="text-xs font-semibold uppercase tracking-widest text-brand">Before you add guests</p>
      <h2 id="guest-consent-title" className="mt-2 font-headline text-2xl text-on-surface">
        Do you have your guests&apos; permission?
      </h2>
      <p className="mt-3 text-sm leading-6 text-on-surface-variant">
        We store your guests&apos; names and phone numbers only to send their invitations, reminders and
        gate passes for this {noun}. Guests can remove their details from their invitation page at any time.
      </p>
      <p className="mt-3 rounded-2xl bg-surface-container px-4 py-3 text-sm font-medium text-on-surface">
        I have my guests&apos; permission to share their names and phone numbers with bidden so it can send
        their invitations.
      </p>
      <p className="mt-3 text-xs text-on-surface-variant">
        Read our{' '}
        <Link href="/privacy" target="_blank" className="font-semibold text-brand hover:underline">Privacy Policy</Link>.
        We ask once for each {noun}.
      </p>
      {error && <p className="mt-3 text-xs text-tertiary">{error}</p>}
      <div className="mt-6 flex justify-end gap-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={busy}
          className="h-11 rounded-full px-5 text-sm font-semibold text-on-surface-variant hover:bg-surface-container disabled:opacity-50"
        >
          Not now
        </button>
        <button
          type="button"
          onClick={onConfirm}
          disabled={busy}
          className="h-11 rounded-full bg-brand px-5 text-sm font-semibold text-white hover:bg-brand/90 disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'I confirm'}
        </button>
      </div>
    </Dialog>
  );
}
