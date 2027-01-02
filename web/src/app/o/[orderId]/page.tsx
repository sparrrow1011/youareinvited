'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import RemoveMyDetails from '@/components/RemoveMyDetails';
import { asoEbiService, formatNaira, type PublicAsoEbiOrder } from '@/lib/api';
import GuestShell from '@/components/guest/GuestShell';

const errorText = (err: unknown, fallback: string): string => {
  if (isAxiosError(err)) {
    const detail = (err.response?.data as { detail?: unknown } | undefined)?.detail;
    if (typeof detail === 'string') return detail;
  }
  return fallback;
};

const STATUS: Record<string, { label: string; className: string }> = {
  pending: { label: 'Waiting for payment', className: 'bg-tertiary/10 text-tertiary' },
  paid: { label: 'Paid', className: 'bg-brand/10 text-brand' },
  cancelled: { label: 'Cancelled', className: 'bg-surface-container text-on-surface-variant' },
};

export default function AsoEbiOrderPage() {
  const params = useParams();
  const orderId = params.orderId as string;

  const [order, setOrder] = useState<PublicAsoEbiOrder | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [message, setMessage] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    const search = new URLSearchParams(window.location.search);
    try {
      // Back from Paystack: confirm the payment before showing the order.
      const returned = search.has('reference') || search.has('trxref');
      const loaded = returned ? await asoEbiService.verify(orderId) : await asoEbiService.myOrder(orderId);
      setOrder(loaded);
      setEmail(loaded.buyer_email);
      if (returned && loaded.status === 'paid') setMessage({ kind: 'ok', text: 'Payment received. Thank you!' });
      if (returned && loaded.status === 'pending') {
        setMessage({ kind: 'error', text: 'We have not received the payment yet. If you paid, refresh in a minute.' });
      }
      if (search.get('payment') === 'cancelled') setMessage({ kind: 'error', text: 'Payment cancelled. You can try again or pay by transfer.' });
      if (search.get('payment') === 'failed') setMessage({ kind: 'error', text: 'We could not start the payment. You can try again or pay by transfer.' });
    } catch (err) {
      if (isAxiosError(err) && err.response?.status === 404) {
        setNotFound(true);
        return;
      }
      try {
        setOrder(await asoEbiService.myOrder(orderId));
        setMessage({ kind: 'error', text: errorText(err, 'Could not confirm the payment yet. Refresh in a minute.') });
      } catch {
        setNotFound(true);
      }
    }
  }, [orderId]);

  useEffect(() => { load(); }, [load]);

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background px-4 text-center">
        <div>
          <h1 className="font-headline text-2xl">Order not found</h1>
          <p className="mt-2 text-sm text-on-surface-variant">Check the link you were given after ordering.</p>
        </div>
      </main>
    );
  }
  if (!order) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background">
        <p className="text-sm text-on-surface-variant" role="status">Opening your order…</p>
      </main>
    );
  }

  const status = STATUS[order.status];

  const sentTransfer = async () => {
    setBusy(true);
    try {
      setOrder(await asoEbiService.transferSent(orderId));
      setMessage({ kind: 'ok', text: 'Thanks. The host will confirm when the money arrives.' });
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
      const { authorization_url } = await asoEbiService.pay(orderId, email.trim());
      window.location.href = authorization_url;
    } catch (err) {
      setMessage({ kind: 'error', text: errorText(err, 'Could not start the payment. Please try again.') });
      setBusy(false);
    }
  };

  const copyNumber = async () => {
    if (!order.bank) return;
    await navigator.clipboard.writeText(order.bank.account_number);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <GuestShell look={order.aso_ebi.target.look} colourway={order.aso_ebi.target.colourway}>
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-14">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">Your aso-ebi order</p>
          <h1 className="mt-3 font-headline text-4xl font-light leading-tight">{order.aso_ebi.title}</h1>
          <p className="mt-2 text-on-surface-variant">For {order.aso_ebi.target.name}</p>
          <span className={`mt-4 inline-block rounded-full px-3 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span>
        </header>

        {message && (
          <p role={message.kind === 'error' ? 'alert' : 'status'} className={`mt-6 rounded-2xl px-4 py-3 text-sm ${message.kind === 'error' ? 'bg-tertiary/10 text-tertiary' : 'bg-brand/10 text-brand'}`}>
            {message.text}
          </p>
        )}

        <section className="mt-8 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-label="Order">
          <p className="text-sm text-on-surface-variant">Ordered by <span className="font-semibold text-on-surface">{order.buyer_name}</span></p>
          <ul className="mt-4 space-y-2 text-sm">
            {order.items.map((item) => (
              <li key={item.option} className="flex justify-between gap-4">
                <span>{item.quantity} × {item.name}</span>
                <span>{formatNaira(item.unit_price_kobo * item.quantity)}</span>
              </li>
            ))}
          </ul>
          <dl className="mt-4 space-y-1 border-t border-outline-variant/20 pt-4 text-sm">
            {order.fee_kobo > 0 && order.status === 'paid' && (
              <div className="flex justify-between">
                <dt className="text-on-surface-variant">Payment fee</dt>
                <dd>{formatNaira(order.fee_kobo)}</dd>
              </div>
            )}
            <div className="flex justify-between text-base font-semibold">
              <dt>{order.status === 'paid' ? 'Paid' : 'To pay'}</dt>
              <dd>{formatNaira(order.status === 'paid' ? order.total_kobo : order.subtotal_kobo)}</dd>
            </div>
          </dl>
          {order.note && <p className="mt-3 text-xs text-on-surface-variant">Your note: “{order.note}”</p>}
        </section>

        {order.status === 'pending' && (
          <>
            {order.bank && (
              <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="pay-transfer">
                <h2 id="pay-transfer" className="font-headline text-xl">Pay by transfer</h2>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Send {formatNaira(order.subtotal_kobo)} to {order.aso_ebi.host_name || 'the host'}:
                </p>
                <dl className="mt-4 space-y-2 rounded-2xl bg-surface-container p-4 text-sm">
                  <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Bank</dt><dd className="font-semibold">{order.bank.bank_name}</dd></div>
                  <div className="flex justify-between gap-4">
                    <dt className="text-on-surface-variant">Account number</dt>
                    <dd className="flex items-center gap-2 font-semibold">
                      {order.bank.account_number}
                      <button type="button" onClick={copyNumber} className="-my-3 -mr-2 min-h-[44px] px-2 text-sm text-brand underline underline-offset-4">{copied ? 'Copied' : 'Copy'}</button>
                    </dd>
                  </div>
                  <div className="flex justify-between gap-4"><dt className="text-on-surface-variant">Name</dt><dd className="font-semibold">{order.bank.account_name}</dd></div>
                </dl>
                {order.transfer_claimed_at ? (
                  <p className="mt-4 text-sm text-on-surface-variant">You said you sent it. The host will confirm when it arrives.</p>
                ) : (
                  <button type="button" onClick={sentTransfer} disabled={busy} className="mt-4 w-full rounded-full bg-surface-container px-6 py-3 text-sm font-semibold disabled:opacity-50">
                    I&apos;ve sent the transfer
                  </button>
                )}
              </section>
            )}

            {order.can_pay_online && (
              <form onSubmit={payNow} className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="pay-online">
                <h2 id="pay-online" className="font-headline text-xl">{order.bank ? 'Or pay now' : 'Pay now'}</h2>
                <p className="mt-1 text-sm text-on-surface-variant">
                  Card, transfer or USSD. {formatNaira(order.online_total_kobo)} including the payment fee.
                </p>
                <label className="mt-4 block text-sm">
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Email (for your receipt)</span>
                  <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 text-base outline-none focus:border-brand/50" />
                </label>
                <button type="submit" disabled={busy} className="mt-4 w-full rounded-full bg-brand px-6 py-3.5 text-sm font-semibold text-white disabled:opacity-50">
                  Pay {formatNaira(order.online_total_kobo)}
                </button>
              </form>
            )}

            {!order.bank && !order.can_pay_online && (
              <p className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 text-sm text-on-surface-variant shadow-sm">
                {order.aso_ebi.host_name || 'The host'} will tell you how to pay.
              </p>
            )}
          </>
        )}

        {order.status === 'paid' && (
          <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 text-sm shadow-sm sm:p-6">
            <p className="font-semibold">{order.collected_at ? 'You have collected your fabric.' : 'Your fabric is paid for.'}</p>
            {!order.collected_at && order.aso_ebi.collection_note && (
              <p className="mt-1 text-on-surface-variant">Collect it: {order.aso_ebi.collection_note}</p>
            )}
          </section>
        )}

        <p className="mt-6 text-center text-xs text-on-surface-variant">Keep this page&apos;s link to check your order later.</p>
        {(order.buyer_phone || order.buyer_email || order.note) && (
          <RemoveMyDetails
            what="phone number, email and note"
            onRemove={async () => {
              setOrder(await asoEbiService.removeMyDetails(orderId));
              setEmail('');
              setMessage({ kind: 'ok', text: 'Your details are removed from this order.' });
            }}
          />
        )}
        <p className="mt-10 text-center text-xs text-on-surface-variant">
          Made with <Link href="/" className="font-semibold text-on-surface">bidden</Link>
        </p>
      </div>
    </main>
    </GuestShell>
  );
}
