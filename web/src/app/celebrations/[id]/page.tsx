'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import {
  celebrationService,
  eventService,
  canManageCelebration,
  ROLE_DESCRIPTIONS,
  ROLE_LABELS,
  type Celebration,
  type CelebrationGuest,
  type Event,
  type EventTeam,
  type MemberRole,
} from '@/lib/api';
import AsoEbiList from '@/components/AsoEbiList';
import GiftPageCard from '@/components/GiftPageCard';
import GuestConsentDialog from '@/components/GuestConsentDialog';
import { greetingName } from '@/lib/greeting';

// Theme names for the guest page theme choice (kept here so the theme code isn't loaded).
const THEME_NAMES: Record<string, string> = {
  wedding: 'Wedding', trad: 'Traditional Engagement', birthday: 'Birthday', owambe: 'Owambe',
  naming: 'Naming Ceremony', thanksgiving: 'Thanksgiving Service', remembrance: 'Celebration of Life',
};

const formatDate = (iso: string): string =>
  new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

const errorText = (err: unknown, fallback: string): string => {
  if (isAxiosError(err)) {
    const data = err.response?.data as Record<string, unknown> | undefined;
    if (typeof data?.detail === 'string') return data.detail;
    const first = data && Object.values(data).find((value) => Array.isArray(value) && typeof value[0] === 'string');
    if (Array.isArray(first)) return first[0] as string;
  }
  return fallback;
};

const guestLink = (guestId: string): string =>
  typeof window === 'undefined' ? `/c/${guestId}` : `${window.location.origin}/c/${guestId}`;

const whatsappHref = (guest: CelebrationGuest, celebration: Celebration): string => {
  const eventNames = celebration.events.filter((e) => guest.events[e.id]).map((e) => e.name);
  const text =
    `Hi ${greetingName(guest.name) || 'there'}, you're invited to ${celebration.name}` +
    (eventNames.length ? ` (${eventNames.join(', ')})` : '') +
    `. Your invitation, RSVP and entry QR code: ${guestLink(guest.id)}`;
  const digits = guest.phone_number.replace(/\D/g, '');
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};

const RSVP_BADGE: Record<string, { label: string; className: string }> = {
  yes: { label: 'Coming', className: 'text-brand' },
  no: { label: 'Not coming', className: 'text-tertiary' },
};

export default function CelebrationPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [celebration, setCelebration] = useState<Celebration | null>(null);
  const [guests, setGuests] = useState<CelebrationGuest[]>([]);
  const [team, setTeam] = useState<EventTeam | null>(null);
  const [myEvents, setMyEvents] = useState<Event[]>([]);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string; upgradeEventId?: string } | null>(null);

  const [consentAction, setConsentAction] = useState<(() => void) | null>(null);
  const [savingConsent, setSavingConsent] = useState(false);
  const [consentError, setConsentError] = useState('');

  const [newGuest, setNewGuest] = useState({ name: '', phone_number: '', party_size: 1 });
  const [newGuestEvents, setNewGuestEvents] = useState<string[] | null>(null);
  const [addingGuest, setAddingGuest] = useState(false);
  const [busyGuest, setBusyGuest] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; name: string; phone_number: string; party_size: number } | null>(null);
  const [guestSearch, setGuestSearch] = useState('');
  const [addEventId, setAddEventId] = useState('');
  const [inviteRole, setInviteRole] = useState<MemberRole>('co_host');
  const [inviteLabel, setInviteLabel] = useState('');
  const [copied, setCopied] = useState<string | null>(null);

  const isOwner = celebration?.my_role === 'owner';
  const canManage = canManageCelebration(celebration);

  const refresh = useCallback(async () => {
    const found = await celebrationService.get(id);
    setCelebration(found);
    if (canManageCelebration(found)) {
      const [guestList, teamData] = await Promise.all([celebrationService.guests(id), celebrationService.team(id)]);
      setGuests(guestList);
      setTeam(teamData);
    }
    return found;
  }, [id]);

  useEffect(() => {
    refresh()
      .then((found) => {
        if (found.my_role === 'owner') eventService.getAll().then(setMyEvents).catch(() => setMyEvents([]));
      })
      .catch(() => setLoadError('This celebration could not be found, or you are not on its team.'));
  }, [refresh]);

  const events = useMemo(() => celebration?.events ?? [], [celebration]);
  const tickedForNew = newGuestEvents ?? events.map((e) => e.id);
  const addableEvents = myEvents.filter((e) => !e.celebration && e.my_role === 'owner');
  const linkedCount = (eventId: string) => guests.filter((g) => g.events[eventId]).length;

  const totals = useMemo(() => ({
    guests: guests.length,
    rsvpYes: events.reduce((sum, e) => sum + (e.rsvp_yes ?? 0), 0),
    arrived: events.reduce((sum, e) => sum + (e.arrived ?? 0), 0),
  }), [events, guests.length]);

  const visibleGuests = guestSearch.trim()
    ? guests.filter((g) => `${g.name} ${g.phone_number}`.toLowerCase().includes(guestSearch.trim().toLowerCase()))
    : guests;

  const showError = (err: unknown, fallback: string) => {
    const data = isAxiosError(err) ? (err.response?.data as { code?: string; event_id?: string } | undefined) : undefined;
    setNotice({
      kind: 'error',
      text: errorText(err, fallback),
      upgradeEventId: data?.code === 'guest_limit_reached' ? data.event_id : undefined,
    });
  };

  // NDPA: the host confirms once for the whole celebration before guests go in.
  const withConsent = (run: () => void) => {
    if (celebration?.guest_consent_at) {
      run();
      return;
    }
    setConsentError('');
    setConsentAction(() => run);
  };

  const confirmConsent = async () => {
    if (!consentAction) return;
    setSavingConsent(true);
    try {
      const { guest_consent_at } = await celebrationService.giveGuestConsent(id);
      setCelebration((current) => (current ? { ...current, guest_consent_at } : current));
      const run = consentAction;
      setConsentAction(null);
      run();
    } catch {
      setConsentError('Could not save that. Please try again.');
    } finally {
      setSavingConsent(false);
    }
  };

  const reloadAfterGuestChange = async () => {
    const [found, guestList] = await Promise.all([celebrationService.get(id), celebrationService.guests(id)]);
    setCelebration(found);
    setGuests(guestList);
  };

  const handleAddGuest = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGuest.name.trim()) return;
    withConsent(async () => {
      setAddingGuest(true);
      setNotice(null);
      try {
        await celebrationService.addGuest(id, { ...newGuest, events: tickedForNew });
        setNewGuest({ name: '', phone_number: '', party_size: 1 });
        await reloadAfterGuestChange();
      } catch (err) {
        showError(err, 'Could not add the guest.');
      } finally {
        setAddingGuest(false);
      }
    });
  };

  const toggleGuestEvent = (guest: CelebrationGuest, eventId: string) => {
    const ticked = Object.keys(guest.events);
    const next = ticked.includes(eventId) ? ticked.filter((x) => x !== eventId) : [...ticked, eventId];
    const run = async () => {
      setBusyGuest(guest.id);
      setNotice(null);
      try {
        const updated = await celebrationService.updateGuest(id, guest.id, { events: next });
        setGuests((current) => current.map((g) => (g.id === guest.id ? updated : g)));
        setCelebration(await celebrationService.get(id));
      } catch (err) {
        showError(err, 'Could not update the guest.');
      } finally {
        setBusyGuest(null);
      }
    };
    if (next.length > ticked.length) withConsent(run);
    else run();
  };

  const saveEdit = async () => {
    if (!editing) return;
    setBusyGuest(editing.id);
    setNotice(null);
    try {
      const updated = await celebrationService.updateGuest(id, editing.id, {
        name: editing.name,
        phone_number: editing.phone_number,
        party_size: editing.party_size,
      });
      setGuests((current) => current.map((g) => (g.id === updated.id ? updated : g)));
      setEditing(null);
    } catch (err) {
      showError(err, 'Could not save the guest.');
    } finally {
      setBusyGuest(null);
    }
  };

  const removeGuest = async (guest: CelebrationGuest) => {
    if (!confirm(`Remove ${guest.name} from every event in this celebration?`)) return;
    setBusyGuest(guest.id);
    setNotice(null);
    try {
      await celebrationService.removeGuest(id, guest.id);
      await reloadAfterGuestChange();
    } catch (err) {
      showError(err, 'Could not remove the guest.');
    } finally {
      setBusyGuest(null);
    }
  };

  const importFrom = async (eventId: string) => {
    setNotice(null);
    try {
      const result = await celebrationService.importGuests(id, eventId);
      await reloadAfterGuestChange();
      setNotice({
        kind: 'ok',
        text: `Added ${result.created} guest${result.created === 1 ? '' : 's'} to the list${
          result.linked ? ` and matched ${result.linked} already on it` : ''
        }.`,
      });
    } catch (err) {
      showError(err, 'Could not bring those guests in.');
    }
  };

  const setLookEvent = async (eventId: string) => {
    setNotice(null);
    try {
      setCelebration(await celebrationService.update(id, { look_event: eventId || null }));
    } catch (err) {
      showError(err, 'Could not change the guest page theme.');
    }
  };

  const addEvent = async () => {
    if (!addEventId) return;
    setNotice(null);
    try {
      setCelebration(await celebrationService.addEvent(id, addEventId));
      setMyEvents((current) => current.map((e) => (e.id === addEventId ? { ...e, celebration: { id, name: celebration?.name ?? '' } } : e)));
      setAddEventId('');
    } catch (err) {
      showError(err, 'Could not add that event.');
    }
  };

  const removeEvent = async (eventId: string, name: string) => {
    if (!confirm(`Take ${name} out of this celebration? It keeps its guests as its own list.`)) return;
    setNotice(null);
    try {
      setCelebration(await celebrationService.removeEvent(id, eventId));
      setGuests(await celebrationService.guests(id));
      setMyEvents((current) => current.map((e) => (e.id === eventId ? { ...e, celebration: null } : e)));
    } catch (err) {
      showError(err, 'Could not remove that event.');
    }
  };

  const deleteCelebration = async () => {
    if (!celebration) return;
    if (!confirm(`Delete ${celebration.name}? Its events and their guests stay, as separate events.`)) return;
    try {
      await celebrationService.remove(id);
      router.push('/dashboard');
    } catch (err) {
      showError(err, 'Could not delete the celebration.');
    }
  };

  const copy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied((current) => (current === key ? null : current)), 2000);
    } catch {
      window.prompt('Copy this link', text);
    }
  };

  const createInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setNotice(null);
    try {
      await celebrationService.createInvite(id, inviteRole, inviteLabel);
      setInviteLabel('');
      setTeam(await celebrationService.team(id));
    } catch (err) {
      showError(err, 'Could not create the invite link.');
    }
  };

  if (loadError) {
    return (
      <main className="min-h-screen bg-lp-background flex items-center justify-center px-4">
        <div className="max-w-md text-center">
          <p className="text-on-surface">{loadError}</p>
          <Link href="/dashboard" className="mt-4 inline-block text-sm font-semibold text-brand">Back to dashboard</Link>
        </div>
      </main>
    );
  }

  if (!celebration) {
    return (
      <main className="min-h-screen bg-lp-background flex items-center justify-center">
        <p className="text-sm text-on-surface-variant" role="status">Loading celebration…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-lp-background font-body text-on-surface">
      <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 lg:px-10 lg:py-12 pb-24">
        <Link href="/dashboard" className="inline-flex items-center gap-1 text-sm text-on-surface-variant hover:text-brand">
          <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
          Dashboard
        </Link>

        {/* Header */}
        <header className="mt-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-tertiary">Celebration</p>
            <h1 className="mt-1 font-headline text-3xl font-light tracking-tight sm:text-4xl">{celebration.name}</h1>
            {celebration.my_role !== 'owner' && celebration.my_role && (
              <p className="mt-2 text-sm text-on-surface-variant">
                {ROLE_LABELS[celebration.my_role]} · {celebration.owner_name}&apos;s celebration
              </p>
            )}
          </div>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Guests', totals.guests],
              ['RSVP yes', totals.rsvpYes],
              ['Arrived', totals.arrived],
            ].map(([label, value]) => (
              <div key={label as string} className="rounded-2xl bg-white/70 px-4 py-3 border border-white/50">
                <dt className="text-[11px] font-bold uppercase tracking-widest text-on-surface-variant">{label}</dt>
                <dd className="font-headline text-2xl">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        {notice && (
          <div
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`mt-6 flex flex-wrap items-center gap-3 rounded-2xl px-4 py-3 text-sm ${
              notice.kind === 'error' ? 'bg-red-50 text-red-700' : 'bg-brand/10 text-brand'
            }`}
          >
            <span className="flex-1">{notice.text}</span>
            {notice.upgradeEventId && (
              <Link href={`/events/${notice.upgradeEventId}?tab=upgrade`} className="font-semibold underline">Upgrade that event</Link>
            )}
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss" className="material-symbols-outlined text-base">close</button>
          </div>
        )}

        {/* Events */}
        <section className="mt-10" aria-labelledby="celebration-events">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <h2 id="celebration-events" className="font-headline text-2xl">Events</h2>
            {isOwner && (
              <Link
                href={`/events/new?celebration=${celebration.id}`}
                className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline underline-offset-4"
              >
                <span className="material-symbols-outlined text-base" aria-hidden="true">add</span>
                New event in this celebration
              </Link>
            )}
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {events.length === 0 && (
              <p className="rounded-3xl border border-dashed border-outline-variant/30 bg-white/50 px-5 py-6 text-sm text-on-surface-variant md:col-span-2 lg:col-span-3">
                No events yet. Create one, or add an event you already have.
              </p>
            )}
            {events.map((event) => {
              const unlinked = (event.invited ?? 0) - linkedCount(event.id);
              return (
                <article key={event.id} className="rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm">
                  <p className="text-[11px] font-bold uppercase tracking-[0.2em] text-tertiary">{formatDate(event.date)}</p>
                  <h3 className="mt-1 font-headline text-xl">{event.name}</h3>
                  {event.venue_name && <p className="text-sm text-on-surface-variant">{event.venue_name}</p>}
                  <dl className="mt-4 grid grid-cols-3 gap-2 text-center text-xs">
                    <div><dt className="text-on-surface-variant">Invited</dt><dd className="text-lg font-semibold">{event.invited ?? 0}</dd></div>
                    <div><dt className="text-on-surface-variant">RSVP yes</dt><dd className="text-lg font-semibold">{event.rsvp_yes ?? 0}</dd></div>
                    <div><dt className="text-on-surface-variant">Arrived</dt><dd className="text-lg font-semibold">{event.arrived ?? 0}</dd></div>
                  </dl>
                  {canManage && unlinked > 0 && (
                    <button
                      type="button"
                      onClick={() => importFrom(event.id)}
                      className="mt-4 w-full rounded-full bg-surface-container px-4 py-2 text-xs font-semibold text-on-surface hover:bg-surface-container-high"
                    >
                      Put its {unlinked} guest{unlinked === 1 ? '' : 's'} on the shared list
                    </button>
                  )}
                  <div className="mt-4 flex items-center justify-between">
                    {isOwner ? (
                      <button
                        type="button"
                        onClick={() => removeEvent(event.id, event.name)}
                        className="text-xs font-semibold text-on-surface-variant hover:text-tertiary"
                      >
                        Take out
                      </button>
                    ) : <span />}
                    <Link href={`/events/${event.id}`} className="inline-flex items-center gap-1 text-sm font-bold text-brand">
                      Manage
                      <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_forward</span>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>

          {canManage && events.length > 1 && (
            <div className="mt-6 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm">
              <label htmlFor="celebration-look" className="text-sm font-semibold text-on-surface">Guest page theme</label>
              <p className="mt-1 text-sm text-on-surface-variant">
                Each guest gets one page with a tab for every event they&apos;re invited to. Choose which event&apos;s theme
                and card dress that page.
              </p>
              <select
                id="celebration-look"
                value={celebration.look_event ?? ''}
                onChange={(e) => setLookEvent(e.target.value)}
                className="mt-3 w-full rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm sm:w-auto"
              >
                <option value="">The first event with a theme</option>
                {events.map((event) => (
                  <option key={event.id} value={event.id}>
                    {event.name}{event.theme ? ` · ${THEME_NAMES[event.theme] ?? event.theme}` : ' · no theme yet'}
                  </option>
                ))}
              </select>
            </div>
          )}

          {isOwner && addableEvents.length > 0 && (
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
              <label htmlFor="add-existing-event" className="text-sm text-on-surface-variant">Add an event you already have:</label>
              <select
                id="add-existing-event"
                value={addEventId}
                onChange={(e) => setAddEventId(e.target.value)}
                className="rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm"
              >
                <option value="">Choose an event</option>
                {addableEvents.map((event) => (
                  <option key={event.id} value={event.id}>{event.name} · {formatDate(event.date)}</option>
                ))}
              </select>
              <button
                type="button"
                onClick={addEvent}
                disabled={!addEventId}
                className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white disabled:opacity-50"
              >
                Add
              </button>
            </div>
          )}
        </section>

        {/* Guest list */}
        {canManage && (
          <section className="mt-12" aria-labelledby="celebration-guests">
            <div className="flex flex-col gap-1">
              <h2 id="celebration-guests" className="font-headline text-2xl">Guest list</h2>
              <p className="text-sm text-on-surface-variant">
                One list for every event. Tick the events each guest is invited to. Each guest gets one link with all their
                events, their RSVPs and one QR code that works at every gate.
              </p>
            </div>

            {events.length === 0 ? (
              <p className="mt-4 text-sm text-on-surface-variant">Add an event first, then add guests.</p>
            ) : (
              <>
                <form onSubmit={handleAddGuest} className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm">
                  <div className="grid gap-3 sm:grid-cols-[2fr_2fr_1fr_auto] sm:items-end">
                    <label className="text-sm">
                      <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Name</span>
                      <input
                        value={newGuest.name}
                        onChange={(e) => setNewGuest({ ...newGuest, name: e.target.value })}
                        placeholder="Bisi Adeyemi"
                        maxLength={200}
                        className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 outline-none focus:border-brand/50"
                      />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Phone (optional)</span>
                      <input
                        value={newGuest.phone_number}
                        onChange={(e) => setNewGuest({ ...newGuest, phone_number: e.target.value })}
                        placeholder="0803 123 4567"
                        inputMode="tel"
                        className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 outline-none focus:border-brand/50"
                      />
                    </label>
                    <label className="text-sm">
                      <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Admits</span>
                      <input
                        type="number"
                        min={1}
                        max={20}
                        value={newGuest.party_size}
                        onChange={(e) => setNewGuest({ ...newGuest, party_size: Math.max(1, Number(e.target.value) || 1) })}
                        className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 outline-none focus:border-brand/50"
                      />
                    </label>
                    <button
                      type="submit"
                      disabled={addingGuest || !newGuest.name.trim()}
                      className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                    >
                      {addingGuest ? 'Adding…' : 'Add guest'}
                    </button>
                  </div>
                  <fieldset className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                    <legend className="sr-only">Invite to</legend>
                    <span className="text-on-surface-variant">Invite to:</span>
                    {events.map((event) => (
                      <label key={event.id} className="inline-flex items-center gap-2">
                        <input
                          type="checkbox"
                          checked={tickedForNew.includes(event.id)}
                          onChange={() => setNewGuestEvents(
                            tickedForNew.includes(event.id)
                              ? tickedForNew.filter((x) => x !== event.id)
                              : [...tickedForNew, event.id],
                          )}
                          className="h-4 w-4 accent-brand"
                        />
                        {event.name}
                      </label>
                    ))}
                  </fieldset>
                </form>

                {guests.length > 8 && (
                  <input
                    type="search"
                    value={guestSearch}
                    onChange={(e) => setGuestSearch(e.target.value)}
                    placeholder="Search guests"
                    aria-label="Search guests"
                    className="mt-5 w-full rounded-full border border-outline-variant/30 bg-white px-4 py-2.5 text-sm sm:w-80"
                  />
                )}

                <div className="mt-5 overflow-x-auto rounded-3xl border border-white/50 bg-white/80 shadow-sm">
                  <table className="ba-stack w-full text-sm md:min-w-[640px]">
                    <thead>
                      <tr className="border-b border-outline-variant/10 text-left text-[11px] uppercase tracking-widest text-on-surface-variant">
                        <th scope="col" className="px-4 py-3 font-semibold">Guest</th>
                        {events.map((event) => (
                          <th key={event.id} scope="col" className="px-3 py-3 text-center font-semibold">{event.name}</th>
                        ))}
                        <th scope="col" className="px-4 py-3 text-right font-semibold">Link</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleGuests.length === 0 && (
                        <tr>
                          <td colSpan={events.length + 2} className="px-4 py-6 text-center text-on-surface-variant">
                            {guests.length === 0 ? 'No guests yet.' : 'No guests match your search.'}
                          </td>
                        </tr>
                      )}
                      {visibleGuests.map((guest) => {
                        const isEditing = editing?.id === guest.id;
                        return (
                          <tr key={guest.id} className="border-b border-outline-variant/10 last:border-b-0 align-top">
                            <td className="px-4 py-3">
                              {isEditing && editing ? (
                                <div className="flex flex-col gap-2">
                                  <input
                                    value={editing.name}
                                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                                    aria-label="Name"
                                    className="rounded-xl border border-outline-variant/30 px-3 py-1.5"
                                  />
                                  <input
                                    value={editing.phone_number}
                                    onChange={(e) => setEditing({ ...editing, phone_number: e.target.value })}
                                    aria-label="Phone"
                                    placeholder="Phone"
                                    disabled={Boolean(guest.details_removed_at)}
                                    className="rounded-xl border border-outline-variant/30 px-3 py-1.5 disabled:opacity-50"
                                  />
                                  <input
                                    type="number"
                                    min={1}
                                    max={20}
                                    value={editing.party_size}
                                    onChange={(e) => setEditing({ ...editing, party_size: Math.max(1, Number(e.target.value) || 1) })}
                                    aria-label="Admits"
                                    className="w-24 rounded-xl border border-outline-variant/30 px-3 py-1.5"
                                  />
                                  <div className="flex gap-2">
                                    <button type="button" onClick={saveEdit} disabled={busyGuest === guest.id} className="rounded-full bg-brand px-4 py-1.5 text-xs font-semibold text-white">Save</button>
                                    <button type="button" onClick={() => setEditing(null)} className="rounded-full px-3 py-1.5 text-xs">Cancel</button>
                                  </div>
                                </div>
                              ) : (
                                <>
                                  <p className="font-medium">{guest.name}</p>
                                  <p className="text-xs text-on-surface-variant">
                                    {guest.phone_number || 'No phone'}
                                    {guest.party_size > 1 ? ` · admits ${guest.party_size}` : ''}
                                  </p>
                                  {guest.details_removed_at && (
                                    <span className="mt-1 inline-flex rounded-full bg-surface-container px-2 py-0.5 text-[11px] font-semibold text-on-surface-variant">
                                      Removed their details
                                    </span>
                                  )}
                                  <div className="mt-1 flex gap-3 text-xs">
                                    <button
                                      type="button"
                                      onClick={() => setEditing({ id: guest.id, name: guest.name, phone_number: guest.phone_number, party_size: guest.party_size })}
                                      className="text-on-surface-variant hover:text-brand"
                                    >
                                      Edit
                                    </button>
                                    <button type="button" onClick={() => removeGuest(guest)} className="text-on-surface-variant hover:text-tertiary">
                                      Remove
                                    </button>
                                  </div>
                                </>
                              )}
                            </td>
                            {events.map((event) => {
                              const entry = guest.events[event.id];
                              const badge = entry?.rsvp ? RSVP_BADGE[entry.rsvp] : null;
                              return (
                                <td key={event.id} className="is-pick px-3 py-3 text-center">
                                  <label>
                                    <input
                                      type="checkbox"
                                      checked={Boolean(entry)}
                                      disabled={busyGuest === guest.id}
                                      onChange={() => toggleGuestEvent(guest, event.id)}
                                      aria-label={`${guest.name} invited to ${event.name}`}
                                      className="h-4 w-4 accent-brand"
                                    />
                                    <span className="ba-stack-lbl" aria-hidden="true">{event.name}</span>
                                  </label>
                                  {entry && entry.arrived_count > 0 ? (
                                    <p className="mt-1 text-[11px] font-semibold text-brand">Arrived</p>
                                  ) : badge ? (
                                    <p className={`mt-1 text-[11px] font-semibold ${badge.className}`}>{badge.label}</p>
                                  ) : null}
                                </td>
                              );
                            })}
                            <td className="is-acts px-4 py-3 text-right">
                              <div className="flex flex-col items-end gap-1 text-xs">
                                <button
                                  type="button"
                                  onClick={() => copy(guest.id, guestLink(guest.id))}
                                  className="font-semibold text-brand"
                                >
                                  {copied === guest.id ? 'Copied' : 'Copy link'}
                                </button>
                                {guest.phone_number && Object.keys(guest.events).length > 0 && (
                                  <a href={whatsappHref(guest, celebration)} target="_blank" rel="noreferrer" className="font-semibold text-brand">
                                    WhatsApp
                                  </a>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        )}

        {canManage && <AsoEbiList target={{ celebration: id }} />}

        {canManage && <GiftPageCard target={{ celebration: id }} />}

        {/* Team */}
        {canManage && team && (
          <section className="mt-12" aria-labelledby="celebration-team">
            <h2 id="celebration-team" className="font-headline text-2xl">Team</h2>
            <p className="text-sm text-on-surface-variant">People here can help with every event in the celebration.</p>

            <ul className="mt-4 divide-y divide-outline-variant/10 rounded-3xl border border-white/50 bg-white/80">
              <li className="flex items-center justify-between px-5 py-3 text-sm">
                <span>{team.owner.name} <span className="text-on-surface-variant">· {team.owner.email}</span></span>
                <span className="font-semibold">Owner</span>
              </li>
              {team.members.map((member) => (
                <li key={member.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3 text-sm">
                  <span>{member.name} <span className="text-on-surface-variant">· {member.email}</span></span>
                  <span className="flex items-center gap-3">
                    {team.can_manage_team ? (
                      <select
                        value={member.role}
                        aria-label={`Role for ${member.name}`}
                        onChange={async (e) => {
                          await celebrationService.changeRole(id, member.id, e.target.value as MemberRole);
                          setTeam(await celebrationService.team(id));
                        }}
                        className="rounded-full border border-outline-variant/30 bg-white px-3 py-1 text-sm"
                      >
                        {(['co_host', 'planner', 'usher'] as MemberRole[]).map((role) => (
                          <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                        ))}
                      </select>
                    ) : (
                      <span className="font-semibold">{ROLE_LABELS[member.role]}</span>
                    )}
                    {team.can_manage_team && (
                      <button
                        type="button"
                        onClick={async () => {
                          if (!confirm(`Remove ${member.name} from the celebration team?`)) return;
                          await celebrationService.removeMember(id, member.id);
                          setTeam(await celebrationService.team(id));
                        }}
                        className="text-xs text-on-surface-variant hover:text-tertiary"
                      >
                        Remove
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>

            {team.can_manage_team && (
              <>
                <form onSubmit={createInvite} className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-end">
                  <label className="text-sm">
                    <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Role</span>
                    <select
                      value={inviteRole}
                      onChange={(e) => setInviteRole(e.target.value as MemberRole)}
                      className="rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm"
                    >
                      {(['co_host', 'planner', 'usher'] as MemberRole[]).map((role) => (
                        <option key={role} value={role}>{ROLE_LABELS[role]}</option>
                      ))}
                    </select>
                  </label>
                  <label className="flex-1 text-sm">
                    <span className="mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Who it&apos;s for (optional)</span>
                    <input
                      value={inviteLabel}
                      onChange={(e) => setInviteLabel(e.target.value)}
                      placeholder="Aunty Bisi"
                      maxLength={100}
                      className="w-full rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm"
                    />
                  </label>
                  <button type="submit" className="rounded-full bg-brand px-5 py-2 text-sm font-semibold text-white">Create invite link</button>
                </form>
                <p className="mt-2 text-xs text-on-surface-variant">{ROLE_DESCRIPTIONS[inviteRole]}</p>

                {team.invites.length > 0 && (
                  <ul className="mt-4 space-y-2">
                    {team.invites.map((invite) => (
                      <li key={invite.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-surface-container-low px-4 py-2 text-sm">
                        <span>
                          {ROLE_LABELS[invite.role]}{invite.label ? ` · ${invite.label}` : ''}
                          <span className="ml-2 text-xs text-on-surface-variant">unused link</span>
                        </span>
                        <span className="flex gap-3 text-xs font-semibold">
                          <button type="button" onClick={() => copy(invite.id, invite.url)} className="text-brand">
                            {copied === invite.id ? 'Copied' : 'Copy link'}
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              await celebrationService.revokeInvite(id, invite.id);
                              setTeam(await celebrationService.team(id));
                            }}
                            className="text-on-surface-variant hover:text-tertiary"
                          >
                            Cancel
                          </button>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </section>
        )}

        {isOwner && (
          <div className="mt-16 border-t border-outline-variant/10 pt-6">
            <button type="button" onClick={deleteCelebration} className="text-sm font-semibold text-on-surface-variant hover:text-tertiary">
              Delete celebration
            </button>
            <p className="mt-1 text-xs text-on-surface-variant">Its events and their guests stay, as separate events.</p>
          </div>
        )}
      </div>

      <GuestConsentDialog
        noun="celebration"
        open={consentAction !== null}
        busy={savingConsent}
        error={consentError}
        onCancel={() => setConsentAction(null)}
        onConfirm={confirmConsent}
      />
    </main>
  );
}
