'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { eventService, authService, invitationService, celebrationService, Event, InvitationStats, AuthUser, resolveMediaUrl, canManageEvent, isEventOwner, ROLE_LABELS, type Attention, type AttentionItem, type Celebration } from '@/lib/api';
import OrganizerWorkspaceHeader from '@/components/OrganizerWorkspaceHeader';
import OrganizerWorkspaceSidebar from '@/components/OrganizerWorkspaceSidebar';
import VerificationBanner from '@/components/VerificationBanner';
import Wordmark from '@/components/bidden/Wordmark';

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
  { icon: 'work', label: 'Planner', href: '/planner' },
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
  const [celebrations, setCelebrations] = useState<Celebration[]>([]);
  const [newCelebrationOpen, setNewCelebrationOpen] = useState(false);
  const [newCelebrationName, setNewCelebrationName] = useState('');
  const [creatingCelebration, setCreatingCelebration] = useState(false);
  const [celebrationError, setCelebrationError] = useState('');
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
  const matchesSearch = (event: Event) => {
    if (!normalizedSearch) return true;
    const name = event.name?.toLowerCase() ?? '';
    const theme = formatThemeLabel(event.theme).toLowerCase();
    const celebrationName = event.celebration?.name.toLowerCase() ?? '';
    return name.includes(normalizedSearch) || theme.includes(normalizedSearch) || celebrationName.includes(normalizedSearch);
  };
  // Events in a celebration the user can open show inside that celebration's card, not again below.
  const celebrationIds = new Set(celebrations.map((celebration) => celebration.id));
  const eventsByCelebration = new Map<string, Event[]>();
  events.forEach((event) => {
    if (event.celebration && celebrationIds.has(event.celebration.id)) {
      eventsByCelebration.set(event.celebration.id, [...(eventsByCelebration.get(event.celebration.id) ?? []), event]);
    }
  });
  const visibleCelebrations = celebrations.filter((celebration) =>
    !normalizedSearch
    || celebration.name.toLowerCase().includes(normalizedSearch)
    || (eventsByCelebration.get(celebration.id) ?? []).some(matchesSearch),
  );
  const filteredEvents = events.filter(
    (event) => !(event.celebration && celebrationIds.has(event.celebration.id)) && matchesSearch(event),
  );

  return (
    <div className="bg-lp-background font-body text-on-surface min-h-screen">
      {/* Aurora background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-0 left-0 w-[600px] h-[600px] rounded-full bg-brand/10 blur-[150px]" />
        <div className="absolute bottom-0 right-0 w-[600px] h-[600px] rounded-full bg-tertiary/10 blur-[150px]" />
      </div>

      <OrganizerWorkspaceSidebar
        identityName={workspaceIdentityName}
        identityMeta={workspaceIdentityMeta}
        avatarInitial={avatarInitial}
        brandLogoUrl={workspaceBrandLogoUrl}
        navLinks={NAV_LINKS}
        primaryAction={(
          <button
            onClick={() => router.push('/events/new')}
            className="w-full bg-brand text-white py-3 rounded-full font-medium shadow-lg shadow-brand/20 hover:scale-[1.02] active:scale-[0.98] transition-all text-sm disabled:opacity-40 disabled:cursor-not-allowed disabled:scale-100"
          >
            + New Event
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
              <Link href="/" className="inline-flex shrink-0 mr-3 text-on-lp-background" aria-label="bidden, home">
                <Wordmark clipId="bwm-dashboard" className="h-5 w-auto" />
              </Link>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => router.push('/events/new')}
                  className="px-4 py-2 rounded-full bg-brand text-white text-xs font-semibold shadow-lg shadow-brand/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  New Event
                </button>
                <Link
                  href="/settings"
                  className="p-2 rounded-full bg-surface-container-low text-on-surface-variant"
                  aria-label="Settings"
                >
                  <span className="material-symbols-outlined text-base">settings</span>
                </Link>
                <Link
                  href="/support"
                  className="p-2 rounded-full bg-surface-container-low text-on-surface-variant"
                  aria-label="Support"
                >
                  <span className="material-symbols-outlined text-base">support_agent</span>
                </Link>
                {workspaceBrandLogoUrl ? (
                  <img
                    src={workspaceBrandLogoUrl}
                    alt={`${workspaceIdentityName} logo`}
                    className="w-9 h-9 rounded-2xl object-cover border border-white/60 bg-white"
                  />
                ) : (
                  <div className="w-9 h-9 rounded-full bg-brand text-white flex items-center justify-center text-sm font-bold">
                    {avatarInitial}
                  </div>
                )}
                <button
                  onClick={handleLogout}
                  className="p-2 rounded-full bg-surface-container-low text-on-surface-variant"
                  aria-label="Log out"
                >
                  <span className="material-symbols-outlined text-base">logout</span>
                </button>
              </div>
            </div>

            <div className="flex items-center gap-3 bg-surface-container-low px-4 py-2 rounded-full w-full lg:w-96 border border-outline-variant/10 focus-within:border-brand/40 focus-within:ring-2 focus-within:ring-brand/20 transition">
              <span className="material-symbols-outlined text-on-surface-variant text-sm" aria-hidden="true">search</span>
              <input
                type="search"
                value={eventSearch}
                onChange={(event) => setEventSearch(event.target.value)}
                placeholder="Search events by name or theme"
                aria-label="Search events"
                className="w-full bg-transparent text-sm text-on-surface placeholder:text-on-surface-variant/60 outline-none"
              />
            </div>

            <div className="hidden lg:flex items-center gap-4">
              <div className="relative" ref={notificationPanelRef}>
                <button
                  onClick={() => setNotificationsOpen((open) => !open)}
                  className="relative p-2 text-on-surface-variant hover:text-brand transition-colors"
                  aria-label="Notifications"
                  aria-expanded={notificationsOpen}
                >
                  <span className="material-symbols-outlined">notifications</span>
                  {notifications.length > 0 && (
                    <span className="absolute top-2 right-2 w-2 h-2 bg-tertiary rounded-full" />
                  )}
                </button>

                {notificationsOpen && (
                  <div className="absolute right-0 top-full mt-3 w-80 rounded-3xl border border-white/60 bg-white/90 backdrop-blur-xl shadow-2xl overflow-hidden">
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

              <div className="h-8 w-px bg-outline-variant/20" />
              <div className="flex items-center gap-3 rounded-full bg-white/70 px-2 py-2 border border-white/50">
                {workspaceBrandLogoUrl ? (
                  <img
                    src={workspaceBrandLogoUrl}
                    alt={`${workspaceIdentityName} logo`}
                    className="w-10 h-10 rounded-2xl object-cover border border-white/60 bg-white"
                  />
                ) : (
                  <div className="w-10 h-10 rounded-full bg-brand text-white flex items-center justify-center text-sm font-bold">
                    {avatarInitial}
                  </div>
                )}
                <div className="pr-2">
                  <p className="text-sm font-medium text-on-surface leading-tight">{workspaceIdentityName}</p>
                  <p className="text-[10px] uppercase tracking-widest text-on-surface-variant">{workspaceIdentityMeta}</p>
                </div>
              </div>
            </div>
          </div>
        </OrganizerWorkspaceHeader>

        {user && !user.email_verified && <VerificationBanner />}

        <section className="px-4 sm:px-6 lg:px-12 py-8 lg:py-10 max-w-7xl mx-auto pb-24">
          {/* Greeting */}
          <div className="mb-10 lg:mb-12">
            <h2 className="font-headline text-3xl sm:text-4xl font-light tracking-tight text-on-surface mb-2">
              Welcome back, <span className="italic font-normal">{firstName}.</span>
            </h2>
            <p className="text-sm sm:text-base text-on-surface-variant">Here is what needs doing across your events.</p>
          </div>

          {/* Needs attention */}
          {events.length > 0 && (
            <div className="mb-12 lg:mb-16 rounded-3xl border border-white/40 bg-white/70 p-5 shadow-sm backdrop-blur-xl sm:p-6">
              <h3 className="text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Needs attention</h3>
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
                        <span className="material-symbols-outlined text-[20px] text-brand" aria-hidden="true">{ATTENTION_ICONS[item.kind]}</span>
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

          {/* Celebrations: several events with one guest list */}
          <div className="mb-12 lg:mb-16">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 mb-6">
              <div>
                <h3 className="font-headline text-2xl sm:text-3xl font-normal text-on-surface">Celebrations</h3>
                <p className="text-sm text-on-surface-variant mt-2">
                  A wedding with a trad, a church service and a reception? Group them: one guest list, one link per guest.
                </p>
              </div>
              {!newCelebrationOpen && (
                <button
                  type="button"
                  onClick={() => setNewCelebrationOpen(true)}
                  className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline underline-offset-4"
                >
                  <span className="material-symbols-outlined text-base" aria-hidden="true">add</span>
                  New celebration
                </button>
              )}
            </div>

            {newCelebrationOpen && (
              <form
                onSubmit={handleCreateCelebration}
                className="mb-6 flex flex-col gap-3 rounded-3xl border border-white/40 bg-white/70 p-5 backdrop-blur-xl sm:flex-row sm:items-end"
              >
                <label className="flex-1 text-sm">
                  <span className="mb-1.5 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant">Name your celebration</span>
                  <input
                    autoFocus
                    value={newCelebrationName}
                    onChange={(e) => setNewCelebrationName(e.target.value)}
                    placeholder="e.g. Ada & Tolu's wedding"
                    maxLength={200}
                    className="w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-3 text-sm outline-none focus:border-brand/50 focus:ring-2 focus:ring-brand/20"
                  />
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => { setNewCelebrationOpen(false); setNewCelebrationName(''); setCelebrationError(''); }}
                    className="rounded-full px-5 py-3 text-sm font-medium text-on-surface-variant hover:bg-surface-container"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingCelebration || !newCelebrationName.trim()}
                    className="rounded-full bg-brand px-6 py-3 text-sm font-semibold text-white disabled:opacity-50"
                  >
                    {creatingCelebration ? 'Creating…' : 'Create'}
                  </button>
                </div>
                {celebrationError && <p className="text-sm text-red-600 sm:basis-full" role="alert">{celebrationError}</p>}
              </form>
            )}

            {visibleCelebrations.length === 0 && !newCelebrationOpen ? (
              <p className="rounded-3xl border border-dashed border-outline-variant/30 bg-white/50 px-5 py-4 text-sm text-on-surface-variant">
                {normalizedSearch ? 'No celebrations match your search.' : 'No celebrations yet. Your separate events still work on their own.'}
              </p>
            ) : (
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
                {visibleCelebrations.map((celebration) => {
                  const celebrationEvents = (eventsByCelebration.get(celebration.id) ?? [])
                    .slice()
                    .sort((a, b) => a.date.localeCompare(b.date));
                  const sharedRole = celebration.my_role && celebration.my_role !== 'owner' ? celebration.my_role : null;
                  const manages = sharedRole !== 'usher';
                  return (
                    <article key={celebration.id} className="rounded-[2rem] border border-white/50 bg-white/80 p-6 shadow-[0_12px_40px_rgba(47,51,54,0.05)] backdrop-blur-xl sm:p-8">
                      <div className="flex items-start justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-tertiary mb-1">
                            {celebration.events.length} event{celebration.events.length === 1 ? '' : 's'} · {celebration.guest_count} guest{celebration.guest_count === 1 ? '' : 's'}
                          </p>
                          <h4 className="font-headline text-2xl text-on-surface line-clamp-2">{celebration.name}</h4>
                          {sharedRole && (
                            <p className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-2.5 py-1 text-[11px] font-semibold text-brand">
                              <span className="material-symbols-outlined text-sm" aria-hidden="true">group</span>
                              {ROLE_LABELS[sharedRole]} · {celebration.owner_name}&apos;s celebration
                            </p>
                          )}
                        </div>
                        {manages && (
                          <Link
                            href={`/celebrations/${celebration.id}`}
                            aria-label={`Open ${celebration.name}`}
                            className="w-10 h-10 shrink-0 rounded-full border border-outline-variant/20 bg-white/75 text-on-surface-variant flex items-center justify-center transition-colors hover:text-brand hover:border-brand/20"
                          >
                            <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_outward</span>
                          </Link>
                        )}
                      </div>

                      <ul className="mt-5 divide-y divide-outline-variant/10 rounded-2xl bg-surface-container-low/60">
                        {celebrationEvents.length === 0 && (
                          <li className="px-4 py-3 text-sm text-on-surface-variant">No events yet. Add them from the celebration page.</li>
                        )}
                        {celebrationEvents.map((event) => {
                          const href = canManageEvent(event) ? `/events/${event.id}` : `/security/event/${event.id}`;
                          const status = getEventStatus(event.date);
                          return (
                            <li key={event.id}>
                              <Link href={href} className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-surface-container">
                                <span className={`h-2 w-2 shrink-0 rounded-full ${status.dotClass}`} aria-hidden="true" />
                                <span className="min-w-0 flex-1">
                                  <span className="block truncate text-sm font-medium text-on-surface">{event.name}</span>
                                  <span className="block text-xs text-on-surface-variant">{formatEventDate(event.date)}</span>
                                </span>
                                <span className="text-xs font-semibold text-brand">{canManageEvent(event) ? 'Manage' : 'Open gate'}</span>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>

                      {manages && (
                        <div className="mt-5 flex justify-end">
                          <Link
                            href={`/celebrations/${celebration.id}`}
                            className="inline-flex items-center gap-2 text-sm font-bold text-brand"
                          >
                            Guest list &amp; team
                            <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_forward</span>
                          </Link>
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-12 lg:space-y-14">
            <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
              <div>
                <h3 className="font-headline text-2xl sm:text-3xl font-normal text-on-surface">My Events</h3>
                <p className="text-sm text-on-surface-variant mt-2">
                  Design, manage, and monitor each event from a single editorial-style workspace.
                </p>
              </div>
              <button
                onClick={() => router.push('/events/new')}
                className="inline-flex items-center gap-2 text-sm font-medium text-brand hover:underline underline-offset-4 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                <span className="material-symbols-outlined text-base">add</span>
                New Event
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6 lg:gap-8">
              <div className="group relative overflow-hidden rounded-[2rem] p-[1px] bg-gradient-to-br from-brand-container via-tertiary-container to-secondary-container shadow-xl min-h-[420px] flex flex-col">
                <div className="bg-white/90 backdrop-blur-md rounded-[calc(2rem-1px)] flex-1 flex flex-col items-center justify-center text-center p-10 sm:p-12">
                  <div className="w-20 h-20 rounded-full bg-brand/10 flex items-center justify-center mb-6 transition-colors group-hover:bg-brand/20">
                    <span className="material-symbols-outlined text-4xl text-brand">add</span>
                  </div>
                  <h4 className="font-headline text-2xl mb-2 text-on-surface">Design New Event</h4>
                  <p className="text-on-surface-variant text-sm leading-relaxed max-w-xs mb-8">
                    Begin a new celebration and step straight into the design studio.
                  </p>
                  <button
                    onClick={() => router.push('/events/new')}
                    className="bg-brand text-white px-10 py-3 rounded-full font-semibold shadow-md transition-all hover:bg-brand-dim disabled:opacity-40 disabled:cursor-not-allowed"
                  >
                    Create Event
                  </button>
                </div>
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

              {!loading && events.length > 0 && filteredEvents.length === 0 && normalizedSearch && (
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
                    className="group relative bg-surface-container-lowest rounded-[2rem] overflow-hidden shadow-[0_12px_40px_rgba(47,51,54,0.04)] hover:shadow-2xl transition-all duration-500 flex flex-col min-h-[420px]"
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

                      <div className="absolute top-4 left-4 bg-white/80 backdrop-blur-md px-3 py-1 rounded-full">
                        <span className="text-[10px] font-bold uppercase tracking-[0.2em] text-on-surface">
                          {getEventCategoryLabel(event)}
                        </span>
                      </div>

                      <div className={`absolute top-4 right-4 ${status.badgeClass} backdrop-blur-md px-3 py-1 rounded-full flex items-center gap-2`}>
                        <span className={`w-2 h-2 rounded-full ${status.dotClass}`} />
                        <span className="text-[10px] font-bold uppercase tracking-widest">{status.label}</span>
                      </div>
                    </div>

                    <div className="p-6 sm:p-8 flex-1 flex flex-col">
                      <div className="flex justify-between items-start gap-4 mb-4">
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-[0.2em] text-tertiary mb-1">
                            {formatEventDate(event.date)}
                          </p>
                          <h4 className="font-headline text-2xl text-on-surface line-clamp-2">{event.name}</h4>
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
                          className="w-10 h-10 rounded-full border border-outline-variant/20 bg-white/75 text-on-surface-variant flex items-center justify-center transition-colors hover:text-brand hover:border-brand/20 disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
                        >
                          <span className="material-symbols-outlined text-base">arrow_outward</span>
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
                              className="h-full rounded-full bg-brand"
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
                              className="inline-flex items-center rounded-full bg-surface-container px-3 py-1 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant"
                            >
                              {pill}
                            </span>
                          ))}
                        </div>

                        <div className="mt-5 flex items-center justify-between gap-4">
                          {isEventOwner(event) ? (
                            <button
                              onClick={() => handleDelete(event.id)}
                              className="text-xs font-bold uppercase tracking-[0.18em] text-on-surface-variant hover:text-tertiary transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                            >
                              Delete
                            </button>
                          ) : (
                            <span />
                          )}
                          <button
                            onClick={() => router.push(eventHref)}
                            className="inline-flex items-center gap-2 text-sm font-bold text-brand transition-transform group-hover:translate-x-1 disabled:opacity-40 disabled:cursor-not-allowed disabled:translate-x-0"
                          >
                            {canManageEvent(event) ? 'Manage Event' : 'Open gate'}
                            <span className="material-symbols-outlined text-base">arrow_forward</span>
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
        className="fixed bottom-6 right-4 sm:bottom-8 sm:right-8 bg-on-lp-background text-lp-background w-14 h-14 rounded-full flex items-center justify-center shadow-2xl hover:scale-110 active:scale-95 transition-all z-50 disabled:opacity-40 disabled:cursor-not-allowed disabled:scale-100"
      >
        <span className="material-symbols-outlined">add</span>
      </button>
    </div>
  );
}
