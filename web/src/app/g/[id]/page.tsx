'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { asoEbiFee, formatNaira, giftService, type PublicGiftPage, type WishlistItem } from '@/lib/api';
import { takeGuestRef, type GuestRef } from '@/lib/guestRef';
import GuestShell from '@/components/guest/GuestShell';
import MadeWithBidden from '@/components/guest/MadeWithBidden';
import WallChoice from '@/components/guest/WallChoice';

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

const nairaToKobo = (value: string): number => Math.round((Number(value.replace(/[^\d.]/g, '')) || 0) * 100);

const QUICK_AMOUNTS = [500000, 1000000, 2000000, 5000000];

const inputClass = 'w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 text-base outline-none focus:border-brand/50';
const labelClass = 'mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant';
const cardClass = 'rounded-3xl border border-white/50 bg-white/80 shadow-sm';

export default function GiveGiftPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [page, setPage] = useState<PublicGiftPage | null>(null);
  const [notFound, setNotFound] = useState(false);
  const giftRef = useRef<HTMLElement>(null);
  const [itemId, setItemId] = useState<string | null>(null);
  const [amount, setAmount] = useState('');
  const [giver, setGiver] = useState({ name: '', phone: '', email: '', message: '' });
  const [consent, setConsent] = useState(false);
  const [wall, setWall] = useState({ show: false, show_amount: false });
  const [payOnline, setPayOnline] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [from, setFrom] = useState<GuestRef>({});

  useEffect(() => {
    const found = takeGuestRef();
    if (found) setFrom(found);
    giftService.publicGet(id).then((loaded) => {
      setPage(loaded);
      const search = new URLSearchParams(window.location.search);
      const wanted = search.get('item');
      const item = loaded.items.find((i) => i.id === wanted && i.remaining_kobo > 0);
      if (item) choose(item);
    }).catch(() => setNotFound(true));
  }, [id]);

  const choose = (item: WishlistItem | null) => {
    setItemId(item?.id ?? null);
    setError('');
    if (item && !item.allow_partial) setAmount(String(item.price_kobo / 100));
    else setAmount('');
    // The amount is below the wishlist, off screen on a phone.
    if (item) {
      const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      requestAnimationFrame(() => giftRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'start' }));
    }
  };

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background px-4 text-center">
        <div>
          <h1 className="font-headline text-2xl">Gift page not found</h1>
          <p className="mt-2 text-sm text-on-surface-variant">Check the link, or ask the host to send it again.</p>
        </div>
      </main>
    );
  }
  if (!page) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background">
        <p className="text-sm text-on-surface-variant" role="status">Opening…</p>
      </main>
    );
  }

  const item = page.items.find((i) => i.id === itemId) ?? null;
  const amountKobo = nairaToKobo(amount);
  const online = page.can_pay_online && payOnline;
  const fee = online ? asoEbiFee(amountKobo, page.fee_percent, page.fee_flat_kobo) : 0;
  const choosing = page.accepts_cash || item !== null;
  const hostName = page.host_name || 'the hosts';
  const remembrance = page.target.occasion === 'remembrance';

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (amountKobo < 10000) {
      setError('Enter at least ₦100.');
      return;
    }
    if (item && amountKobo > item.remaining_kobo) {
      setError(`Only ${formatNaira(item.remaining_kobo)} is left towards ${item.name}.`);
      return;
    }
    setSending(true);
    try {
      const gift = await giftService.give(id, {
        giver_name: giver.name.trim(),
        giver_phone: giver.phone.trim(),
        giver_email: giver.email.trim(),
        message: giver.message.trim(),
        amount_kobo: amountKobo,
        item: itemId,
        consent,
        pay_online: online,
        wall: wall.show,
        wall_amount: wall.show_amount,
        ...from,
      });
      if (gift.authorization_url) {
        window.location.href = gift.authorization_url;
        return;
      }
      router.push(`/gift/${gift.id}${gift.payment_error ? '?payment=failed' : ''}`);
    } catch (err) {
      setError(errorText(err, 'Could not send your gift. Please try again.'));
      setSending(false);
      giftService.publicGet(id).then(setPage).catch(() => undefined);  // the wishlist may have changed
    }
  };

  return (
    <GuestShell look={page.target.look} colourway={page.target.colourway}>
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-14">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">{page.title}</p>
          <h1 className="mt-3 font-headline text-4xl font-light leading-tight sm:text-5xl">{page.target.name}</h1>
          {page.target.date && <p className="mt-3 text-on-surface-variant">{formatDate(page.target.date)}</p>}
          {page.message && <p className="mt-4 whitespace-pre-line text-sm text-on-surface-variant">{page.message}</p>}
        </header>

        {!page.is_open ? (
          <p className={`${cardClass} mt-10 p-6 text-center text-sm text-on-surface-variant`}>
            This gift page is closed. Thank you for thinking of {hostName}.
          </p>
        ) : !page.accepts_cash && page.items.length === 0 ? (
          <p className={`${cardClass} mt-10 p-6 text-center text-sm text-on-surface-variant`}>
            Nothing here yet. Check back soon.
          </p>
        ) : (
          <form onSubmit={send} className="mt-10 space-y-5">
            {page.items.length > 0 && (
              <section aria-labelledby="wishlist" className="space-y-4">
                <h2 id="wishlist" className="font-headline text-xl">Wishlist</h2>
                {page.items.map((wish) => {
                  const done = wish.remaining_kobo <= 0;
                  const selected = itemId === wish.id;
                  return (
                    <article key={wish.id} className={`${cardClass} overflow-hidden ${selected ? 'ring-2 ring-brand' : ''} ${done ? 'opacity-60' : ''}`}>
                      {wish.image_url && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={wish.image_url} alt={wish.name} className="h-48 w-full object-cover" />
                      )}
                      <div className="p-5">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <h3 className="font-headline text-lg">{wish.name}</h3>
                            {wish.description && <p className="mt-1 text-sm text-on-surface-variant">{wish.description}</p>}
                          </div>
                          <p className="shrink-0 font-semibold">{formatNaira(wish.price_kobo)}</p>
                        </div>
                        <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container" role="progressbar" aria-valuenow={wish.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${wish.name} covered`}>
                          <div className="h-full rounded-full bg-brand" style={{ width: `${wish.percent}%` }} />
                        </div>
                        <div className="mt-2 flex items-center justify-between gap-4 text-xs text-on-surface-variant">
                          <span>{done ? 'Fully given. Thank you!' : `${wish.percent}% covered`}</span>
                          {!done && (
                            <button
                              type="button"
                              onClick={() => choose(selected ? null : wish)}
                              aria-pressed={selected}
                              className={`min-h-[44px] shrink-0 rounded-full px-5 text-sm font-semibold ${selected ? 'bg-brand text-white' : 'bg-surface-container text-on-surface'}`}
                            >
                              {selected ? 'Chosen' : wish.allow_partial ? 'Chip in' : 'Give this'}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}

            {choosing && (
              <section ref={giftRef} className={`${cardClass} scroll-mt-4 p-5 sm:p-6`} aria-labelledby="your-gift">
                <h2 id="your-gift" className="font-headline text-xl">
                  {item ? `Your gift towards ${item.name}` : remembrance ? 'Your contribution' : 'Your gift'}
                </h2>
                {item && page.accepts_cash && (
                  <button type="button" onClick={() => choose(null)} className="min-h-[44px] text-sm font-semibold text-brand">
                    Give any amount instead
                  </button>
                )}

                {item && !item.allow_partial ? (
                  <p className="mt-4 text-sm">{formatNaira(item.price_kobo)}</p>
                ) : (
                  <>
                    <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Choose an amount">
                      {QUICK_AMOUNTS.filter((kobo) => !item || kobo <= item.remaining_kobo).map((kobo) => (
                        <button
                          key={kobo}
                          type="button"
                          onClick={() => setAmount(String(kobo / 100))}
                          aria-pressed={amountKobo === kobo}
                          className={`min-h-[44px] rounded-full px-4 text-sm font-semibold ${amountKobo === kobo ? 'bg-brand text-white' : 'bg-surface-container'}`}
                        >
                          {formatNaira(kobo)}
                        </button>
                      ))}
                    </div>
                    <label className="mt-3 block text-sm">
                      <span className={labelClass}>Amount (₦)</span>
                      <input value={amount} onChange={(e) => setAmount(e.target.value)} inputMode="decimal" placeholder="Any amount" className={inputClass} />
                    </label>
                    {item && <p className="mt-1 text-xs text-on-surface-variant">Up to {formatNaira(item.remaining_kobo)}</p>}
                  </>
                )}

                <div className="mt-5 space-y-3">
                  <label className="block text-sm">
                    <span className={labelClass}>Your name</span>
                    <input required value={giver.name} onChange={(e) => setGiver({ ...giver, name: e.target.value })} maxLength={120} autoComplete="name" className={inputClass} />
                  </label>
                  <label className="block text-sm">
                    <span className={labelClass}>Message (optional)</span>
                    <textarea value={giver.message} onChange={(e) => setGiver({ ...giver, message: e.target.value })} maxLength={1000} rows={3} placeholder={remembrance ? 'With deepest sympathy…' : 'Wishing you a lifetime of love…'} className={inputClass} />
                  </label>
                  <label className="block text-sm">
                    <span className={labelClass}>Phone (optional, so they can thank you)</span>
                    <input value={giver.phone} onChange={(e) => setGiver({ ...giver, phone: e.target.value })} inputMode="tel" autoComplete="tel" placeholder="0803 123 4567" className={inputClass} />
                  </label>
                  {online && (
                    <label className="block text-sm">
                      <span className={labelClass}>Email (for your receipt)</span>
                      <input required type="email" value={giver.email} onChange={(e) => setGiver({ ...giver, email: e.target.value })} autoComplete="email" className={inputClass} />
                    </label>
                  )}
                </div>

                {page.can_pay_online && (
                  <fieldset className="mt-5 space-y-2 text-sm">
                    <legend className={labelClass}>How will you give?</legend>
                    <label className="flex items-center gap-3 rounded-2xl bg-surface-container px-4 py-3">
                      <input type="radio" name="pay" checked={payOnline} onChange={() => setPayOnline(true)} className="accent-brand" />
                      Pay now by card, transfer or USSD
                    </label>
                    <label className="flex items-center gap-3 rounded-2xl bg-surface-container px-4 py-3">
                      <input type="radio" name="pay" checked={!payOnline} onChange={() => setPayOnline(false)} className="accent-brand" />
                      Transfer to them myself
                    </label>
                  </fieldset>
                )}

                {page.wall_on && <WallChoice value={wall} onChange={setWall} />}

                <label className="mt-5 flex items-start gap-3 text-sm">
                  <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} required className="mt-0.5 h-5 w-5 shrink-0 accent-brand" />
                  <span>
                    I agree to share my name, message and phone number with {hostName}. {wall.show ? 'Only they and their team see your phone number.' : 'Only they and their team see it.'} Read our{' '}
                    <Link href="/privacy" target="_blank" className="font-semibold text-brand hover:underline">privacy policy</Link>.
                  </span>
                </label>

                {fee > 0 && (
                  <dl className="mt-5 space-y-1 border-t border-outline-variant/20 pt-4 text-sm">
                    <div className="flex justify-between"><dt className="text-on-surface-variant">{remembrance ? 'Contribution' : 'Gift'}</dt><dd>{formatNaira(amountKobo)}</dd></div>
                    <div className="flex justify-between"><dt className="text-on-surface-variant">Payment fee</dt><dd>{formatNaira(fee)}</dd></div>
                    <div className="flex justify-between text-base font-semibold"><dt>Total</dt><dd>{formatNaira(amountKobo + fee)}</dd></div>
                  </dl>
                )}

                {error && <p role="alert" className="mt-4 text-sm text-tertiary">{error}</p>}

                <button type="submit" disabled={sending || amountKobo < 10000 || !consent} className="mt-5 w-full rounded-full bg-brand px-6 py-3.5 text-sm font-semibold text-white disabled:opacity-50">
                  {sending ? 'Sending…' : online ? `Give ${formatNaira(amountKobo + fee)}` : 'Continue'}
                </button>
                {!online && (
                  <p className="mt-2 text-center text-xs text-on-surface-variant">You&apos;ll see their bank details next.</p>
                )}
              </section>
            )}
          </form>
        )}

        <MadeWithBidden target={page.target} />
      </div>
    </main>
    </GuestShell>
  );
}
