'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Invitation, messagingService, type MessagingChannels, type SendChannel } from '@/lib/api';
import Dialog from '@/components/Dialog';
import SendFromMyWhatsApp from '@/components/SendFromMyWhatsApp';

type SendResult = { invitation_count: number; failed_count?: number; already_sent_count?: number; channel?: SendChannel };

export interface BulkWhatsAppModalProps {
  isOpen: boolean;
  eventId: string;
  selectedInvitations: Invitation[];
  /** The plan includes invitations sent by bidden. Otherwise the host sends from their own WhatsApp. */
  automatic?: boolean;
  /** Invitations bidden can still send for this event; null = no limit. */
  invitesLeft?: number | null;
  onConfirm: (channel: SendChannel) => Promise<SendResult>;
  /** `sent` is true when at least one invitation went out. */
  onClose: (sent: boolean) => void;
  onUpgrade: () => void;
}

const CHANNEL_OPTIONS: { value: SendChannel; label: string; description: string }[] = [
  {
    value: 'whatsapp_sms',
    label: 'WhatsApp, then SMS',
    description: 'Sends on WhatsApp. Guests the message can\'t reach get an SMS instead.',
  },
  { value: 'whatsapp', label: 'WhatsApp only', description: 'Uses the approved bidden invitation message.' },
  { value: 'sms', label: 'SMS only', description: 'Sends your own message as an SMS. Messages over 459 characters use our short one.' },
];

const CHANNEL_DONE_TEXT: Record<SendChannel, string> = {
  whatsapp_sms: 'on WhatsApp, with SMS for anyone WhatsApp can\'t reach',
  whatsapp: 'on WhatsApp',
  sms: 'by SMS',
};

const guestsText = (count: number) => `${count.toLocaleString()} guest${count === 1 ? '' : 's'}`;

const errorText = (err: unknown): string => {
  if (isAxiosError(err)) {
    const detail = (err.response?.data as { detail?: string } | undefined)?.detail;
    if (detail) return detail;
  }
  return 'Could not send the invitations. Please try again.';
};

export default function BulkWhatsAppModal({
  isOpen,
  eventId,
  selectedInvitations,
  automatic = false,
  invitesLeft = null,
  onConfirm,
  onClose,
  onUpgrade,
}: BulkWhatsAppModalProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [error, setError] = useState('');
  const [channels, setChannels] = useState<MessagingChannels | null>(null);
  const [channel, setChannel] = useState<SendChannel>('whatsapp_sms');
  const [byHand, setByHand] = useState(false);
  const sentRef = useRef(false);
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) return;
    setLoading(false);
    setResult(null);
    setError('');
    setByHand(false);
    sentRef.current = false;
  }, [isOpen]);

  useEffect(() => {
    if (result) doneButtonRef.current?.focus();
  }, [result]);

  // Which channels are set up decides what the host can pick.
  useEffect(() => {
    if (!isOpen || !automatic) return;
    let cancelled = false;
    messagingService
      .getChannels()
      .then((available) => {
        if (cancelled) return;
        setChannels(available);
        setChannel((current) =>
          available[current] ? current : CHANNEL_OPTIONS.find((option) => available[option.value])?.value ?? current,
        );
      })
      .catch(() => {
        if (!cancelled) setChannels(null);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, automatic]);

  if (!isOpen) return null;

  const fromMyWhatsApp = !automatic || byHand;
  const noChannelReady = automatic && channels !== null && !CHANNEL_OPTIONS.some((option) => channels[option.value]);
  const withoutPhone = selectedInvitations.filter((inv) => !inv.phone_number).length;
  const sendable = selectedInvitations.length - withoutPhone;

  const handleConfirm = async () => {
    setLoading(true);
    setError('');
    try {
      setResult(await onConfirm(channel));
      sentRef.current = true;
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (!loading) onClose(sentRef.current);
  };

  const upgrade = () => {
    onClose(sentRef.current);
    onUpgrade();
  };

  const title = result
    ? 'Your invitations are going out'
    : fromMyWhatsApp ? 'Send from your WhatsApp' : `Send to ${guestsText(selectedInvitations.length)}`;

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      labelledBy={titleId}
      initialFocusRef={closeButtonRef}
      busy={loading}
      backdropClassName="z-50 flex items-center justify-center bg-on-lp-background/40 p-4 backdrop-blur-sm"
      panelClassName="max-h-[90vh] w-full max-w-md overflow-y-auto overscroll-contain rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-7"
    >
      <div className="mb-3 flex items-start justify-between gap-4">
        <h2 id={titleId} className="font-headline text-2xl font-light">{title}</h2>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={handleClose}
          disabled={loading}
          aria-label="Close"
          className="flex h-11 w-11 shrink-0 items-center justify-center text-on-surface-variant transition-colors hover:text-on-surface disabled:opacity-50"
        >
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>

      {result ? (
        <div role="status">
          <p className="text-sm text-on-surface">
            bidden is messaging <strong>{guestsText(result.invitation_count)}</strong>{' '}
            {CHANNEL_DONE_TEXT[result.channel ?? 'whatsapp']}. Large guest lists can take a few minutes. You can close
            this window.
          </p>
          {Boolean(result.already_sent_count) && (
            <p className="mt-2 text-sm text-on-surface-variant">
              Left out {guestsText(result.already_sent_count ?? 0)} who already got their invitation.
            </p>
          )}
          {Boolean(result.failed_count) && (
            <p className="mt-2 text-sm text-on-surface-variant">
              Left out {guestsText(result.failed_count ?? 0)} without a valid phone number.
            </p>
          )}
          <button
            ref={doneButtonRef}
            type="button"
            onClick={handleClose}
            className="mt-6 min-h-12 w-full rounded-full bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-dim"
          >
            Done
          </button>
        </div>
      ) : fromMyWhatsApp ? (
        <>
          <SendFromMyWhatsApp
            eventId={eventId}
            guests={selectedInvitations}
            onSent={() => { sentRef.current = true; }}
          />
          <div className="mt-5 text-center">
            {automatic ? (
              <button type="button" onClick={() => setByHand(false)} className="min-h-11 px-2 text-sm font-semibold text-brand">
                Let bidden send them instead
              </button>
            ) : (
              <button type="button" onClick={upgrade} className="min-h-11 px-2 text-sm font-semibold text-brand">
                Have bidden send them all for you
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="text-sm text-on-surface-variant">
            bidden messages each guest once, from its own WhatsApp number.
            {invitesLeft !== null && ` Your plan has ${invitesLeft.toLocaleString()} invitation${invitesLeft === 1 ? '' : 's'} left.`}
          </p>

          <fieldset className="mt-4">
            <legend className="mb-2 text-sm font-semibold text-on-surface">Send by</legend>
            <div className="space-y-2">
              {CHANNEL_OPTIONS.map((option) => {
                const available = channels ? channels[option.value] : true;
                return (
                  <label
                    key={option.value}
                    className={`flex gap-3 rounded-2xl border p-3 ${
                      !available ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                    } ${channel === option.value && available ? 'border-brand bg-brand-container/10' : 'border-outline-variant/30'}`}
                  >
                    <input
                      type="radio"
                      name="send-channel"
                      value={option.value}
                      checked={channel === option.value}
                      disabled={!available || loading}
                      onChange={() => setChannel(option.value)}
                      className="mt-1 accent-brand"
                    />
                    <span>
                      <span className="block text-sm font-medium text-on-surface">
                        {option.label}
                        {!available && <span className="font-normal text-on-surface-variant"> · not set up yet</span>}
                      </span>
                      <span className="block text-xs text-on-surface-variant">{option.description}</span>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {withoutPhone > 0 && (
            <p className="mt-3 text-sm text-on-surface-variant">
              {guestsText(withoutPhone)} without a phone number will be left out.
            </p>
          )}
          {noChannelReady && (
            <p className="mt-3 text-sm text-tertiary" role="alert">
              Sending for you isn&apos;t set up yet. Send from your own WhatsApp, or contact support.
            </p>
          )}
          {error && (
            <p className="mt-3 rounded-2xl bg-secondary-container/30 p-4 text-sm text-on-secondary-container" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading || noChannelReady || sendable === 0}
            className="mt-5 min-h-12 w-full rounded-full bg-brand px-5 text-sm font-semibold text-white transition-colors hover:bg-brand-dim disabled:cursor-not-allowed disabled:opacity-50"
          >
            {loading ? 'Sending…' : 'Send invitations'}
          </button>
          <div className="mt-2 text-center">
            <button
              type="button"
              onClick={() => setByHand(true)}
              disabled={loading}
              className="min-h-11 px-2 text-sm font-semibold text-brand disabled:opacity-50"
            >
              Send from my own WhatsApp
            </button>
          </div>
        </>
      )}
    </Dialog>
  );
}
