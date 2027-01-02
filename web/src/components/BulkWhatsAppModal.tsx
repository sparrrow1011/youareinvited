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
    ? <>Your invitations are <em>going out</em></>
    : fromMyWhatsApp ? <>Send from your <em>WhatsApp</em></> : <>Send to <em>{guestsText(selectedInvitations.length)}</em></>;

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      labelledBy={titleId}
      initialFocusRef={closeButtonRef}
      busy={loading}
      backdropClassName="ba-dlg-back"
      panelClassName="bidden fx ba-app ba-dlg"
    >
      <div className="ba-dlg-hd">
        <div>
          <p className="ba-kicker">Invitations</p>
          <h2 id={titleId} className="ba-dlg-h">{title}</h2>
        </div>
        <button
          ref={closeButtonRef}
          type="button"
          onClick={handleClose}
          disabled={loading}
          aria-label="Close"
          className="ba-icon-btn"
        >
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>

      {result ? (
        <div role="status">
          <p className="ba-dlg-p">
            bidden is messaging <strong>{guestsText(result.invitation_count)}</strong>{' '}
            {CHANNEL_DONE_TEXT[result.channel ?? 'whatsapp']}. Large guest lists can take a few minutes. You can close
            this window.
          </p>
          {Boolean(result.already_sent_count) && (
            <p className="ba-dlg-p">
              Left out {guestsText(result.already_sent_count ?? 0)} who already got their invitation.
            </p>
          )}
          {Boolean(result.failed_count) && (
            <p className="ba-dlg-p">
              Left out {guestsText(result.failed_count ?? 0)} without a valid phone number.
            </p>
          )}
          <button
            ref={doneButtonRef}
            type="button"
            onClick={handleClose}
            className="fx-pill ba-dlg-full"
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
          <div>
            {automatic ? (
              <button type="button" onClick={() => setByHand(false)} className="ba-dlg-link is-mid">
                Let bidden send them instead
              </button>
            ) : (
              <button type="button" onClick={upgrade} className="ba-dlg-link is-mid">
                Have bidden send them all for you
              </button>
            )}
          </div>
        </>
      ) : (
        <>
          <p className="ba-dlg-p">
            bidden messages each guest once, from its own WhatsApp number.
            {invitesLeft !== null && ` Your plan has ${invitesLeft.toLocaleString()} invitation${invitesLeft === 1 ? '' : 's'} left.`}
          </p>

          <fieldset>
            <legend className="ba-dlg-lbl">Send by</legend>
            <div className="ba-up-kinds is-one">
              {CHANNEL_OPTIONS.map((option) => {
                const available = channels ? channels[option.value] : true;
                return (
                  <label
                    key={option.value}
                    className={`ba-up-kind ${!available ? 'is-off' : channel === option.value ? 'is-on' : ''}`}
                  >
                    <input
                      type="radio"
                      name="send-channel"
                      value={option.value}
                      checked={channel === option.value}
                      disabled={!available || loading}
                      onChange={() => setChannel(option.value)}
                    />
                    <span>
                      <b>
                        {option.label}
                        {!available && ' · not set up yet'}
                      </b>
                      <small>{option.description}</small>
                    </span>
                  </label>
                );
              })}
            </div>
          </fieldset>

          {withoutPhone > 0 && (
            <p className="ba-dlg-p">
              {guestsText(withoutPhone)} without a phone number will be left out.
            </p>
          )}
          {noChannelReady && (
            <p className="ba-dlg-err" role="alert">
              Sending for you isn&apos;t set up yet. Send from your own WhatsApp, or contact support.
            </p>
          )}
          {error && (
            <p className="ba-dlg-err" role="alert">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={handleConfirm}
            disabled={loading || noChannelReady || sendable === 0}
            className="fx-pill ba-dlg-full"
          >
            {loading ? 'Sending…' : 'Send invitations'}
          </button>
          <button type="button" onClick={() => setByHand(true)} disabled={loading} className="ba-dlg-link is-mid">
            Send from my own WhatsApp
          </button>
        </>
      )}
    </Dialog>
  );
}
