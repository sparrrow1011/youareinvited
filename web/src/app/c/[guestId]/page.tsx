'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { QRCodeSVG } from 'qrcode.react';
import {
  celebrationService,
  invitationService,
  type PublicCelebrationEvent,
  type PublicCelebrationGuest,
} from '@/lib/api';

const formatDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

const formatTime = (time: string | null): string => {
  if (!time) return '';
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date();
  date.setHours(hours, minutes);
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
};

function EventCard({ event, onChange }: { event: PublicCelebrationEvent; onChange: (next: PublicCelebrationEvent) => void }) {
  const [count, setCount] = useState(event.rsvp === 'yes' ? event.rsvp_guest_count : event.party_size);
  const [saving, setSaving] = useState<'yes' | 'no' | null>(null);
  const [error, setError] = useState('');

  const answer = async (attending: boolean) => {
    setSaving(attending ? 'yes' : 'no');
    setError('');
    try {
      const updated = await invitationService.rsvp(event.invitation_id, { attending, guest_count: attending ? count : 1 });
      onChange({ ...event, rsvp: attending ? 'yes' : 'no', rsvp_guest_count: updated.rsvp_guest_count });
    } catch {
      setError('Could not save your answer. Please try again.');
    } finally {
      setSaving(null);
    }
  };

  const mapHref = event.google_maps_url
    || (event.venue_address ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.venue_address)}` : '');

  return (
    <article className="rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6">
      <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-tertiary">
        {formatDate(event.date)}{event.start_time ? ` · ${formatTime(event.start_time)}` : ''}
      </p>
      <h2 className="mt-1 font-headline text-2xl">{event.name}</h2>
      {(event.venue_name || event.venue_address) && (
        <p className="mt-1 text-sm text-on-surface-variant">
          {[event.venue_name, event.venue_address].filter(Boolean).join(', ')}
          {mapHref && (
            <>
              {' · '}
              <a href={mapHref} target="_blank" rel="noreferrer" className="font-semibold text-brand">Map</a>
            </>
          )}
        </p>
      )}

      <div className="mt-5">
        {event.rsvp && (
          <p className="mb-3 text-sm font-semibold text-on-surface" role="status">
            {event.rsvp === 'yes'
              ? `You're coming${event.rsvp_guest_count > 1 ? ` (${event.rsvp_guest_count} people)` : ''}.`
              : "You said you can't make it."}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          {event.party_size > 1 && (
            <label className="flex items-center gap-2 text-sm text-on-surface-variant">
              People
              <select
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                className="rounded-full border border-outline-variant/30 bg-white px-3 py-2 text-sm text-on-surface"
              >
                {Array.from({ length: event.party_size }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          )}
          <button
            type="button"
            onClick={() => answer(true)}
            disabled={saving !== null}
            className={`rounded-full px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
              event.rsvp === 'yes' ? 'bg-brand text-white' : 'bg-brand/10 text-brand hover:bg-brand/15'
            }`}
          >
            {saving === 'yes' ? 'Saving…' : event.rsvp === 'yes' ? 'Update' : "I'll be there"}
          </button>
          <button
            type="button"
            onClick={() => answer(false)}
            disabled={saving !== null}
            className={`rounded-full px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-60 ${
              event.rsvp === 'no' ? 'bg-on-surface text-white' : 'bg-surface-container text-on-surface hover:bg-surface-container-high'
            }`}
          >
            {saving === 'no' ? 'Saving…' : "Can't make it"}
          </button>
        </div>
        {error && <p className="mt-2 text-sm text-red-600" role="alert">{error}</p>}
      </div>

      <Link href={`/invite/${event.invitation_id}`} className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-brand">
        Full invitation, schedule and gifts
        <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_forward</span>
      </Link>
    </article>
  );
}

export default function CelebrationGuestPage() {
  const params = useParams();
  const guestId = params.guestId as string;
  const [data, setData] = useState<PublicCelebrationGuest | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [pageUrl, setPageUrl] = useState('');

  useEffect(() => {
    setPageUrl(`${window.location.origin}/c/${guestId}`);
    celebrationService.publicGuest(guestId).then(setData).catch(() => setNotFound(true));
  }, [guestId]);

  const updateEvent = (next: PublicCelebrationEvent) => {
    setData((current) => current && {
      ...current,
      events: current.events.map((e) => (e.invitation_id === next.invitation_id ? next : e)),
    });
  };

  const removeDetails = async () => {
    const ok = window.confirm(
      'Remove your phone number, meal choices, allergies, notes and photos from every event? Your contact details and '
      + 'messages on gifts and aso-ebi orders go too, so the host may not be able to reach you about an order. '
      + 'The host keeps your name so you can still get in at the gate. You will not get messages about these events.',
    );
    if (!ok) return;
    setRemoving(true);
    setRemoveError('');
    try {
      setData(await celebrationService.removeMyDetails(guestId));
    } catch {
      setRemoveError('Could not remove your details. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  if (notFound) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background px-4 text-center">
        <div>
          <h1 className="font-headline text-2xl">Invitation not found</h1>
          <p className="mt-2 text-sm text-on-surface-variant">Check the link, or ask the host to send it again.</p>
        </div>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-lp-background">
        <p className="text-sm text-on-surface-variant" role="status">Opening your invitation…</p>
      </main>
    );
  }

  const removed = Boolean(data.guest.details_removed_at);

  return (
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-xl px-4 py-10 sm:py-14">
        <header className="text-center">
          <p className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">You&apos;re invited</p>
          <h1 className="mt-3 font-headline text-4xl font-light leading-tight sm:text-5xl">{data.celebration.name}</h1>
          <p className="mt-3 text-on-surface-variant">
            Dear <span className="font-semibold text-on-surface">{data.guest.name}</span>
            {data.events.length > 1 ? `, you're invited to ${data.events.length} events.` : '.'}
          </p>
          {data.celebration.description && <p className="mt-2 text-sm text-on-surface-variant">{data.celebration.description}</p>}
        </header>

        {data.events.length > 0 && pageUrl && (
          <section className="mt-8 flex flex-col items-center rounded-3xl border border-white/50 bg-white/80 p-6 text-center shadow-sm" aria-label="Your entry code">
            <QRCodeSVG value={pageUrl} size={176} level="M" includeMargin />
            <p className="mt-3 text-sm font-semibold">Your entry code</p>
            <p className="text-xs text-on-surface-variant">
              Show this at the gate. The same code works at every event below
              {data.guest.party_size > 1 ? ` and admits ${data.guest.party_size} people` : ''}.
            </p>
          </section>
        )}

        <div className="mt-8 space-y-5">
          {data.events.length === 0 && (
            <p className="rounded-3xl bg-white/70 p-6 text-center text-sm text-on-surface-variant">
              The host hasn&apos;t added you to an event yet. Check back soon.
            </p>
          )}
          {data.events.map((event) => (
            <EventCard key={event.invitation_id} event={event} onChange={updateEvent} />
          ))}
        </div>

        {(data.aso_ebis ?? []).length > 0 && (
          <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="guest-aso-ebi">
            <h2 id="guest-aso-ebi" className="font-headline text-2xl">Aso-ebi</h2>
            <p className="mt-1 text-sm text-on-surface-variant">Order the fabric for the day.</p>
            <div className="mt-4 flex flex-wrap gap-2">
              {data.aso_ebis.map((aso) => (
                <Link key={aso.id} href={`/a/${aso.id}?guest=${guestId}`} className="inline-flex items-center gap-1 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white">
                  {aso.title}
                  <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_forward</span>
                </Link>
              ))}
            </div>
          </section>
        )}

        {data.gift_page && (
          <section className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm sm:p-6" aria-labelledby="guest-gifts">
            <h2 id="guest-gifts" className="font-headline text-2xl">{data.gift_page.title}</h2>
            <p className="mt-1 text-sm text-on-surface-variant">
              {data.gift_page.remembrance
                ? 'Make a contribution to the family, with a message.'
                : 'Send a gift or chip in towards the wishlist, with a message.'}
            </p>
            <Link href={`/g/${data.gift_page.id}?guest=${guestId}`} className="mt-4 inline-flex items-center gap-1 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white">
              {data.gift_page.remembrance ? 'Support the family' : 'Send a gift'}
              <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_forward</span>
            </Link>
          </section>
        )}

        <section className="mt-10 rounded-3xl border border-white/40 bg-white/70 p-5 text-sm shadow-sm sm:p-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-brand">Your details</p>
          <p className="mt-2 text-on-surface-variant">
            {removed
              ? 'You removed your details. The host keeps your name for the gate. If you have added anything since, you can remove that too. Gifts and aso-ebi orders can also be cleared from their own page. '
              : 'The host added your name and may have added your phone number so we can send your invitation. You can remove your details from every event at any time. '}
            Read our <Link href="/privacy" className="font-semibold text-brand">privacy policy</Link>.
          </p>
          <button
            type="button"
            onClick={removeDetails}
            disabled={removing}
            className="mt-3 rounded-full border border-outline-variant/40 px-4 py-2 text-sm font-semibold hover:border-brand/40 disabled:opacity-60"
          >
            {removing ? 'Removing…' : removed ? 'Remove again' : 'Remove my details'}
          </button>
          {removeError && <p className="mt-2 text-red-600" role="alert">{removeError}</p>}
        </section>

        <p className="mt-10 text-center text-xs text-on-surface-variant">
          Made with <Link href="/" className="font-semibold">bidden</Link>
        </p>
      </div>
    </main>
  );
}
