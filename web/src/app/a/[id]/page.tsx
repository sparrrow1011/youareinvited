'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { asoEbiFee, asoEbiService, formatNaira, type PublicAsoEbi } from '@/lib/api';
import { takeGuestRef, type GuestRef } from '@/lib/guestRef';
import GuestShell from '@/components/guest/GuestShell';

const formatDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const errorText = (err: unknown, fallback: string): string => {
  if (isAxiosError(err)) {
    const data = err.response?.data as Record<string, unknown> | undefined;
    if (typeof data?.detail === 'string') return data.detail;
    const first = data && Object.values(data).find((value) => Array.isArray(value) && typeof value[0] === 'string');
    if (Array.isArray(first)) return first[0] as string;
  }
  return fallback;
};

const inputClass = 'w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 text-base outline-none focus:border-brand/50';
const labelClass = 'mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant';

export default function AsoEbiShopPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [shop, setShop] = useState<PublicAsoEbi | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [qty, setQty] = useState<Record<string, number>>({});
  const [buyer, setBuyer] = useState({ name: '', phone: '', email: '', note: '' });
  const [consent, setConsent] = useState(false);
  const [payOnline, setPayOnline] = useState(true);
  const [placing, setPlacing] = useState(false);
  const [error, setError] = useState('');
  // Set when a guest came from their own guest page.
  const [from, setFrom] = useState<GuestRef>({});

  useEffect(() => {
    const found = takeGuestRef();
    if (found) setFrom(found);
    asoEbiService.publicGet(id).then(setShop).catch(() => setNotFound(true));
  }, [id]);

  const subtotal = useMemo(
    () => (shop?.options ?? []).reduce((sum, o) => sum + o.price_kobo * (qty[o.id] ?? 0), 0),
    [shop, qty],
  );

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background px-4 text-center">
        <div>
          <h1 className="font-headline text-2xl">Aso-ebi not found</h1>
          <p className="mt-2 text-sm text-on-surface-variant">Check the link, or ask the host to send it again.</p>
        </div>
      </main>
    );
  }
  if (!shop) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background">
        <p className="text-sm text-on-surface-variant" role="status">Opening…</p>
      </main>
    );
  }

  const online = shop.can_pay_online && payOnline;
  const fee = online ? asoEbiFee(subtotal, shop.fee_percent, shop.fee_flat_kobo) : 0;

  const setQuantity = (optionId: string, value: number, max: number | null) => {
    const capped = Math.max(0, Math.min(value, max ?? 50, 50));
    setQty((prev) => ({ ...prev, [optionId]: capped }));
  };

  const place = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const items = Object.entries(qty).filter(([, q]) => q > 0).map(([option, quantity]) => ({ option, quantity }));
    if (items.length === 0) {
      setError('Choose at least one item.');
      return;
    }
    setPlacing(true);
    try {
      const order = await asoEbiService.publicOrder(id, {
        buyer_name: buyer.name.trim(),
        buyer_phone: buyer.phone.trim(),
        buyer_email: buyer.email.trim(),
        note: buyer.note.trim(),
        items,
        consent,
        pay_online: online,
        ref: from.ref,
        guest: from.guest,
      });
      if (order.authorization_url) {
        window.location.href = order.authorization_url;
        return;
      }
      router.push(`/o/${order.id}${order.payment_error ? '?payment=failed' : ''}`);
    } catch (err) {
      setError(errorText(err, 'Could not place your order. Please try again.'));
      setPlacing(false);
      asoEbiService.publicGet(id).then(setShop).catch(() => undefined);  // stock may have changed
    }
  };

  return (
    <GuestShell look={shop.target.look} colourway={shop.target.colourway}>
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-14">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">Aso-ebi</p>
          <h1 className="mt-3 font-headline text-4xl font-light leading-tight sm:text-5xl">{shop.title}</h1>
          <p className="mt-3 text-on-surface-variant">
            For <span className="font-semibold text-on-surface">{shop.target.name}</span>
            {shop.target.date && <> · {formatDate(shop.target.date)}</>}
          </p>
          {shop.description && <p className="mt-3 whitespace-pre-line text-sm text-on-surface-variant">{shop.description}</p>}
          {shop.order_deadline && shop.accepting_orders && (
            <p className="mt-3 text-sm font-semibold text-tertiary">Order by {formatDate(shop.order_deadline)}</p>
          )}
        </header>

        {!shop.accepting_orders ? (
          <p className="mt-10 rounded-3xl border border-white/50 bg-white/80 p-6 text-center text-sm text-on-surface-variant shadow-sm">
            Orders are closed. Contact {shop.host_name || 'the host'} if you still need fabric.
          </p>
        ) : shop.options.length === 0 ? (
          <p className="mt-10 rounded-3xl border border-white/50 bg-white/80 p-6 text-center text-sm text-on-surface-variant shadow-sm">
            Nothing to order yet. Check back soon.
          </p>
        ) : (
          <form onSubmit={place} className="mt-10 space-y-5">
            {shop.options.map((option) => {
              const soldOut = option.remaining === 0;
              const value = qty[option.id] ?? 0;
              return (
                <article key={option.id} className={`overflow-hidden rounded-3xl border border-white/50 bg-white/80 shadow-sm ${soldOut ? 'opacity-60' : ''}`}>
                  {option.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={option.image_url} alt={`${option.name}${option.colour ? `, ${option.colour}` : ''}`} className="h-56 w-full object-cover" />
                  )}
                  <div className="flex items-center justify-between gap-4 p-5">
                    <div className="min-w-0">
                      <h2 className="font-headline text-xl">{option.name}</h2>
                      {option.colour && <p className="text-sm text-on-surface-variant">{option.colour}</p>}
                      {option.description && <p className="mt-1 text-sm text-on-surface-variant">{option.description}</p>}
                      <p className="mt-2 font-semibold">{formatNaira(option.price_kobo)}</p>
                      {option.remaining != null && (
                        <p className="text-xs text-on-surface-variant">{soldOut ? 'Sold out' : `${option.remaining} left`}</p>
                      )}
                    </div>
                    {!soldOut && (
                      <div className="flex shrink-0 items-center gap-2" role="group" aria-label={`How many ${option.name}`}>
                        <button type="button" onClick={() => setQuantity(option.id, value - 1, option.remaining)} disabled={value === 0} className="h-11 w-11 rounded-full bg-surface-container text-lg font-semibold disabled:opacity-40" aria-label="One fewer">−</button>
                        <span className="w-6 text-center font-semibold" aria-live="polite">{value}</span>
                        <button type="button" onClick={() => setQuantity(option.id, value + 1, option.remaining)} className="h-11 w-11 rounded-full bg-brand text-lg font-semibold text-white" aria-label="One more">+</button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}

            <section className="rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="your-details">
              <h2 id="your-details" className="font-headline text-xl">Your details</h2>
              <div className="mt-4 space-y-3">
                <label className="block text-sm">
                  <span className={labelClass}>Name</span>
                  <input required value={buyer.name} onChange={(e) => setBuyer({ ...buyer, name: e.target.value })} maxLength={120} autoComplete="name" className={inputClass} />
                </label>
                <label className="block text-sm">
                  <span className={labelClass}>Phone</span>
                  <input required value={buyer.phone} onChange={(e) => setBuyer({ ...buyer, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" className={inputClass} />
                </label>
                {online && (
                  <label className="block text-sm">
                    <span className={labelClass}>Email (for your receipt)</span>
                    <input required type="email" value={buyer.email} onChange={(e) => setBuyer({ ...buyer, email: e.target.value })} autoComplete="email" className={inputClass} />
                  </label>
                )}
                <label className="block text-sm">
                  <span className={labelClass}>Note for the host (optional)</span>
                  <input value={buyer.note} onChange={(e) => setBuyer({ ...buyer, note: e.target.value })} maxLength={300} placeholder="Sizes, or who it is for" className={inputClass} />
                </label>
              </div>

              {shop.can_pay_online && (
                <fieldset className="mt-5 space-y-2 text-sm">
                  <legend className={labelClass}>How will you pay?</legend>
                  <label className="flex items-center gap-3 rounded-2xl bg-surface-container px-4 py-3">
                    <input type="radio" name="pay" checked={payOnline} onChange={() => setPayOnline(true)} className="accent-brand" />
                    Pay now by card, transfer or USSD
                  </label>
                  <label className="flex items-center gap-3 rounded-2xl bg-surface-container px-4 py-3">
                    <input type="radio" name="pay" checked={!payOnline} onChange={() => setPayOnline(false)} className="accent-brand" />
                    Transfer to the host myself
                  </label>
                </fieldset>
              )}

              <label className="mt-5 flex items-start gap-3 text-sm">
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
                <span>
                  I agree to share my name and phone number with {shop.host_name || 'the host'} for this order. Read our{' '}
                  <Link href="/privacy" target="_blank" className="font-semibold text-brand hover:underline">privacy policy</Link>.
                </span>
              </label>

              <dl className="mt-5 space-y-1 border-t border-outline-variant/20 pt-4 text-sm">
                <div className="flex justify-between">
                  <dt className="text-on-surface-variant">Items</dt>
                  <dd>{formatNaira(subtotal)}</dd>
                </div>
                {fee > 0 && (
                  <div className="flex justify-between">
                    <dt className="text-on-surface-variant">Payment fee</dt>
                    <dd>{formatNaira(fee)}</dd>
                  </div>
                )}
                <div className="flex justify-between text-base font-semibold">
                  <dt>Total</dt>
                  <dd>{formatNaira(subtotal + fee)}</dd>
                </div>
              </dl>

              {error && <p role="alert" className="mt-4 text-sm text-tertiary">{error}</p>}

              <button type="submit" disabled={placing || subtotal === 0 || !consent} className="mt-5 w-full rounded-full bg-brand px-6 py-3.5 text-sm font-semibold text-white disabled:opacity-50">
                {placing ? 'Placing your order…' : online ? `Pay ${formatNaira(subtotal + fee)}` : 'Place order'}
              </button>
              {!online && (
                <p className="mt-2 text-center text-xs text-on-surface-variant">You&apos;ll see the host&apos;s bank details next.</p>
              )}
            </section>
          </form>
        )}

        <p className="mt-10 text-center text-xs text-on-surface-variant">
          Made with <Link href="/" className="font-semibold text-on-surface">bidden</Link>
        </p>
      </div>
    </main>
    </GuestShell>
  );
}
