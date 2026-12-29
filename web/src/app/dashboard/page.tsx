'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { eventService, authService, invitationService, Event, InvitationStats, AuthUser, resolveMediaUrl, canManageEvent, isEventOwner, ROLE_LABELS, type Attention, type AttentionItem } from '@/lib/api';
import OrganizerWorkspaceHeader from '@/components/OrganizerWorkspaceHeader';
import OrganizerWorkspaceSidebar from '@/components/OrganizerWorkspaceSidebar';
import VerificationBanner from '@/components/VerificationBanner';
import Wordmark from '@/components/bidden/Wordmark';
import { Arrow } from '@/components/bidden/Editorial';

const ATTENTION_ICONS: Record<AttentionItem['kind'], string> = {
  countdown: 'event_upcoming',
  failed: 'error',
  unsent: 'send',
  unanswered: 'mark_chat_unread',
};

/** Link to the event page tab where the host deals with it. */
const eventTabHref = (eventId: string, tab: string) => (
  tab === 'home' ? `/events/${eventId}` : `/events/${eventId}?tab=${tab}`
);

const NAV_LINKS = [
  { icon: 'dashboard', label: 'Dashboard', href: '/dashboard', active: true },
  // { icon: 'group', label: 'Guest List', href: '#' },
  { icon: 'leaderboard', label: 'Analytics', href: '/analytics' },
];

const EVENT_GRADIENTS = [
  'from-brand-container/40 to-secondary-container/60',
  'from-secondary-container/40 to-tertiary-container/40',
  'from-tertiary-container/30 to-brand-container/30',
  'from-brand-container/30 to-tertiary-container/20',
];

type DashboardNotification = {
  id: string;
  icon: string;
  title: string;
  detail: string;
};

const getPlanLabel = (plan?: AuthUser['plan']) => (
  plan === 'pro' ? 'Pro Organizer' : 'Free Organizer'
);

const EVENT_DATE_FORMATTER = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
});

const formatThemeLabel = (theme?: string) => {
  if (!theme || theme === 'none') return 'Unstyled';
  return theme
    .split(/[_-]/g)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
};

const formatEventDate = (date?: string) => {
  if (!date) return 'Date TBD';
  const parsed = new Date(`${date}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return date;
  return EVENT_DATE_FORMATTER.format(parsed);
};

const getEventStatus = (date?: string) => {
  if (!date) {
    return {
      label: 'Draft',
      icon: 'edit_square',
      badgeClass: 'bg-white/85 text-on-surface',
      dotClass: 'bg-outline',
    };
  }

  const eventDate = new Date(`${date}T00:00:00`);
  if (Number.isNaN(eventDate.getTime())) {
    return {
      label: 'Scheduled',
      icon: 'event',
      badgeClass: 'bg-white/85 text-on-surface',
      dotClass: 'bg-outline',
    };
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  if (eventDate.getTime() === today.getTime()) {
    return {
      label: 'Today',
      icon: 'bolt',
      badgeClass: 'bg-white/90 text-brand',
      dotClass: 'bg-brand',
    };
  }

  if (eventDate > today) {
    return {
      label: 'Upcoming',
      icon: 'north_east',
      badgeClass: 'bg-white/85 text-on-surface',
      dotClass: 'bg-brand',
    };
  }

  return {
    label: 'Past',
    icon: 'history',
    badgeClass: 'bg-white/85 text-on-surface',
    dotClass: 'bg-tertiary',
  };
};

const getEventCategoryLabel = (event: Event) => {
  if (event.background_image) return 'Custom Template';
  if (event.theme && event.theme !== 'none') return `${formatThemeLabel(event.theme)} Theme`;
  if (event.has_security_pin) return 'Protected Event';
  return 'Event Draft';
};

const getEventDetailLine = (event: Event) => {
  if (event.background_image) {
    return { icon: 'photo', text: 'Template uploaded and ready for guest rendering' };
  }

  if (event.theme && event.theme !== 'none') {
    return { icon: 'palette', text: `${formatThemeLabel(event.theme)} styling is active` };
  }

  return { icon: 'auto_fix_high', text: 'Ready for design, guest import, and QR setup' };
};

const getEventPills = (event: Event) => {
  const pills = [
    event.has_security_pin ? 'Security On' : 'Security Open',
    event.whatsapp_message_template ? 'WhatsApp Ready' : 'Share Template Default',
  ];

  if (event.background_image) {
    pills.unshift('Template Ready');
  } else if (event.theme && event.theme !== 'none') {
    pills.unshift(`${formatThemeLabel(event.theme)} Theme`);
  } else {
    pills.unshift('No Template Yet');
  }

  return pills;
};

export default function DashboardPage() {
  const router = useRouter();
  const [events, setEvents] = useState<Event[]>([]);
  const [stats, setStats] = useState<InvitationStats | null>(null);
  const [attention, setAttention] = useState<Attention | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [eventSearch, setEventSearch] = useState('');
  const notificationPanelRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    Promise.all([
      authService.me(),
      eventService.getAll(),
      invitationService.getStats(),
    ])
      .then(([me, evs, st]) => {
        setUser(me);
        setEvents(evs);
        setStats(st);
      })
      .catch(console.error)
      .finally(() => setLoading(false));
    // Loaded on its own so a slow checklist never holds up the event list.
    eventService.attention().then(setAttention).catch(console.error);
  }, []);

  useEffect(() => {
    if (!notificationsOpen) return;

    const handlePointerDown = (event: MouseEvent) => {
      if (!notificationPanelRef.current?.contains(event.target as Node)) {
        setNotificationsOpen(false);
      }
    };

    document.addEventListener('mousedown', handlePointerDown);
    return () => document.removeEventListener('mousedown', handlePointerDown);
  }, [notificationsOpen]);

  const handleLogout = async () => {
    await authService.logout();
    router.push('/login');
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this event and all its invitations?')) return;
    await eventService.delete(id);
    setEvents(prev => prev.filter(e => e.id !== id));
  };

  const displayName = user?.display_name || 'Organizer';
  const firstName = displayName.split(/\s+/)[0] || displayName;
  const avatarInitial = user?.avatar_initial || displayName.charAt(0).toUpperCase() || 'O';
  const planLabel = getPlanLabel(user?.plan);
  const workspaceBrandName = user?.brand_name?.trim() || '';
  const workspaceIdentityName = workspaceBrandName || displayName;
  const workspaceIdentityMeta = workspaceBrandName
    ? `${displayName} · ${planLabel}`
    : planLabel;
  const workspaceBrandLogoUrl = resolveMediaUrl(user?.brand_logo_url);

  const notifications: DashboardNotification[] = loading ? [] : [
    events.length === 0
      ? {
        id: 'first-event',
        icon: 'celebration',
        title: 'Create your first event',
        detail: 'Set up an event to start inviting guests and tracking check-ins.',
      }
      : {
        id: 'active-events',
        icon: 'event_note',
        title: `${events.length} active event${events.length === 1 ? '' : 's'}`,
        detail: 'Open an event to manage templates, guests, and check-in access.',
      },
    (stats?.pending ?? 0) > 0
      ? {
        id: 'pending-guests',
        icon: 'schedule',
        title: `${stats?.pending ?? 0} guest${stats?.pending === 1 ? '' : 's'} pending`,
        detail: 'Keep monitoring arrivals or share reminder links with guests.',
      }
      : {
        id: 'all-clear',
        icon: 'task_alt',
        title: 'No pending arrivals',
        detail: 'Everyone is checked in or you have not added any guests yet.',
      },
    (stats?.checked_in ?? 0) > 0
      ? {
        id: 'check-in-rate',
        icon: 'how_to_reg',
        title: `${stats?.checked_in ?? 0} guest${stats?.checked_in === 1 ? '' : 's'} checked in`,
        detail: `Current check-in rate is ${Math.round(stats?.check_in_rate ?? 0)}%.`,
      }
      : {
        id: 'share-invites',
        icon: 'share',
        title: 'Share your invites',
        detail: 'Guests can only access their QR codes after you send the invitation links.',
      },
  ];

  const normalizedSearch = eventSearch.trim().toLowerCase();
  const filteredEvents = normalizedSearch
    ? events.filter((event) => {
        const name = event.name?.toLowerCase() ?? '';
        const theme = formatThemeLabel(event.theme).toLowerCase();
        return name.includes(normalizedSearch) || theme.includes(normalizedSearch);
      })
    : events;

  return (
    <div className="bg-lp-background font-body text-on-surface min-h-screen">
      <OrganizerWorkspaceSidebar
        identityName={workspaceIdentityName}
        identityMeta={workspaceIdentityMeta}
        avatarInitial={avatarInitial}
        brandLogoUrl={workspaceBrandLogoUrl}
        navLinks={NAV_LINKS}
        primaryAction={(
          <button onClick={() => router.push('/events/new')} className="fx-pill">
            New event
            <Arrow />
          </button>
        )}
        secondaryActions={[
          { icon: 'settings', label: 'Settings', href: '/settings' },
          { icon: 'help', label: 'Support', href: '/support' },
          { icon: 'logout', label: 'Log out', onClick: handleLogout },
        ]}
      />

      {/* ── Main ── */}
      <main className="ml-0 lg:ml-64 min-h-screen relative z-10">
        <OrganizerWorkspaceHeader navLinks={NAV_LINKS}>
          <div className="px-4 sm:px-6 lg:px-12 py-4 lg:h-20 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center justify-between lg:hidden">
              <Link href="/" aria-label="bidden home" className="inline-flex">
                <Wordmark clipId="wm-dashboard-mobile" className="h-6 w-auto text-[#2b1c24]" />
              </Link>
              <div className="flex items-center gap-2">
                <button onClick={() => router.push('/events/new')} className="fx-pill ba-pill-sm">
                  New event
                </button>
                <Link href="/settings" className="ba-icon-btn" aria-label="Settings">
                  <span className="material-symbols-outlined" aria-hidden="true">settings</span>
                </Link>
                <Link href="/support" className="ba-icon-btn hidden sm:inline-grid" aria-label="Support">
                  <span className="material-symbols-outlined" aria-hidden="true">support_agent</span>
                </Link>
                <button onClick={handleLogout} className="ba-icon-btn" aria-label="Log out">
                  <span className="material-symbols-outlined" aria-hidden="true">logout</span>
                </button>
              </div>
            </div>

            <div className="ba-search w-full lg:w-96">
              <span className="material-symbols-outlined" aria-hidden="true">search</span>
              <input
                type="search"
                value={eventSearch}
                onChange={(event) => setEventSearch(event.target.value)}
                placeholder="Search events by name or theme"
                aria-label="Search events"
              />
            </div>

            <div className="hidden lg:flex items-center gap-4">
              <div className="relative" ref={notificationPanelRef}>
                <button
                  onClick={() => setNotificationsOpen((open) => !open)}
                  className="ba-icon-btn relative"
                  aria-label="Notifications"
                  aria-expanded={notificationsOpen}
                >
                  <span className="material-symbols-outlined">notifications</span>
                  {notifications.length > 0 && (
                    <span className="absolute top-2 right-2 w-2 h-2 rounded-full bg-[#006b5f]" />
                  )}
                </button>

                {notificationsOpen && (
                  <div className="ba-card absolute right-0 top-full mt-3 w-80 overflow-hidden">
                    <div className="px-5 py-4 border-b border-outline-variant/10 flex items-center justify-between">
                      <div>
                        <p className="text-sm font-semibold text-on-surface">Notifications</p>
                        <p className="text-xs text-on-surface-variant">Latest organizer updates</p>
                      </div>
                      <span className="text-xs font-semibold text-brand">{notifications.length}</span>
                    </div>
                    <div className="max-h-96 overflow-y-auto">
                      {notifications.map((notification) => (
                        <div key={notification.id} className="px-5 py-4 border-b border-outline-variant/10 last:border-b-0">
                          <div className="flex gap-3">
                            <div className="w-9 h-9 rounded-2xl bg-brand-container/30 text-brand flex items-center justify-center shrink-0">
                              <span className="material-symbols-outlined text-base">{notification.icon}</span>
                            </div>
                            <div>
                              <p className="text-sm font-medium text-on-surface">{notification.title}</p>
                              <p className="text-xs text-on-surface-variant leading-relaxed mt-1">{notification.detail}</p>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              <Link href="/settings" className="ba-icon-btn" aria-label="Settings">
                <span className="material-symbols-outlined" aria-hidden="true">settings</span>
              </Link>
            </div>
          </div>
        </OrganizerWorkspaceHeader>

        {user && !user.email_verified && <VerificationBanner />}

        <section className="px-4 sm:px-6 lg:px-12 py-8 lg:py-10 max-w-7xl mx-auto pb-24">
          {/* Greeting */}
          <div className="mb-10 lg:mb-12">
            <p className="fx-lbl">Dashboard</p>
            <h1 className="ba-title">
              Welcome back, <em>{firstName}.</em>
            </h1>
            <p className="ba-sub">Here is what needs doing across your events.</p>
          </div>

          {/* Needs attention */}
          {events.length > 0 && (
            <div className="ba-card mb-12 lg:mb-16 p-5 sm:p-7">
              <h2 className="ba-kicker">Needs attention</h2>
              {!attention ? (
                <div className="mt-4 space-y-2">
                  {[0, 1].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-surface-container" />)}
                </div>
              ) : attention.items.length === 0 ? (
                <p className="mt-3 text-sm text-on-surface-variant">Nothing needs you right now. Upcoming events will show what to do here.</p>
              ) : (
                <ul className="mt-4 grid gap-2 md:grid-cols-2">
                  {attention.items.map((item) => (
                    <li key={`${item.event_id}-${item.kind}`}>
                      <Link
                        href={eventTabHref(item.event_id, item.tab)}
                        className={`flex items-center gap-3 rounded-2xl px-4 py-3 transition-colors ${
                          item.kind === 'failed'
                            ? 'bg-secondary-container/40 text-on-secondary-container hover:bg-secondary-container/60'
                            : 'bg-surface-container/70 text-on-surface hover:bg-surface-container-high'
                        }`}
                      >
                        <span className="material-symbols-outlined text-[20px] text-[#006b5f]" aria-hidden="true">{ATTENTION_ICONS[item.kind]}</span>
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium">{item.text}</span>
                          {item.kind !== 'countdown' && (
                            <span className="block truncate text-xs text-on-surface-variant">{item.event_name}</span>
                          )}
                        </span>
                        <span className="material-symbols-outlined text-base text-on-surface-variant" aria-hidden="true">chevron_right</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="space-y-12 lg:space-y-14">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <div>
                <h2 className="ba-h2">My <em>events</em></h2>
                <p className="ba-sub">Design, manage and monitor each event from one place.</p>
              </div>
              <button onClick={() => router.push('/events/new')} className="fx-link self-start sm:self-auto">
                New event
                <Arrow />
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 lg:gap-8">
              <div className="ba-new group">
                <span className="ba-new-plus" aria-hidden="true">+</span>
                <h3 className="ba-card-title">Design a new event</h3>
                <p className="ba-sub max-w-xs">Begin a new celebration and step straight into the design studio.</p>
                <button onClick={() => router.push('/events/new')} className="fx-pill mt-7">
                  Create event
                  <Arrow />
                </button>
              </div>

              {loading && Array.from({ length: 2 }).map((_, index) => (
                <div
                  key={`event-skeleton-${index}`}
                  className="rounded-[2rem] overflow-hidden bg-surface-container-lowest border border-outline-variant/10 shadow-[0_12px_40px_rgba(47,51,54,0.04)] min-h-[420px] animate-pulse"
                >
                  <div className="h-64 bg-surface-container" />
                  <div className="p-8 space-y-4">
                    <div className="h-3 w-24 rounded-full bg-surface-container-high" />
                    <div className="h-8 w-2/3 rounded-full bg-surface-container-high" />
                    <div className="h-4 w-5/6 rounded-full bg-surface-container-high" />
                    <div className="h-4 w-2/3 rounded-full bg-surface-container-high" />
                  </div>
                </div>
              ))}

              {!loading && events.length === 0 && (
                <div className="md:col-span-1 xl:col-span-2 rounded-[2rem] border border-dashed border-outline-variant/20 bg-white/55 backdrop-blur-xl min-h-[420px] p-10 sm:p-12 flex flex-col justify-center">
                  <p className="text-[10px] uppercase tracking-[0.2em] font-bold text-brand mb-4">First Event</p>
                  <h4 className="font-headline text-3xl text-on-surface mb-3">Your dashboard is ready for its first celebration.</h4>
                  <p className="text-sm text-on-surface-variant max-w-lg leading-relaxed">
                    Create an event to start designing invitations, importing guests, and unlocking QR check-in for the day itself.
                  </p>
                </div>
              )}

              {!loading && events.length > 0 && filteredEvents.length === 0 && (
                <div className="md:col-span-1 xl:col-span-2 rounded-[2rem] border border-dashed border-outline-variant/20 bg-white/55 backdrop-blur-xl min-h-[420px] p-10 sm:p-12 flex flex-col items-center justify-center text-center">
                  <span className="material-symbols-outlined text-4xl text-outline-variant mb-4" aria-hidden="true">search_off</span>
                  <h4 className="font-headline text-2xl text-on-surface mb-2">No events match &quot;{eventSearch.trim()}&quot;</h4>
                  <p className="text-sm text-on-surface-variant max-w-md">
                    Try a different name or theme, or clear the search to see all events.
                  </p>
                  <button
                    type="button"
                    onClick={() => setEventSearch('')}
                    className="mt-5 px-5 py-2.5 bg-surface-container rounded-full text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors"
                  >
                    Clear search
                  </button>
                </div>
              )}

              {!loading && filteredEvents.map((event, idx) => {
                const status = getEventStatus(event.date);
                const detailLine = getEventDetailLine(event);
                const eventPills = getEventPills(event);
                const summary = attention?.events.find((item) => item.id === event.id);
                // Ushers only check guests in, so their events open the gate.
                const eventHref = canManageEvent(event) ? `/events/${event.id}` : `/security/event/${event.id}`;
                const sharedRole = event.my_role && event.my_role !== 'owner' ? event.my_role : null;
                const imageUrl = resolveMediaUrl(event.background_image);

                return (
                  <article
                    key={event.id}
                    className="ba-card ba-event group relative overflow-hidden flex flex-col min-h-[420px]"
                  >
                    <div className="h-40 overflow-hidden relative bg-surface-container">
                      {imageUrl ? (
                        <>
                          <img
                            src={imageUrl}
                            alt={`${event.name} template preview`}
                            className="w-full h-full object-cover transition-transform duration-700 group-hover:scale-110"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-on-lp-background/25 via-on-lp-background/5 to-transparent" />
                        </>
                      ) : (
                        <div className={`w-full h-full bg-gradient-to-br ${EVENT_GRADIENTS[idx % EVENT_GRADIENTS.length]}`} />
                      )}

                      <span className="ba-tag absolute top-4 left-4">{getEventCategoryLabel(event)}</span>

                      <span className="ba-tag absolute top-4 right-4">
                        <span className={`w-2 h-2 rounded-full ${status.dotClass}`} aria-hidden="true" />
                        {status.label}
                      </span>
                    </div>

                    <div className="p-6 sm:p-8 flex-1 flex flex-col">
                      <div className="flex justify-between items-start gap-4 mb-4">
                        <div className="min-w-0">
                          <p className="ba-kicker">{formatEventDate(event.date)}</p>
                          <h3 className="ba-card-title line-clamp-2">{event.name}</h3>
                          {sharedRole && (
                            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-1 text-[11px] font-semibold text-brand">
                              <span className="material-symbols-outlined text-sm" aria-hidden="true">group</span>
                              {ROLE_LABELS[sharedRole]}
                              {event.owner_name ? ` · ${event.owner_name}'s event` : ''}
                            </p>
                          )}
                        </div>
                        <button
                          onClick={() => router.push(eventHref)}
                          aria-label={`Open ${event.name}`}
                          className="ba-icon-btn shrink-0"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">arrow_outward</span>
                        </button>
                      </div>

                      <div className="space-y-2 text-on-surface-variant text-sm mb-5">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-base">{status.icon}</span>
                          <span>{status.label === 'Past' ? 'Event completed' : `Scheduled for ${formatEventDate(event.date)}`}</span>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-base">{detailLine.icon}</span>
                          <span className="line-clamp-1">{detailLine.text}</span>
                        </div>
                      </div>

                      {/* <p className="text-sm text-on-surface-variant leading-relaxed line-clamp-3">
                        {event.description || 'Guest management, invitation design, and check-in flow are ready to customize from this event studio.'}
                      </p> */}

                      {summary && summary.days_to_go >= 0 && (
                        <div className="mb-5">
                          <div className="flex items-center justify-between gap-3 text-xs">
                            <span className="font-semibold text-on-surface">
                              {summary.next_step ? `Next: ${summary.next_step.title}` : 'Ready'}
                            </span>
                            <span className="shrink-0 text-on-surface-variant">{summary.progress.done} of {summary.progress.total}</span>
                          </div>
                          <div className="mt-2 h-1.5 w-full rounded-full bg-surface-container" aria-hidden="true">
                            <div
                              className="h-full rounded-full bg-[#006b5f]"
                              style={{ width: `${summary.progress.total ? (summary.progress.done / summary.progress.total) * 100 : 0}%` }}
                            />
                          </div>
                        </div>
                      )}

                      <div className="mt-auto pt-6 border-t border-outline-variant/10">
                        <div className="flex flex-wrap gap-2">
                          {eventPills.map((pill) => (
                            <span
                              key={`${event.id}-${pill}`}
                              className="ba-tag ba-tag-quiet"
                            >
                              {pill}
                            </span>
                          ))}
                        </div>

                        <div className="mt-5 flex items-center justify-between gap-4">
                          {isEventOwner(event) ? (
                            <button
                              onClick={() => handleDelete(event.id)}
                              className="fx-link opacity-60 hover:opacity-100 hover:text-[#a8432b]"
                            >
                              Delete
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            onClick={() => router.push(eventHref)}
                            className="fx-link"
                          >
                            {canManageEvent(event) ? 'Manage event' : 'Open gate'}
                            <Arrow />
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

          </div>
        </section>
      </main>

      {/* FAB */}
      <button
        onClick={() => router.push('/events/new')}
        aria-label="New event"
        className="lg:hidden fixed bottom-6 right-4 sm:bottom-8 sm:right-8 bg-[#2b1c24] text-[#fff3e6] w-14 h-14 rounded-full flex items-center justify-center shadow-[0_18px_36px_-14px_rgb(43_28_36/0.6)] active:scale-95 transition-transform z-50"
      >
        <span className="material-symbols-outlined" aria-hidden="true">add</span>
      </button>
    </div>
  );
}
