'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { Invitation, messagingService, type MessagingChannels, type SendChannel } from '@/lib/api';
import Dialog from '@/components/Dialog';

type SendResult = { invitation_count: number; failed_count?: number; link_preview: string; queued?: boolean; channel?: SendChannel };

export interface BulkWhatsAppModalProps {
  isOpen: boolean;
  selectedInvitations: Invitation[];
  /** Paid events send automatically and can pick WhatsApp, SMS or both. */
  automatic?: boolean;
  onConfirm: (channel?: SendChannel) => Promise<SendResult>;
  onCancel: () => void;
}

const CHANNEL_OPTIONS: { value: SendChannel; label: string; description: string }[] = [
  {
    value: 'whatsapp_sms',
    label: 'WhatsApp, then SMS',
    description: 'Sends on WhatsApp. Guests the message can\'t reach get an SMS instead.',
  },
  { value: 'whatsapp', label: 'WhatsApp only', description: 'Uses the approved bidden invitation message.' },
  { value: 'sms', label: 'SMS only', description: 'Sends your own message text as an SMS.' },
];

const CHANNEL_DONE_TEXT: Record<SendChannel, string> = {
  whatsapp_sms: 'on WhatsApp, with SMS for anyone WhatsApp can\'t reach',
  whatsapp: 'on WhatsApp',
  sms: 'by SMS',
};

const errorText = (err: unknown): string => {
  if (isAxiosError(err)) {
    const detail = (err.response?.data as { detail?: string } | undefined)?.detail;
    if (detail) return detail;
  }
  return err instanceof Error ? err.message : 'Failed to send invitations';
};

export default function BulkWhatsAppModal({
  isOpen,
  selectedInvitations,
  automatic = false,
  onConfirm,
  onCancel,
}: BulkWhatsAppModalProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SendResult | null>(null);
  const [error, setError] = useState('');
  const [channels, setChannels] = useState<MessagingChannels | null>(null);
  const [channel, setChannel] = useState<SendChannel>('whatsapp_sms');
  const titleId = useId();
  const descriptionId = useId();
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const doneButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (isOpen) return;
    setLoading(false);
    setResult(null);
    setError('');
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

  const noChannelReady = automatic && channels !== null && !CHANNEL_OPTIONS.some((option) => channels[option.value]);
  const withoutPhone = automatic ? selectedInvitations.filter((inv) => !inv.phone_number).length : 0;

  const handleConfirm = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await onConfirm(automatic ? channel : undefined);
      setResult(res);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setLoading(false);
    }
  };

  const handleClose = () => {
    if (loading) return;
    setResult(null);
    setError('');
    onCancel();
  };

  return (
    <Dialog
      open={isOpen}
      onClose={handleClose}
      labelledBy={titleId}
      describedBy={descriptionId}
      initialFocusRef={cancelButtonRef}
      busy={loading}
      backdropClassName="z-50 flex items-center justify-center bg-black/50"
      panelClassName="mx-4 w-full max-w-sm rounded-lg bg-white shadow-xl"
    >
      {(modalProps) => (
        <div className="p-6" aria-describedby={modalProps.describedBy || undefined}>
        {result ? (
          <>
            <h2 id={titleId} className="mb-2 text-xl font-bold text-green-600">
              {result.queued ? '✓ Sending Started' : '✓ WhatsApp Links Sent'}
            </h2>
            <p id={descriptionId} className="mb-4 text-gray-700" role="status" aria-live="polite">
              {result.queued ? (
                <>
                  Sending invitations to <strong>{result.invitation_count}</strong> guest{result.invitation_count !== 1 ? 's' : ''}{' '}
                  {CHANNEL_DONE_TEXT[result.channel ?? 'whatsapp']} in the background.
                  {result.failed_count ? ` ${result.failed_count} skipped: no valid phone number.` : ''}
                </>
              ) : (
                <>Successfully sent WhatsApp links to <strong>{result.invitation_count}</strong> guest{result.invitation_count !== 1 ? 's' : ''}.</>
              )}
            </p>
            <p className="mb-6 text-sm text-gray-600">
              {result.queued
                ? 'You can close this window. Large guest lists can take a few minutes to finish.'
                : 'Guests will receive personalized WhatsApp messages with their invitation links.'}
            </p>
            <button
              ref={doneButtonRef}
              type="button"
              onClick={handleClose}
              className="w-full rounded-lg bg-blue-600 py-2 text-white transition hover:bg-blue-700"
            >
              Done
            </button>
          </>
        ) : (
          <>
            <h2 id={titleId} className="mb-4 text-xl font-bold text-gray-900">
              {automatic ? 'Send Invitations' : 'Send WhatsApp Invitations'}
            </h2>

            <div className="mb-4">
              <p id={descriptionId} className="mb-3 text-sm text-gray-700">
                You&apos;re about to send {automatic ? 'invitations' : 'WhatsApp links'} to <strong>{selectedInvitations.length}</strong> guest{selectedInvitations.length !== 1 ? 's' : ''}:
              </p>
              <div className="max-h-40 overflow-y-auto overscroll-contain rounded-lg bg-gray-50 p-3">
                <ul className="space-y-1">
                 {selectedInvitations.slice(0, 5).map((inv) => (
                    <li key={inv.id} className="text-sm text-gray-700">
                      {inv.name}
                      {inv.seat_number && <span className="text-gray-500"> ({inv.seat_number})</span>}
                    </li>
                  ))}
                  {selectedInvitations.length > 5 && (
                    <li className="text-sm italic text-gray-500">
                      +{selectedInvitations.length - 5} more
                    </li>
                  )}
                </ul>
              </div>
            </div>

            {automatic && (
              <fieldset className="mb-4">
                <legend className="mb-2 text-sm font-semibold text-gray-900">Send by</legend>
                <div className="space-y-2">
                  {CHANNEL_OPTIONS.map((option) => {
                    const available = channels ? channels[option.value] : true;
                    return (
                      <label
                        key={option.value}
                        className={`flex gap-3 rounded-lg border p-3 ${
                          !available ? 'cursor-not-allowed opacity-50' : 'cursor-pointer'
                        } ${channel === option.value && available ? 'border-blue-600 bg-blue-50' : 'border-gray-200'}`}
                      >
                        <input
                          type="radio"
                          name="send-channel"
                          value={option.value}
                          checked={channel === option.value}
                          disabled={!available || loading}
                          onChange={() => setChannel(option.value)}
                          className="mt-1"
                        />
                        <span>
                          <span className="block text-sm font-medium text-gray-900">
                            {option.label}
                            {!available && <span className="font-normal text-gray-500"> · not set up yet</span>}
                          </span>
                          <span className="block text-xs text-gray-600">{option.description}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
                {withoutPhone > 0 && (
                  <p className="mt-2 text-xs text-gray-600">
                    {withoutPhone} selected guest{withoutPhone !== 1 ? 's have' : ' has'} no phone number and will be skipped.
                  </p>
                )}
                {noChannelReady && (
                  <p className="mt-2 text-xs text-red-700" role="alert">
                    Automatic sending isn&apos;t set up yet. Contact support.
                  </p>
                )}
              </fieldset>
            )}

            {error && (
              <div
                className="mb-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"
                role="alert"
                aria-live="assertive"
              >
                {error}
              </div>
            )}

            <div className="flex gap-3">
              <button
                ref={cancelButtonRef}
                type="button"
                onClick={handleClose}
                disabled={loading}
                className="flex-1 rounded-lg border border-gray-300 py-2 text-gray-700 transition hover:bg-gray-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirm}
                disabled={loading || noChannelReady}
                aria-describedby={loading ? `${descriptionId}-progress` : undefined}
                className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-blue-600 py-2 text-white transition hover:bg-blue-700 disabled:opacity-50"
              >
                {loading ? (
                  <>
                    <span className="inline-block h-4 w-4 animate-spin rounded-full border-2 border-white border-t-transparent" aria-hidden="true" />
                    Sending...
                  </>
                ) : (
                  'Send Now'
                )}
              </button>
            </div>
            <p id={`${descriptionId}-progress`} className="sr-only" role="status" aria-live="polite">
              {loading ? 'Sending invitations.' : ''}
            </p>
          </>
        )}
        </div>
      )}
    </Dialog>
  );
}
