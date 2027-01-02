'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import RemoveMyDetails from '@/components/RemoveMyDetails';
import { formatNaira, giftService, type PublicGift } from '@/lib/api';
import GuestShell from '@/components/guest/GuestShell';
import MadeWithBidden from '@/components/guest/MadeWithBidden';
import WallChoice, { type WallAnswer } from '@/components/guest/WallChoice';

const errorText = (err: unknown, fallback: string): string => {
  if (isAxiosError(err)) {
    const detail = (err.response?.data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === 'string') return detail;
  }
  return fallback;
};

const STATUS: Record<string, { label: string; className: string }> = {
  pending: { label: 'Waiting to be received', className: 'bg-tertiary/10 text-tertiary' },
  received: { label: 'Received', className: 'bg-brand/10 text-brand' },
  cancelled: { label: 'Not received', className: 'bg-surface-container text-on-surface-variant' },
};

export default function MyGiftPage() {
  const params = useParams();
  const giftId = params.giftId as string;

  const [gift, setGift] = useState<PublicGift | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const search = new URLSearchParams(window.location.search);
    try {
      // Back from Paystack: confirm the payment before showing the gift.
      const returned = search.has('reference') || search.has('trxref');
      const loaded = returned ? await giftService.verify(giftId) : await giftService.myGift(giftId);
      setGift(loaded);
      setEmail(loaded.giver_email);
      if (returned && loaded.status === 'received') setMessage({ kind: 'ok', text: 'Gift sent. Thank you!' });
      if (returned && loaded.status === 'pending') {
        setMessage({ kind: 'error', text: 'We have not received the payment yet. If you paid, refresh in a minute.' });
      }
      if (search.get('payment') === 'cancelled') setMessage({ kind: 'error', text: 'Payment cancelled. You can try again or send a transfer.' });
      if (search.get('payment') === 'failed') setMessage({ kind: 'error', text: 'We could not start the payment. You can try again or send a transfer.' });
    } catch (err) {
      if (isAxiosError(err) && err.response?.status === 404) {
        setNotFound(true);
        return;
      }
      try {
        setGift(await giftService.myGift(giftId));
        setMessage({ kind: 'error', text: errorText(err, 'Could not confirm the payment yet. Refresh in a minute.') });
      } catch {
        setNotFound(true);
      }
    }
  }, [giftId]);

  useEffect(() => { load(); }, [load]);

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background px-4 text-center">
        <div>
          <h1 className="font-headline text-2xl">Gift not found</h1>
          <p className="mt-2 text-sm text-on-surface-variant">Check the link you were given after sending your gift.</p>
        </div>
      </main>
    );
  }
  if (!gift) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background">
        <p className="text-sm text-on-surface-variant" role="status">Opening your gift…</p>
      </main>
    );
  }

  const status = STATUS[gift.status];
  const hostName = gift.gift_page.host_name || 'the hosts';
  const hostStart = gift.gift_page.host_name || 'The hosts';  // at the start of a sentence

  const sentTransfer = async () => {
    setBusy(true);
    try {
      setGift(await giftService.transferSent(giftId));
      setMessage({ kind: 'ok', text: `Thank you. ${hostName} will see it when the money arrives.` });
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, 'Could not save that. Please try again.') });
    }
    setBusy(false);
  };

  const payNow = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    try {
      const { authorization_url } = await giftService.pay(giftId, email.trim());
      window.location.href = authorization_url;
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, 'Could not start the payment. Please try again.') });
      setBusy(false);
    }
  };

  const chooseWall = async (next: WallAnswer) => {
    const before = gift;
    setBusy(true);
    setGift({ ...gift, wall: { ...gift.wall, ...next } });  // the box moves at once
    try {
      setGift(await giftService.wallChoice(giftId, next));
      setMessage({ kind: 'ok', text: next.show ? 'Saved. Your gift can show on the screen.' : 'Saved. Your gift is off the screen.' });
    } catch (err) {
      setGift(before);
      setMessage({ kind: 'error', text: errorText(err, 'Could not save that. Please try again.') });
    }
    setBusy(false);
  };

  const copyNumber = async () => {
    if (!gift.bank) return;
    await navigator.clipboard.writeText(gift.bank.account_number);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <GuestShell look={gift.gift_page.target.look} colourway={gift.gift_page.target.colourway}>
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-14">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">Your gift</p>
          <h1 className="mt-3 font-headline text-4xl font-light leading-tight">{gift.gift_page.target.name}</h1>
          <span className={`mt-4 inline-block rounded-full px-3 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
        </header>

        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-6 rounded-2xl px-4 py-3 text-sm ${message.kind === 'error' ? 'bg-tertiary/10 text-tertiary' : 'bg-brand/10 text-brand'}`}>
            {message.text}
          </p>
        )}

        <section className="mt-8 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-label="Gift">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm text-on-surface-variant">From <span className="font-semibold text-on-surface">{gift.giver_name}</span></p>
              <p className="mt-1 text-sm text-on-surface-variant">{gift.item ? `Towards ${gift.item.name}` : 'Cash gift'}</p>
            </div>
            <p className="font-headline text-2xl">{formatNaira(gift.amount_kobo)}</p>
          </div>
          {gift.message && <p className="mt-4 whitespace-pre-line rounded-2xl bg-surface-container p-4 text-sm">“{gift.message}”</p>}
        </section>

        {(gift.wall.available || gift.wall.show) && (
          <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="gift-screen">
            <h2 id="gift-screen" className="font-headline text-xl">On the screen</h2>
            <p className="mt-1 text-sm text-on-surface-variant">
              {gift.status === 'received'
                ? 'You can change this at any time.'
                : 'If you say yes, it shows once your gift has arrived.'}
            </p>
            <WallChoice value={gift.wall} onChange={chooseWall} disabled={busy} />
          </section>
        )}

        {gift.status === 'pending' && (
          <>
            {gift.bank && (
              <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="give-transfer">
                <h2 id="give-transfer" className="font-headline text-xl">Send by transfer</h2>
                <p className="mt-1 text-sm text-on-surface-variant">Send {formatNaira(gift.amount_kobo)} to {hostName}:</p>
                <dl className="mt-4 space-y-2 rounded-2xl bg-surface-container p-4 text-sm">
                  <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Bank</dt><dd className="font-semibold">{gift.bank.bank_name}</dd></div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-on-surface-variant">Account number</dt>
                    <dd className="flex items-center gap-2 font-semibold">
                      {gift.bank.account_number}
                      <button type="button" onClick={copyNumber} className="-my-3 -mr-2 min-h-[44px] px-2 text-sm text-brand underline underline-offset-4">{copied ? 'Copied' : 'Copy'}</button>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Name</dt><dd className="font-semibold">{gift.bank.account_name}</dd></div>
                </dl>
                {gift.transfer_claimed_at ? (
                  <p className="mt-4 text-sm text-on-surface-variant">You said you sent it. {hostStart} will see it when it arrives.</p>
                ) : (
                  <button type="button" onClick={sentTransfer} disabled={busy} className="mt-4 w-full rounded-full bg-surface-container px-6 py-3 text-sm font-semibold disabled:opacity-50">
                    I&apos;ve sent the transfer
                  </button>
                )}
              </section>
            )}

            {gift.can_pay_online && (
              <form onSubmit={payNow} className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="give-online">
                <h2 id="give-online" className="font-headline text-xl">{gift.bank ? 'Or give now' : 'Give now'}</h2>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Card, transfer or USSD. {formatNaira(gift.online_total_kobo)} including the payment fee.
                </p>
                <label className="mt-4 block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Email (for your receipt)</span>
                  <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 text-base outline-none focus:border-brand/50" />
                </label>
                <button type="submit" disabled={busy} className="mt-4 w-full rounded-full bg-brand px-6 py-3.5 text-sm font-semibold text-white disabled:opacity-50">
                  Give {formatNaira(gift.online_total_kobo)}
                </button>
              </form>
            )}

            {!gift.bank && !gift.can_pay_online && (
              <p className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 text-sm text-on-surface-variant shadow-sm">
                {hostStart} will tell you how to send it.
              </p>
            )}
          </>
        )}

        {gift.status === 'received' && (
          <p className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 text-sm shadow-sm sm:p-6">
            {hostStart} received your gift. Thank you for celebrating with them!
          </p>
        )}

        <p className="mt-6 text-center text-xs text-on-surface-variant">Keep this page&apos;s link to check your gift later. Only you and {hostName} can see this page.</p>
        {(gift.giver_phone || gift.giver_email || gift.message) && (
          <RemoveMyDetails
            what="phone number, email and message"
            onRemove={async () => {
              setGift(await giftService.removeMyDetails(giftId));
              setEmail('');
              setMessage({ kind: 'ok', text: 'Your details are removed from this gift.' });
            }}
          />
        )}
        <MadeWithBidden target={gift.gift_page.target} />
      </div>
    </main>
    </GuestShell>
  );
}
