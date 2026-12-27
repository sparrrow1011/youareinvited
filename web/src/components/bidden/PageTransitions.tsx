'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';

type VTDocument = Document & {
  startViewTransition?: (update: () => Promise<void>) => { finished: Promise<void> };
};

const EXIT_MS = 480; // keep in sync with bd-page-out in globals.css
const ENTRY_MS = 1100; // bd-page-in duration + delay

/**
 * Page-to-page motion for bidden pages (styles in globals.css):
 * - In-app links run inside a View Transition: old page eases out, new one rises in.
 * - Links to the homepage (a static file outside the app router) fade the page out
 *   with `bd-leaving`, then load it; the homepage fades itself in.
 * - A freshly loaded page rises in via the `bd-first` class on <html>, removed
 *   once that entry has played so in-app transitions don't double up.
 * Reduced-motion users, and browsers without View Transitions, navigate as normal.
 */
export default function PageTransitions() {
  const router = useRouter();
  const pathname = usePathname();
  const done = useRef<(() => void) | null>(null);

  // The new route has rendered: let the transition capture it.
  useEffect(() => {
    done.current?.();
    done.current = null;
  }, [pathname]);

  // Section headings (.fx-rv) slide their lines up as they scroll into view.
  useEffect(() => {
    // A scroll check rather than IntersectionObserver: a fast scroll, #jump link or
    // restored scroll position can skip right past a heading, which must still show.
    let pending = Array.from(document.querySelectorAll<HTMLElement>('.fx-rv:not(.is-in)'));
    if (!pending.length) return;
    let frame = 0;
    const check = () => {
      frame = 0;
      const line = window.innerHeight * 0.9;
      pending = pending.filter((el) => {
        if (el.getBoundingClientRect().top >= line) return true;
        el.classList.add('is-in');
        return false;
      });
      if (!pending.length) stop();
    };
    const onScroll = () => {
      if (!frame) frame = window.requestAnimationFrame(check);
    };
    const stop = () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (frame) window.cancelAnimationFrame(frame);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    check();
    return stop;
  }, [pathname]);

  useEffect(() => {
    const root = document.documentElement;
    const entry = window.setTimeout(() => root.classList.remove('bd-first'), ENTRY_MS);

    // Back/forward cache restores the page as it was left: undo the exit fade.
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) root.classList.remove('bd-leaving');
    };

    const onClick = (e: MouseEvent) => {
      if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

      const a = (e.target as Element | null)?.closest?.('a');
      if (!a || !a.closest('.bidden')) return;
      if (a.target && a.target !== '_self') return;
      if (a.hasAttribute('download')) return;

      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      // Same page (incl. #jump links): nothing to transition.
      if (url.pathname === window.location.pathname) return;

      // Homepage: full load, so fade out here and let it fade itself in.
      if (url.pathname === '/') {
        e.preventDefault();
        e.stopPropagation();
        root.classList.add('bd-leaving');
        window.setTimeout(() => window.location.assign(url.href), EXIT_MS);
        return;
      }

      const doc = document as VTDocument;
      if (!doc.startViewTransition) return;

      // Stop Next's <Link> handler; we navigate ourselves inside the transition.
      e.preventDefault();
      e.stopPropagation();
      window.clearTimeout(entry);
      root.classList.remove('bd-first');

      const href = url.pathname + url.search + url.hash;
      doc.startViewTransition(
        () =>
          new Promise<void>((resolve) => {
            const timer = window.setTimeout(resolve, 2500);
            done.current = () => {
              window.clearTimeout(timer);
              resolve();
            };
            router.push(href);
          }),
      );
    };

    // Capture on window so this runs before React's own click handling.
    window.addEventListener('click', onClick, true);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.clearTimeout(entry);
      window.removeEventListener('click', onClick, true);
      window.removeEventListener('pageshow', onShow);
    };
  }, [router]);

  return null;
}
