'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  eventService, authService, celebrationService, Event, AuthUser, resolveMediaUrl, canManageEvent, isEventOwner, ROLE_LABELS, formatNaira,
  type Attention, type AttentionItem, type ChecklistTab, type EventChecklist, type Celebration,
} from '@/lib/api';
import VerificationBanner from '@/components/VerificationBanner';
import AppTopBar from '@/components/bidden/AppTopBar';
import { Arrow } from '@/components/bidden/Editorial';
import '@/components/bidden/home.css';
import '@/components/bidden/guestpage.css';

const NEEDS_ICONS: Record<AttentionItem['kind'], string> = {
  countdown: 'event_upcoming',
  failed: 'error',
  unsent: 'send',
  unanswered: 'mark_chat_unread',
};

/** Link to the event page tab where the host deals with it. Checkout opens from the event home. */
const eventTabHref = (eventId: string, tab: ChecklistTab | string) => (
  tab === 'home' || tab === 'upgrade' ? `/events/${eventId}` : `/events/${eventId}?tab=${tab}`
);

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const parseDate = (date?: string) => {
  if (!date) return null;
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const startOfToday = () => {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return today;
};

const daysUntil = (date?: string) => {
  const parsed = parseDate(date);
  if (!parsed) return null;
  return Math.round((parsed.getTime() - startOfToday().getTime()) / 86_400_000);
};

const formatDay = (date?: string) => {
  const parsed = parseDate(date);
  if (!parsed) return 'Date to be set';
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }),
  }).format(parsed);
};

const greetingFor = (hour: number) => (hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening');

const eventImage = (event: Event) => resolveMediaUrl(event.background_image) || resolveMediaUrl(event.theme_hero_image);

/** Where a person goes when they open an event: ushers only check guests in. */
const eventHref = (event: Event) => (canManageEvent(event) ? `/events/${event.id}` : `/security/event/${event.id}`);

type Stage = { key: string; label: string; detail: string; done: boolean; fill: number };

/** The five stages of an event's life, built from its checklist. */
const buildStages = (c: EventChecklist): Stage[] => {
  const step = (key: string) => c.steps.find((s) => s.key === key);
  const replyShare = c.sent ? Math.min(c.replied / c.sent, 1) : 0;
  return [
    { key: 'design', label: 'Design', done: !!step('design')?.done, detail: step('design')?.done ? 'Card ready' : 'Not started', fill: 0 },
    { key: 'guests', label: 'Guests', done: c.guests > 0, detail: c.guests ? `${c.guests} added` : 'None yet', fill: 0 },
    { key: 'send', label: 'Send', done: !!step('send')?.done, detail: c.sent ? `${c.sent} sent` : 'Not sent', fill: c.guests ? c.sent / c.guests : 0 },
    { key: 'replies', label: 'Replies', done: c.sent > 0 && c.replied >= c.sent, detail: c.sent ? `${c.replied} of ${c.sent}` : 'After sending', fill: replyShare },
    { key: 'day', label: 'On the day', done: !!step('gate')?.done, detail: step('gate')?.done ? 'Gate ready' : 'Gate not set', fill: 0 },
  ];
};

/** One sentence and one button: the most useful thing to do next. */
const nextAction = (event: Event, c: EventChecklist) => {
  const unanswered = c.sent - c.replied;
  if (c.failed_messages > 0) {
    return { text: `${plural(c.failed_messages, 'message', 'messages')} failed to send.`, label: 'See guests', href: eventTabHref(event.id, 'guests') };
  }
  if (c.next_step) {
    return { text: `Next: ${c.next_step.title}.`, label: 'Continue', href: eventTabHref(event.id, c.next_step.tab) };
  }
  if (unanswered > 0) {
    return { text: `${plural(unanswered, 'guest hasn’t', 'guests haven’t')} replied yet.`, label: 'See replies', href: eventTabHref(event.id, 'reminders') };
  }
  return { text: 'Everything is ready for the day.', label: 'Open event', href: eventTabHref(event.id, 'home') };
};

export default function DashboardPage() {
  const router = useRouter();
  const [events, setEvents] = useState<Event[]>([]);
  const [attention, setAttention] = useState<Attention | null>(null);
  const [checklist, setChecklist] = useState<EventChecklist | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [eventSearch, setEventSearch] = useState('');
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const [newCelebrationOpen, setNewCelebrationOpen] = useState(false);
  const [newCelebrationName, setNewCelebrationName] = useState('');
  const [creatingCelebration, setCreatingCelebration] = useState(false);
  const [celebrationError, setCelebrationError] = useState('');

  useEffect(() => {
    Promise.all([authService.me(), eventService.getAll()])
      .then(([me, evs]) => {
        setUser(me);
        setEvents(evs);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
    // Loaded on its own so a slow checklist never holds up the event list.
    eventService.attention().then(setAttention).catch(console.error);
    celebrationService.list().then(setCelebrations).catch(console.error);
  }, []);

  const handleCreateCelebration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCelebrationName.trim()) return;
    setCreatingCelebration(true);
    setCelebrationError('');
    try {
      const celebration = await celebrationService.create(newCelebrationName.trim());
      router.push(`/celebrations/${celebration.id}`);
    } catch {
      setCelebrationError('Could not create the celebration. Try again.');
      setCreatingCelebration(false);
    }
  };

  // The soonest upcoming event the user runs leads the page.
  const nextUp = events
    .filter((e) => canManageEvent(e) && (daysUntil(e.date) ?? -1) >= 0)
    .sort((a, b) => a.date.localeCompare(b.date))[0];

  useEffect(() => {
    if (!nextUp) return;
    let live = true;
    eventService.checklist(nextUp.id).then((c) => { if (live) setChecklist(c); }).catch(console.error);
    return () => { live = false; };
  }, [nextUp?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this event and all its invitations?')) return;
    try {
      await eventService.delete(id);
      setEvents((prev) => prev.filter((e) => e.id !== id));
    } catch (err: unknown) {
      // An event with orders or gifts cannot be deleted; the server says why.
      alert((err as { response?: { data?: { detail?: string } } })?.response?.data?.detail || 'Could not delete this event. Please try again.');
    }
  };

  const displayName = user?.display_name || 'Organiser';
  const firstName = displayName.split(/\s+/)[0] || displayName;

  const now = new Date();
  const todayLabel = new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }).format(now);

  const needs = (attention?.items ?? []).filter((item) => item.kind !== 'countdown');
  const summaries = new Map((attention?.events ?? []).map((s) => [s.id, s]));

  const query = eventSearch.trim().toLowerCase();
  const matchesSearch = (e: Event) => !query
    || e.name.toLowerCase().includes(query)
    || (e.venue_name || '').toLowerCase().includes(query)
    || (e.celebration?.name.toLowerCase() ?? '').includes(query);
  // Events in a celebration the user can open show inside that celebration's card, not again in the list.
  const celebrationIds = new Set(celebrations.map((c) => c.id));
  const inCelebration = (e: Event) => Boolean(e.celebration && celebrationIds.has(e.celebration.id));
  const eventsByCelebration = new Map<string, Event[]>();
  events.forEach((e) => {
    if (e.celebration && inCelebration(e)) {
      eventsByCelebration.set(e.celebration.id, [...(eventsByCelebration.get(e.celebration.id) ?? []), e]);
    }
  });
  const visibleCelebrations = celebrations.filter((c) =>
    !query || c.name.toLowerCase().includes(query) || (eventsByCelebration.get(c.id) ?? []).some(matchesSearch),
  );
  const others = events
    .filter((e) => e.id !== nextUp?.id && !inCelebration(e))
    .filter(matchesSearch)
    .sort((a, b) => {
      // Upcoming soonest first, then past events newest first.
      const da = daysUntil(a.date) ?? 9999;
      const db = daysUntil(b.date) ?? 9999;
      if ((da >= 0) !== (db >= 0)) return da >= 0 ? -1 : 1;
      return da >= 0 ? da - db : db - da;
    });
  const upcomingCount = events.filter((e) => (daysUntil(e.date) ?? -1) >= 0).length;
  const pastCount = events.length - upcomingCount;
  const nextUpMatches = !query || (nextUp && (nextUp.name.toLowerCase().includes(query) || (nextUp.venue_name || '').toLowerCase().includes(query)));

  const stages = checklist ? buildStages(checklist) : null;
  const currentStage = stages?.findIndex((s) => !s.done) ?? -1;
  const action = nextUp && checklist ? nextAction(nextUp, checklist) : null;
  const daysToGo = nextUp ? daysUntil(nextUp.date) ?? 0 : 0;
  const nextImage = nextUp ? eventImage(nextUp) : null;

  return (
    <div className="ba-home min-h-screen">
      <AppTopBar
        user={user}
        current="home"
        events={loading ? undefined : events}
        search={(
          <label className="ba-search ba-top-search">
            <span className="material-symbols-outlined" aria-hidden="true">search</span>
            <input
              type="search"
              value={eventSearch}
              onChange={(e) => setEventSearch(e.target.value)}
              placeholder="Search your events"
              aria-label="Search events"
            />
          </label>
        )}
      />

      {user && !user.email_verified && <VerificationBanner />}

      <main className="ba-home-main">
        {/* ── Greeting ── */}
        <div className="ba-hello">
          <div>
            <p className="ba-kicker">{todayLabel}</p>
            <h1 className="ba-title">{greetingFor(now.getHours())}, <em>{firstName}.</em></h1>
          </div>
          <button type="button" onClick={() => router.push('/events/new')} className="ba-ghost">
            <span className="material-symbols-outlined" aria-hidden="true">add</span>
            New event
          </button>
        </div>

        <div className={`ba-lead${needs.length ? '' : ' ba-lead-solo'}`}>
          {/* ── Next up ── */}
          {loading ? (
            <div className="ba-next ba-next-skel" aria-hidden="true" />
          ) : nextUp && nextUpMatches ? (
            <article className="ba-next">
              {isEventOwner(nextUp) && (
                <button type="button" onClick={() => handleDelete(nextUp.id)} className="ba-next-del" aria-label={`Delete ${nextUp.name}`}>
                  <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                </button>
              )}
              <div className="ba-next-copy">
                <p className="ba-next-kicker">Next up</p>
                <h2 className="ba-next-title">
                  <Link href={`/events/${nextUp.id}`}>{nextUp.name}</Link>
                </h2>
                <p className="ba-next-meta">
                  <span>{formatDay(nextUp.date)}</span>
                  {nextUp.venue_name && <span>{nextUp.venue_name}</span>}
                </p>
                <p className="ba-count">
                  {daysToGo === 0 ? (
                    <b className="ba-count-word">Today</b>
                  ) : (
                    <>
                      <b>{daysToGo}</b>
                      <span>{daysToGo === 1 ? 'day to go' : 'days to go'}</span>
                    </>
                  )}
                </p>
              </div>

              <Link href={`/events/${nextUp.id}?tab=design`} className="ba-next-card" aria-label={`Open the design for ${nextUp.name}`}>
                {nextImage ? (
                  <img src={nextImage} alt="" />
                ) : (
                  <span className="ba-next-blank">
                    <span className="ba-kicker">Invitation</span>
                    <span>{nextUp.theme && nextUp.theme !== 'none' ? 'Theme chosen' : 'Not designed yet'}</span>
                  </span>
                )}
              </Link>

              <ol className="ba-journey" aria-label="Where this event is">
                {(stages ?? Array.from({ length: 5 }, (_, i) => ({ key: String(i), label: '', detail: '', done: false, fill: 0 }))).map((s, i) => (
                  <li
                    key={s.key}
                    className={`ba-stage${s.done ? ' is-done' : ''}${i === currentStage ? ' is-now' : ''}`}
                    style={{ ['--fill' as string]: `${Math.max(s.fill, i === currentStage ? 0.12 : 0) * 100}%` }}
                    aria-current={i === currentStage ? 'step' : undefined}
                  >
                    <strong>{s.label || '\u00a0'}</strong>
                    <small>{s.detail || '\u00a0'}</small>
                  </li>
                ))}
              </ol>

              <div className="ba-nextstep">
                <p>{action?.text ?? 'Checking what to do next…'}</p>
                {action && (
                  <Link href={action.href} className="fx-pill ba-pill-light">
                    {action.label}
                    <Arrow />
                  </Link>
                )}
              </div>
            </article>
          ) : (
            <article className="ba-next ba-next-empty">
              <div className="ba-next-copy">
                <p className="ba-next-kicker">{events.length ? 'Nothing coming up' : 'Your first event'}</p>
                <h2 className="ba-next-title">{events.length ? <>Plan the <em>next one</em></> : <>Start your <em>first event</em></>}</h2>
                <p className="ba-next-meta">
                  <span>Design the card, add guests and send invitations from one place.</span>
                </p>
                <button type="button" onClick={() => router.push('/events/new')} className="fx-pill ba-pill-light mt-8">
                  Create event
                  <Arrow />
                </button>
              </div>
            </article>
          )}

          {/* ── Needs you ── */}
          {needs.length > 0 && (
            <aside className="ba-card ba-needs" aria-labelledby="needs-title">
              <p className="ba-kicker">Needs you</p>
              <h2 id="needs-title" className="ba-needs-title">{plural(needs.length, 'thing', 'things')} waiting</h2>
              <ul>
                {needs.map((item) => (
                  <li key={`${item.event_id}-${item.kind}`}>
                    <Link href={eventTabHref(item.event_id, item.tab)} className="ba-need">
                      <span className={`ba-need-dot${item.kind === 'failed' ? ' is-warn' : ''}`} aria-hidden="true">
                        <span className="material-symbols-outlined">{NEEDS_ICONS[item.kind]}</span>
                      </span>
                      <span className="min-w-0">
                        <b>{item.text}</b>
                        <span>{item.event_name}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </aside>
          )}
        </div>

        {/* ── Celebrations: several events with one guest list ── */}
        <section className="ba-celebs" aria-labelledby="celebs-title">
          <div className="ba-list-hd">
            <div>
              <h2 id="celebs-title" className="ba-h2"><em>Celebrations</em></h2>
              <p className="ba-celebs-lead">A wedding with a trad, a church service and a reception? Group them: one guest list, one link per guest.</p>
            </div>
            {!newCelebrationOpen && (
              <button type="button" onClick={() => setNewCelebrationOpen(true)} className="ba-ghost">
                <span className="material-symbols-outlined" aria-hidden="true">add</span>
                New celebration
              </button>
            )}
          </div>

          {newCelebrationOpen && (
            <form onSubmit={handleCreateCelebration} className="ba-card ba-celeb-form">
              <label className="min-w-0 flex-1">
                <span className="ba-gp-lbl">Name your celebration</span>
                <input
                  autoFocus
                  value={newCelebrationName}
                  onChange={(e) => setNewCelebrationName(e.target.value)}
                  placeholder="e.g. Ada & Tolu's wedding"
                  maxLength={200}
                  className="ba-in"
                />
              </label>
              <div className="ba-celeb-form-acts">
                <button
                  type="button"
                  onClick={() => { setNewCelebrationOpen(false); setNewCelebrationName(''); setCelebrationError(''); }}
                  className="ba-ghost"
                >
                  Cancel
                </button>
                <button type="submit" disabled={creatingCelebration || !newCelebrationName.trim()} className="fx-pill">
                  {creatingCelebration ? 'Creating…' : 'Create'}
                </button>
              </div>
              {celebrationError && <p className="ba-celeb-err" role="alert">{celebrationError}</p>}
            </form>
          )}

          {visibleCelebrations.length === 0 && !newCelebrationOpen ? (
            <p className="ba-celebs-empty">
              {query ? 'No celebrations match your search.' : 'No celebrations yet. Your separate events still work on their own.'}
            </p>
          ) : (
            <div className="ba-celeb-grid">
              {visibleCelebrations.map((celebration) => {
                const celebrationEvents = (eventsByCelebration.get(celebration.id) ?? [])
                  .slice()
                  .sort((a, b) => a.date.localeCompare(b.date));
                const sharedRole = celebration.my_role && celebration.my_role !== 'owner' ? celebration.my_role : null;
                const manages = sharedRole !== 'usher';
                return (
                  <article key={celebration.id} className="ba-card ba-celeb">
                    <div className="ba-celeb-hd">
                      <div className="min-w-0">
                        <p className="ba-kicker !m-0">
                          {plural(celebration.events.length, 'event', 'events')} · {plural(celebration.guest_count, 'guest', 'guests')}
                        </p>
                        <h3 className="ba-celeb-name">{celebration.name}</h3>
                        {sharedRole && (
                          <p className="ba-celeb-role">
                            <span className="material-symbols-outlined" aria-hidden="true">group</span>
                            {ROLE_LABELS[sharedRole]} · {celebration.owner_name}&apos;s celebration
                          </p>
                        )}
                      </div>
                      {manages && (
                        <Link href={`/celebrations/${celebration.id}`} className="ba-icon-btn" aria-label={`Open ${celebration.name}`}>
                          <span className="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
                        </Link>
                      )}
                    </div>

                    <ul className="ba-celeb-events">
                      {celebrationEvents.length === 0 && (
                        <li className="ba-celeb-none">No events yet. Add them from the celebration page.</li>
                      )}
                      {celebrationEvents.map((event) => {
                        const days = daysUntil(event.date);
                        const past = days !== null && days < 0;
                        return (
                          <li key={event.id}>
                            <Link href={eventHref(event)}>
                              <span className="ba-celeb-dot" style={{ background: past ? 'var(--plum)' : 'var(--accent)' }} aria-hidden="true" />
                              <span className="min-w-0 flex-1">
                                <b>{event.name}</b>
                                <span>{formatDay(event.date)}</span>
                              </span>
                              <span className="ba-celeb-go">{canManageEvent(event) ? 'Manage' : 'Open gate'}</span>
                            </Link>
                          </li>
                        );
                      })}
                    </ul>

                    {manages && (
                      <Link href={`/celebrations/${celebration.id}`} className="ba-celeb-more">
                        Guest list &amp; team
                        <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                      </Link>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>

        {/* ── Other events ── */}
        {(others.length > 0 || query) && (
          <section className="ba-list" aria-labelledby="events-title">
            <div className="ba-list-hd">
              <h2 id="events-title" className="ba-h2">{nextUp ? <>Your other <em>events</em></> : <>Your <em>events</em></>}</h2>
              <p className="ba-kicker !m-0">{upcomingCount} upcoming · {pastCount} past</p>
            </div>

            {others.length === 0 ? (
              <div className="ba-list-empty">
                <p>No events match &ldquo;{eventSearch.trim()}&rdquo;.</p>
                <button type="button" className="fx-link" onClick={() => setEventSearch('')}>Clear search</button>
              </div>
            ) : (
              <ul>
                {others.map((event) => {
                  const days = daysUntil(event.date);
                  const past = days !== null && days < 0;
                  const summary = summaries.get(event.id);
                  const share = summary && summary.progress.total ? summary.progress.done / summary.progress.total : 0;
                  const image = eventImage(event);
                  const sharedRole = event.my_role && event.my_role !== 'owner' ? event.my_role : null;
                  const status = past
                    ? { label: 'Past', dot: 'var(--plum)' }
                    : days === 0 ? { label: 'Today', dot: 'var(--accent)' }
                      : summary?.next_step ? { label: 'In progress', dot: 'var(--rust)' }
                        : { label: 'Ready', dot: 'var(--accent)' };
                  return (
                    <li key={event.id} className="ba-row">
                      <span className="ba-row-img" aria-hidden="true">
                        {image ? <img src={image} alt="" /> : <span>{event.name.charAt(0)}</span>}
                      </span>
                      <div className="min-w-0">
                        <Link href={eventHref(event)} className="ba-row-name">{event.name}</Link>
                        <p className="ba-row-sub">
                          {formatDay(event.date)}
                          {event.venue_name ? ` · ${event.venue_name}` : ''}
                          {sharedRole ? ` · ${ROLE_LABELS[sharedRole]}${event.owner_name ? ` for ${event.owner_name}` : ''}` : ''}
                        </p>
                      </div>
                      <div className="ba-row-progress">
                        {summary ? (
                          <>
                            <span className="ba-bar" aria-hidden="true"><i style={{ width: `${share * 100}%` }} /></span>
                            <span className="ba-row-sub">
                              {past ? `${summary.progress.done} of ${summary.progress.total} steps done` : summary.next_step ? `Next: ${summary.next_step.title}` : 'All steps done'}
                            </span>
                          </>
                        ) : (
                          <span className="ba-row-sub">{canManageEvent(event) ? '' : 'Gate access'}</span>
                        )}
                      </div>
                      <span className="ba-tag ba-row-tag">
                        <span className="h-2 w-2 rounded-full" style={{ background: status.dot }} aria-hidden="true" />
                        {status.label}
                      </span>
                      <div className="ba-row-actions">
                        {isEventOwner(event) && (
                          <button type="button" onClick={() => handleDelete(event.id)} className="ba-row-del" aria-label={`Delete ${event.name}`}>
                            <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                          </button>
                        )}
                        <Link href={eventHref(event)} className="ba-icon-btn" aria-label={canManageEvent(event) ? `Manage ${event.name}` : `Open the gate for ${event.name}`}>
                          <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}

        {/* ── Bring another host: only for people who run an event, not gate-only ushers ── */}
        {events.some(canManageEvent) && Boolean(user?.referral_max_kobo) && (
          <aside className="ba-card ba-refer" aria-labelledby="refer-title">
            <span className="ba-need-dot" aria-hidden="true">
              <span className="material-symbols-outlined">redeem</span>
            </span>
            <div className="ba-refer-copy">
              <h2 id="refer-title">Know someone planning an event?</h2>
              <p>Share your link. When they pay for their first plan, you can earn up to {formatNaira(user!.referral_max_kobo)} in credit towards your own. Some plans don&apos;t count.</p>
            </div>
            <Link href="/settings#refer" className="ba-ghost">Get your link</Link>
          </aside>
        )}
      </main>

      {/* FAB */}
      <button
        type="button"
        onClick={() => router.push('/events/new')}
        aria-label="New event"
        className="ba-fab"
      >
        <span className="material-symbols-outlined" aria-hidden="true">add</span>
      </button>
    </div>
  );
}
