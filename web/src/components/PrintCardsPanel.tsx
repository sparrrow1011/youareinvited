'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  cardPrintService,
  type CardPrint,
  type CardPrintLayout,
  type CardPrintList,
} from '@/lib/api';
import Select from '@/components/Select';

const LAYOUTS: { id: CardPrintLayout; title: string; text: string; icon: string }[] = [
  { id: 'a5', title: 'One card per A5 page', text: 'For a print shop', icon: 'description' },
  { id: 'a4', title: 'Four cards per A4 sheet', text: 'Print at home, cut on the marks', icon: 'grid_view' },
];

const POLL_MS = 3000;

function slug(value: string) {
  return value.toLowerCase().replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'event';
}

function working(job?: CardPrint | null) {
  return job?.status === 'queued' || job?.status === 'running';
}

/** Guests tab: make and download a PDF of guests' invitation cards to print. */
export default function PrintCardsPanel({
  eventId,
  eventName,
  guestsVersion,
}: {
  eventId: string;
  eventName: string;
  /** Changes whenever the guest list is reloaded, so counts and tags stay current. */
  guestsVersion?: unknown;
}) {
  const [data, setData] = useState<CardPrintList | null>(null);
  const [pollAttempt, setPollAttempt] = useState(0);
  const [layout, setLayout] = useState<CardPrintLayout>('a5');
  const [tag, setTag] = useState('');
  const [starting, setStarting] = useState(false);
  const [downloading, setDownloading] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await cardPrintService.list(eventId));
    } catch {
      setError('Could not load printable cards.');
    }
  }, [eventId]);

  useEffect(() => {
    load();
  }, [load, guestsVersion]);

  const latest = data?.prints[0] ?? null;

  // Follow a PDF that is being made.
  useEffect(() => {
    if (!latest || !working(latest)) return;
    const timer = window.setTimeout(async () => {
      try {
        const fresh = await cardPrintService.get(eventId, latest.id);
        setData((current) => current && {
          ...current,
          prints: current.prints.map((job) => (job.id === fresh.id ? fresh : job)),
        });
      } catch {
        setPollAttempt((n) => n + 1); // a failed check still schedules the next one
      }
    }, POLL_MS);
    return () => window.clearTimeout(timer);
  }, [eventId, latest, pollAttempt]);

  const start = async () => {
    setStarting(true);
    setError('');
    try {
      const job = await cardPrintService.create(eventId, { layout, ...(tag ? { tag } : {}) });
      setData((current) => current && { ...current, prints: [job, ...current.prints].slice(0, 3) });
    } catch (err: unknown) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(detail || 'Could not start the PDF. Please try again.');
      load();
    } finally {
      setStarting(false);
    }
  };

  const download = async (job: CardPrint) => {
    setDownloading(job.id);
    setError('');
    try {
      const blob = await cardPrintService.download(eventId, job.id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${slug(eventName)}${job.tag ? `-${slug(job.tag)}` : ''}-cards-${job.layout}.pdf`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download the PDF.');
    } finally {
      setDownloading('');
    }
  };

  const guestCount = data?.guest_count ?? 0;
  const busy = starting || working(latest);

  return (
    <section
      aria-labelledby="print-cards-heading"
      className="mt-8 rounded-[2rem] border border-outline-variant/10 bg-surface-container-lowest p-5 shadow-sm sm:p-6"
    >
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined mt-0.5 text-brand" aria-hidden="true">print</span>
        <div>
          <h2 id="print-cards-heading" className="font-headline text-xl text-on-surface">Printable cards</h2>
          <p className="mt-1 text-sm text-on-surface-variant">
            Each guest&apos;s card with their name and gate QR, in your invitation design, as a PDF.
          </p>
        </div>
      </div>

      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Paper</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {LAYOUTS.map((option) => (
            <label
              key={option.id}
              className={`flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-3 transition ${
                layout === option.id ? 'border-brand bg-brand-container/30' : 'border-outline-variant/30 hover:bg-surface-container'
              }`}
            >
              <input
                type="radio"
                name="card-layout"
                value={option.id}
                checked={layout === option.id}
                onChange={() => setLayout(option.id)}
                className="mt-1 accent-brand"
              />
              <span>
                <span className="flex items-center gap-1.5 text-sm font-semibold text-on-surface">
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{option.icon}</span>
                  {option.title}
                </span>
                <span className="mt-0.5 block text-xs text-on-surface-variant">{option.text}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex-1 text-xs font-semibold uppercase tracking-widest text-on-surface-variant">
          Guests
          <Select
            value={tag}
            onChange={setTag}
            options={[
              { value: '', label: `All guests (${guestCount})` },
              ...(data?.tags ?? []).map((name) => ({ value: name, label: `Tagged: ${name}` })),
            ]}
            className="mt-2 flex w-full rounded-xl border border-outline-variant/30 bg-surface px-3 py-2.5 text-sm font-normal normal-case tracking-normal text-on-surface"
          />
        </label>
        <button
          type="button"
          onClick={start}
          disabled={busy || !data || guestCount === 0}
          className="inline-flex items-center justify-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand/20 transition hover:bg-brand-dim disabled:opacity-50"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">picture_as_pdf</span>
          {busy ? 'Making PDF…' : 'Make PDF'}
        </button>
      </div>
      {data && guestCount === 0 && (
        <p className="mt-3 text-sm text-on-surface-variant">Add guests first, then make their cards.</p>
      )}

      <div aria-live="polite">
        {error && <p className="mt-3 text-sm text-error">{error}</p>}
        {working(latest) && (
          <p className="mt-4 flex items-center gap-2 text-sm text-on-surface-variant">
            <span className="material-symbols-outlined animate-spin text-[18px]" aria-hidden="true">progress_activity</span>
            Drawing the cards. Large guest lists take a minute; you can leave this page and come back.
          </p>
        )}
      </div>

      {data && data.prints.some((job) => !working(job)) && (
        <ul className="mt-5 divide-y divide-outline-variant/20 border-t border-outline-variant/20">
          {data.prints.filter((job) => !working(job)).map((job) => (
            <li key={job.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
              <span className="text-on-surface">
                {job.layout === 'a4' ? 'A4 sheets' : 'A5 pages'} · {job.tag ? `Tagged ${job.tag}` : 'All guests'}
                <span className="ml-2 text-xs text-on-surface-variant">
                  {new Date(job.created_at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}
                </span>
              </span>
              {job.status === 'done' ? (
                <button
                  type="button"
                  onClick={() => download(job)}
                  disabled={downloading === job.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-brand px-4 py-1.5 text-sm font-semibold text-brand transition hover:bg-brand-container/40 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">download</span>
                  {downloading === job.id ? 'Downloading…' : `Download ${job.card_count} card${job.card_count === 1 ? '' : 's'}`}
                </button>
              ) : (
                <span className="text-sm text-error">{job.error || 'This PDF could not be made.'}</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
