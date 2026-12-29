'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { formatNaira, giftService, type GiftPage } from '@/lib/api';

interface GiftPageCardProps {
  target: { celebration?: string; event?: string };
  /** Shown under the heading. */
  intro?: string;
}

/** The gift page for a celebration or an event, with a quick way to start it. */
export default function GiftPageCard({ target, intro }: GiftPageCardProps) {
  const router = useRouter();
  const [page, setPage] = useState<GiftPage | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = target.celebration ? `c:${target.celebration}` : `e:${target.event}`;

  useEffect(() => {
    let cancelled = false;
    giftService.list(target)
      .then((list) => { if (!cancelled) setPage(list[0] ?? null); })
      .catch(() => { if (!cancelled) setPage(null); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const create = async () => {
    setBusy(true);
    setError('');
    try {
      const created = await giftService.create(target);
      router.push(`/gifts/${created.id}`);
    } catch (err) {
      const data = isAxiosError(err) ? (err.response?.data as { detail?: string; id?: string } | undefined) : undefined;
      if (data?.id) {
        router.push(`/gifts/${data.id}`);
        return;
      }
      setError(data?.detail || 'Could not set up gifts.');
      setBusy(false);
    }
  };

  return (
    <section className="mt-12" aria-labelledby="gifts-heading">
      <h2 id="gifts-heading" className="font-headline text-2xl">Gifts</h2>
      <p className="text-sm text-on-surface-variant">
        {intro || 'Guests send cash or chip in towards your wishlist, with a message. You keep a thank-you list.'}
      </p>

      {page === undefined ? (
        <p className="mt-4 text-sm text-on-surface-variant">Loading…</p>
      ) : page === null ? (
        <div className="mt-4 flex flex-col gap-3 rounded-3xl border border-white/50 bg-white/70 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm text-on-surface-variant">No gift page yet.</p>
          <button type="button" onClick={create} disabled={busy} className="self-start rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50 sm:self-auto">
            {busy ? 'Setting up…' : 'Set up gifts'}
          </button>
          {error && <p className="text-xs text-tertiary sm:basis-full">{error}</p>}
        </div>
      ) : (
        <Link
          href={`/gifts/${page.id}`}
          className="mt-4 block rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm transition hover:shadow-md"
        >
          <div className="flex items-start justify-between gap-3">
            <h3 className="font-headline text-lg">{page.title}</h3>
            <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${page.is_open ? 'bg-brand/10 text-brand' : 'bg-surface-container text-on-surface-variant'}`}>
              {page.is_open ? 'Open' : 'Closed'}
            </span>
          </div>
          <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
            <div>
              <dt className="text-on-surface-variant">Gifts</dt>
              <dd className="text-base font-semibold">{page.summary.gifts}</dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">Received</dt>
              <dd className="text-base font-semibold">{formatNaira(page.summary.received_kobo)}</dd>
            </div>
            <div>
              <dt className="text-on-surface-variant">To thank</dt>
              <dd className="text-base font-semibold">{page.summary.to_thank}</dd>
            </div>
          </dl>
          {page.summary.transfers_to_confirm > 0 && (
            <p className="mt-3 text-xs font-semibold text-tertiary">
              {page.summary.transfers_to_confirm} transfer{page.summary.transfers_to_confirm === 1 ? '' : 's'} to confirm
            </p>
          )}
        </Link>
      )}
    </section>
  );
}
