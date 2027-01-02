'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { authService, eventService, resolveMediaUrl, canManageEvent, type AuthUser, type Event } from '@/lib/api';
import Wordmark from '@/components/bidden/Wordmark';
import './topbar.css';

type AppTopBarProps = {
  user: AuthUser | null;
  /** Which main link is the current page, if any. */
  current?: 'home' | 'planner' | 'analytics';
  /** Events for the "Go to event" menu. Loaded when the menu first opens if left out. */
  events?: Event[];
  /** The event being viewed, marked in the menu. */
  currentEventId?: string;
  /** Optional search field. */
  search?: ReactNode;
};

const formatDay = (date?: string) => {
  const parsed = date ? new Date(`${date}T00:00:00`) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return 'Date to be set';
  const sameYear = parsed.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('en-GB', {
    weekday: 'short', day: 'numeric', month: 'long', ...(sameYear ? {} : { year: 'numeric' }),
  }).format(parsed);
};

/** The organiser app's top bar: logo, main links, event menu, search and account. */
export default function AppTopBar({ user, current, events, currentEventId, search }: AppTopBarProps) {
  const router = useRouter();
  const [menu, setMenu] = useState<'account' | 'events' | null>(null);
  const [loadedEvents, setLoadedEvents] = useState<Event[] | null>(null);
  const accountRef = useRef<HTMLDivElement | null>(null);
  const eventsRef = useRef<HTMLDivElement | null>(null);
  const list = events ?? loadedEvents;

  useEffect(() => {
    if (!menu) return;
    const ref = menu === 'account' ? accountRef : eventsRef;
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setMenu(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null);
    };
    document.addEventListener('mousedown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [menu]);

  const openEvents = () => {
    setMenu(menu === 'events' ? null : 'events');
    if (!events && !loadedEvents) eventService.getAll().then(setLoadedEvents).catch(() => setLoadedEvents([]));
  };

  const handleLogout = async () => {
    await authService.logout();
    router.push('/login');
  };

  const displayName = user?.display_name || 'Organiser';
  const avatarInitial = user?.avatar_initial || displayName.charAt(0).toUpperCase() || 'O';
  const brandName = user?.brand_name?.trim() || '';
  const brandLogoUrl = resolveMediaUrl(user?.brand_logo_url);

  return (
    <header className="ba-top">
      <div className="ba-top-in">
        <Link href="/dashboard" aria-label="bidden home" className="ba-top-logo">
          <Wordmark className="h-7 w-auto" />
        </Link>

        <nav className="ba-top-nav" aria-label="Main">
          <Link href="/dashboard" aria-current={current === 'home' ? 'page' : undefined}>Home</Link>
          <Link href="/planner" aria-current={current === 'planner' ? 'page' : undefined}>Planner</Link>
          <Link href="/analytics" aria-current={current === 'analytics' ? 'page' : undefined}>Analytics</Link>
        </nav>

        {(events === undefined || events.length > 0) && (
          <div className="ba-menu-wrap ba-switch-wrap" ref={eventsRef}>
            <button
              type="button"
              className="ba-switch"
              aria-haspopup="menu"
              aria-expanded={menu === 'events'}
              onClick={openEvents}
            >
              <span className="material-symbols-outlined" aria-hidden="true">calendar_month</span>
              <span className="ba-switch-label">Go to event</span>
              <span className="material-symbols-outlined" aria-hidden="true">expand_more</span>
            </button>
            {menu === 'events' && (
              <div className="ba-menu ba-menu-left" role="menu">
                {!list ? (
                  <p className="ba-menu-item opacity-60">Loading…</p>
                ) : list.length === 0 ? (
                  <p className="ba-menu-item opacity-60">No events yet</p>
                ) : list.map((e) => (
                  <Link
                    key={e.id}
                    href={canManageEvent(e) ? `/events/${e.id}` : `/security/event/${e.id}`}
                    role="menuitem"
                    aria-current={e.id === currentEventId ? 'page' : undefined}
                    className="ba-menu-item"
                    onClick={() => setMenu(null)}
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-[var(--ink)]">{e.name}</span>
                      <span className="block text-xs opacity-70">{formatDay(e.date)}</span>
                    </span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        )}

        {search ?? <span className="ml-auto" aria-hidden="true" />}

        <div className="ba-menu-wrap" ref={accountRef}>
          <button
            type="button"
            className="ba-me"
            aria-label="Account menu"
            aria-haspopup="menu"
            aria-expanded={menu === 'account'}
            onClick={() => setMenu(menu === 'account' ? null : 'account')}
          >
            {brandLogoUrl ? <img src={brandLogoUrl} alt="" /> : avatarInitial}
          </button>
          {menu === 'account' && (
            <div className="ba-menu" role="menu">
              <div className="ba-menu-id">
                <p className="text-[var(--ink)]">{brandName || displayName}</p>
                <p className="ba-kicker !m-0 !text-[0.625rem]">{brandName ? `${displayName} · Organiser` : 'Organiser'}</p>
              </div>
              <Link href="/dashboard" role="menuitem" className="ba-menu-item ba-only-sm">
                <span className="material-symbols-outlined" aria-hidden="true">home</span>Home
              </Link>
              <Link href="/planner" role="menuitem" className="ba-menu-item ba-only-sm">
                <span className="material-symbols-outlined" aria-hidden="true">work</span>Planner
              </Link>
              <Link href="/analytics" role="menuitem" className="ba-menu-item ba-only-sm">
                <span className="material-symbols-outlined" aria-hidden="true">leaderboard</span>Analytics
              </Link>
              <Link href="/settings" role="menuitem" className="ba-menu-item">
                <span className="material-symbols-outlined" aria-hidden="true">settings</span>Settings
              </Link>
              {Boolean(user?.referral_max_kobo) && (
                <Link href="/settings#refer" role="menuitem" className="ba-menu-item" onClick={() => setMenu(null)}>
                  <span className="material-symbols-outlined" aria-hidden="true">redeem</span>Refer a host
                </Link>
              )}
              <Link href="/support" role="menuitem" className="ba-menu-item">
                <span className="material-symbols-outlined" aria-hidden="true">help</span>Support
              </Link>
              <Link href="/" role="menuitem" className="ba-menu-item">
                <span className="material-symbols-outlined" aria-hidden="true">public</span>bidden website
              </Link>
              <button type="button" role="menuitem" className="ba-menu-item" onClick={handleLogout}>
                <span className="material-symbols-outlined" aria-hidden="true">logout</span>Log out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
}
