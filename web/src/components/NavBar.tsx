'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Wordmark from '@/components/bidden/Wordmark';
import { hasSession } from '@/lib/auth';

/*
 * The one bidden nav. Styles: public/bidden/shell.css. The static homepage
 * (public/loopwell.html) carries the same markup and behaviour, so change
 * both together.
 *
 * - Top header scrolls away with the page (phone: wordmark + Menu).
 * - Bottom bar: on phones/tablets it is up on the first screen too (and the header's
 *   Menu button hides while it is up); on desktop it appears once you are most of a
 *   screen down. Past the first screen it shows while you scroll up.
 * - Menu (in either place) grows the bar into the menu card.
 */

export const NAV_LINKS = [
  { label: 'Features', href: '/features' },
  { label: 'How it works', href: '/how-it-works' },
  { label: 'Templates', href: '/templates' },
  { label: 'Pricing', href: '/pricing' },
  { label: 'Guests', href: '/guest-experience' },
];

export const MORE_LINKS = [
  { label: 'Log in', href: '/login' },
  { label: 'FAQ', href: '/faq' },
  { label: 'Support', href: '/support' },
  { label: 'Privacy', href: '/privacy' },
  { label: 'Terms', href: '/terms' },
  { label: 'Cookies', href: '/cookies' },
];

function Arrow() {
  return (
    <svg className="bd-arrow" viewBox="0 0 20 10" aria-hidden="true">
      <path d="M1 5h18M14.6 1.2 19 5l-4.4 3.8" />
    </svg>
  );
}

function MenuButton({ open, onOpen }: { open: boolean; onOpen: (el: HTMLButtonElement) => void }) {
  return (
    <button
      type="button"
      className="bd-menu-btn"
      aria-expanded={open}
      aria-controls="bd-menu"
      aria-label="Open menu"
      onClick={(e) => onOpen(e.currentTarget)}
    >
      <span className="bd-ico" aria-hidden="true">
        <i />
        <i />
      </span>
      Menu
    </button>
  );
}

export default function NavBar() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [showBar, setShowBar] = useState(false);
  // Signed-in visitors get Dashboard in place of "Log in". Read after mount:
  // the sign-in cookies only exist in the browser.
  const [signedIn, setSignedIn] = useState(false);
  useEffect(() => setSignedIn(hasSession()), []);
  const startHref = signedIn ? '/events/new' : '/signup';
  const moreLinks = signedIn
    ? MORE_LINKS.map((link) => (link.href === '/login' ? { label: 'Dashboard', href: '/dashboard' } : link))
    : MORE_LINKS;
  const cardRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);

  // Bottom bar: on phones and tablets it sits on the first screen; on desktop it waits
  // until you are most of a screen down. Past that it shows on scroll up, hides on scroll down.
  useEffect(() => {
    const narrow = window.matchMedia('(max-width: 899px)');
    let lastY = window.scrollY;
    let down = 0;
    const onFirstScreen = () => window.scrollY < window.innerHeight * 0.6;
    if (onFirstScreen()) setShowBar(narrow.matches);
    const onNarrowChange = () => {
      if (onFirstScreen()) setShowBar(narrow.matches);
    };
    narrow.addEventListener('change', onNarrowChange);
    const onScroll = () => {
      const y = window.scrollY;
      const dy = y - lastY;
      lastY = y;
      if (onFirstScreen()) {
        down = 0;
        setShowBar(narrow.matches);
        return;
      }
      if (dy < -4) {
        down = 0;
        setShowBar(true);
      } else if (dy > 0) {
        down += dy;
        if (down > 140) setShowBar(false);
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      narrow.removeEventListener('change', onNarrowChange);
    };
  }, []);

  useEffect(() => setOpen(false), [pathname]);

  // The menu card is a modal: lock scroll, trap focus, Escape closes.
  useEffect(() => {
    const root = document.documentElement;
    if (!open) {
      root.classList.remove('bd-lock');
      opener.current?.focus({ preventScroll: true });
      opener.current = null;
      return;
    }
    root.classList.add('bd-lock');
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const t = window.setTimeout(
      () => cardRef.current?.querySelector<HTMLAnchorElement>('a')?.focus({ preventScroll: true }),
      reduced ? 0 : 400,
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !cardRef.current || !closeRef.current) return;
      const f: HTMLElement[] = [
        ...Array.from(cardRef.current.querySelectorAll<HTMLElement>('a')),
        closeRef.current,
      ];
      const i = f.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        f[f.length - 1].focus();
      } else if (!e.shiftKey && i === f.length - 1) {
        e.preventDefault();
        f[0].focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(t);
      document.removeEventListener('keydown', onKey);
      root.classList.remove('bd-lock');
    };
  }, [open]);

  const openMenu = (el: HTMLButtonElement) => {
    opener.current = el;
    setOpen(true);
  };
  const isCurrent = (href: string) => pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <>
      <header className="bd-nav">
        <div className="bd-nav-in">
          <Link href="/" className="bd-nav-logo" aria-label="bidden, home">
            <Wordmark clipId="bwm-nav" className="bd-wm" />
          </Link>
          <nav aria-label="Main" className="bd-nav-links">
            {NAV_LINKS.map(({ label, href }) => (
              <Link key={href} href={href} aria-current={isCurrent(href) ? 'page' : undefined}>
                {label}
              </Link>
            ))}
          </nav>
          <div className="bd-nav-end">
            <Link href={signedIn ? '/dashboard' : '/login'} className="bd-nav-login">
              {signedIn ? 'Dashboard' : 'Log in'}
            </Link>
            <Link href={startHref} className="bd-pill">
              Create an event
              <Arrow />
            </Link>
            <MenuButton open={open} onOpen={openMenu} />
          </div>
        </div>
      </header>

      <div className={`bd-scrim${open ? ' is-on' : ''}`} aria-hidden="true" onClick={() => setOpen(false)} />
      <div className={`bd-bm${open ? ' is-open' : ''}`} data-show={showBar ? '1' : '0'}>
        <div className="bd-bar">
          <Link href="/" className="bd-nav-logo" aria-label="bidden, home">
            <Wordmark clipId="bwm-bar" className="bd-wm" />
          </Link>
          <MenuButton open={open} onOpen={openMenu} />
        </div>
        <div ref={cardRef} id="bd-menu" className="bd-card" role="dialog" aria-modal="true" aria-label="Menu">
          <span className="bd-glyph" aria-hidden="true" />
          <p className="bd-label">Menu</p>
          <ul className="bd-card-main">
            {NAV_LINKS.map(({ label, href }, i) => (
              <li key={href}>
                <Link href={href} aria-current={isCurrent(href) ? 'page' : undefined}>
                  {label} <small>{String(i + 1).padStart(2, '0')}</small>
                </Link>
              </li>
            ))}
          </ul>
          <ul className="bd-card-more">
            {moreLinks.map(({ label, href }) => (
              <li key={href}>
                <Link href={href}>{label}</Link>
              </li>
            ))}
          </ul>
          <Link href={startHref} className="bd-pill bd-pill-wide">
            Create an event
            <Arrow />
          </Link>
        </div>
      </div>
      <button
        ref={closeRef}
        type="button"
        className={`bd-close${open ? ' is-on' : ''}`}
        aria-label="Close menu"
        onClick={() => setOpen(false)}
      >
        <svg viewBox="0 0 14 14" aria-hidden="true">
          <path d="M1 1l12 12M13 1 1 13" />
        </svg>
      </button>
    </>
  );
}
