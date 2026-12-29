'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import { asoEbiService, formatNaira, type AsoEbi } from '@/lib/api';

interface AsoEbiListProps {
  target: { celebration?: string; event?: string };
  /** Shown under the heading. */
  intro?: string;
}

/** The aso-ebi for a celebration or an event, with a quick way to start one. */
export default function AsoEbiList({ target, intro }: AsoEbiListProps) {
  const router = useRouter();
  const [items, setItems] = useState<AsoEbi[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const key = target.celebration ? `c:${target.celebration}` : `e:${target.event}`;

  useEffect(() => {
    let cancelled = false;
    asoEbiService.list(target)
      .then((list) => { if (!cancelled) setItems(list); })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const aso = await asoEbiService.create(target, title.trim() || 'Aso-ebi');
      router.push(`/aso-ebi/${aso.id}`);
    } catch (err) {
      const detail = isAxiosError(err) ? (err.response?.data as { detail?: string } | undefined)?.detail : undefined;
      setError(detail || 'Could not create the aso-ebi.');
      setBusy(false);
    }
  };

  return (
    <section className="mt-12" aria-labelledby="aso-ebi-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 id="aso-ebi-heading" className="font-headline text-2xl">Aso-ebi</h2>
          <p className="text-sm text-on-surface-variant">
            {intro || 'Share one link for your fabric. Buyers order and pay, and you keep the list and who has collected.'}
          </p>
        </div>
        {!creating && (
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex items-center gap-1 self-start text-sm font-bold text-brand sm:self-auto"
          >
            <span className="material-symbols-outlined text-base" aria-hidden="true">add</span>
            New aso-ebi
          </button>
        )}
      </div>

      {creating && (
        <form onSubmit={create} className="mt-4 flex flex-col gap-3 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:flex-row sm:items-end">
          <label className="flex-1 text-sm">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Name</span>
            <input
              autoFocus
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Bride's family"
              maxLength={120}
              className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 outline-none focus:border-brand/50"
            />
          </label>
          <div className="flex gap-2">
            <button type="button" onClick={() => setCreating(false)} className="rounded-full px-4 py-2.5 text-sm font-semibold text-on-surface-variant">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
              {busy ? 'Creating…' : 'Create'}
            </button>
          </div>
          {error && <p className="text-xs text-tertiary sm:basis-full">{error}</p>}
        </form>
      )}

      {items === null ? (
        <p className="mt-4 text-sm text-on-surface-variant">Loading…</p>
      ) : items.length === 0 ? (
        !creating && (
          <p className="mt-4 rounded-3xl border border-white/50 bg-white/70 px-5 py-4 text-sm text-on-surface-variant">
            No aso-ebi yet.
          </p>
        )
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          {items.map((aso) => (
            <Link
              key={aso.id}
              href={`/aso-ebi/${aso.id}`}
              className="group rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm transition hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-3">
                <h3 className="font-headline text-lg">{aso.title}</h3>
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${aso.accepting_orders ? 'bg-brand/10 text-brand' : 'bg-surface-container text-on-surface-variant'}`}>
                  {aso.accepting_orders ? 'Taking orders' : 'Closed'}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
                <div>
                  <dt className="text-on-surface-variant">Orders</dt>
                  <dd className="text-base font-semibold">{aso.summary.orders}</dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant">Paid</dt>
                  <dd className="text-base font-semibold">{formatNaira(aso.summary.paid_kobo)}</dd>
                </div>
                <div>
                  <dt className="text-on-surface-variant">Collected</dt>
                  <dd className="text-base font-semibold">{aso.summary.collected}</dd>
                </div>
              </dl>
              {aso.summary.transfers_to_confirm > 0 && (
                <p className="mt-3 text-xs font-semibold text-tertiary">
                  {aso.summary.transfers_to_confirm} transfer{aso.summary.transfers_to_confirm === 1 ? '' : 's'} to confirm
                </p>
              )}
            </Link>
          ))}
        </div>
      )}
    </section>
  );
}
