'use client';

import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import './reveal.css';
import { greetingName } from '@/lib/greeting';

/** How long the reveal runs before it fades away (ms). The fade itself is in reveal.css. */
const HOLD_MS = 2000;
const FADE_MS = 500;
const SKIP_FADE_MS = 250;

const STORE_PREFIX = 'bidden:revealed:';

type RevealInput = {
  invitationId: string;
  themeData?: Record<string, unknown> | null;
  checkedIn?: boolean;
};

/** Should the opening play for this guest right now? First open on this device
 *  only, never once they're through the gate, never when the host switched it
 *  off, and never for people who asked their phone for less motion. */
export function shouldReveal({ invitationId, themeData, checkedIn }: RevealInput): boolean {
  if (typeof window === 'undefined') return false;
  if (themeData?.reveal === false || checkedIn) return false;
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return false;
  try {
    return !window.localStorage.getItem(STORE_PREFIX + invitationId);
  } catch {
    return false; // storage blocked (private mode): don't risk replaying on every open
  }
}

export function rememberReveal(invitationId: string) {
  try {
    window.localStorage.setItem(STORE_PREFIX + invitationId, '1');
  } catch {
    /* storage blocked */
  }
}

// Fixed confetti layout: an even burst from the middle, so every guest sees the
// same tidy shape and nothing is computed on the phone.
const CONFETTI = Array.from({ length: 26 }, (_, i) => {
  const angle = (i / 26) * Math.PI * 2 + (i % 2 ? 0.12 : -0.08);
  const reach = 34 + ((i * 37) % 22); // vw-ish units
  return {
    x: Math.round(Math.cos(angle) * reach),
    y: Math.round(Math.sin(angle) * reach * 0.9 - 6),
    r: (i * 47) % 360,
    d: (i % 5) * 40,
    c: i % 3,
    w: i % 4 === 0 ? 'wide' : '',
  };
});

const STARS = [
  [14, 22, 0], [28, 70, 220], [42, 14, 120], [58, 78, 320], [72, 26, 60],
  [86, 62, 260], [20, 46, 380], [80, 40, 160], [50, 34, 440], [34, 86, 300],
  [66, 10, 200], [8, 76, 100],
] as const;

// Balloons for the kids' party opening: left %, size, delay ms, colour. The middle one carries the age.
const BALLOONS = [
  [8, 54, 120, 1], [24, 66, 0, 2], [42, 92, 60, 0], [64, 70, 180, 3], [80, 58, 90, 1], [33, 48, 260, 3], [72, 46, 300, 2],
] as const;

type Props = {
  look: string;
  eventName: string;
  guestName: string;
  /** A short theme detail some openings show, e.g. Jubilee's age. */
  detail?: string;
  /** Called once the overlay has started to leave, so the page can settle in. */
  onLeave: () => void;
  /** Called when the overlay is gone. */
  onDone: () => void;
};

/** The opening moment (workplan B2): plays once, in the event's look, then gets out of the way. */
export default function GuestReveal({ look, eventName, guestName, detail = '', onLeave, onDone }: Props) {
  const [leaving, setLeaving] = useState<'' | 'auto' | 'skip'>('');
  // The parent passes new callbacks on every render; keep the latest in refs so
  // the timers below are set once and never cancelled by a re-render.
  const callbacks = useRef({ onLeave, onDone });
  callbacks.current = { onLeave, onDone };
  const doneRef = useRef(false);
  const timers = useRef<number[]>([]);

  const leave = useCallback((how: 'auto' | 'skip') => {
    if (doneRef.current) return;
    doneRef.current = true;
    setLeaving(how);
    callbacks.current.onLeave();
    timers.current.push(window.setTimeout(() => callbacks.current.onDone(), how === 'skip' ? SKIP_FADE_MS : FADE_MS));
  }, []);

  useEffect(() => {
    const list = timers.current;
    list.push(window.setTimeout(() => leave('auto'), HOLD_MS));
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') leave('skip');
    };
    window.addEventListener('keydown', onKey);
    return () => {
      list.forEach(window.clearTimeout);
      window.removeEventListener('keydown', onKey);
    };
  }, [leave]);

  const first = greetingName(guestName);
  const remembrance = look === 'remembrance';
  const skip = () => leave('skip');

  return (
    <div
      className={`gr${leaving ? ` is-leaving is-${leaving}` : ''}`}
      data-reveal={look}
      onClick={skip}
      onWheel={skip}
      onTouchMove={skip}
    >
      <div className="gr-art" aria-hidden="true">
        {(look === 'bidden' || look === 'wedding') && (
          <div className="gr-env">
            <div className="gr-env-back" />
            <div className="gr-env-card"><span>{eventName}</span></div>
            <div className="gr-env-front" />
            <div className="gr-env-flap">{look === 'wedding' && <i className="gr-seal" />}</div>
          </div>
        )}

        {look === 'whitewedding' && (
          <div className="gr-doors">
            <i className="gr-doors-light" />
            <i className="gr-door is-l" />
            <i className="gr-door is-r" />
          </div>
        )}

        {look === 'jubilee' && (
          <div className="gr-jub">
            <i className="gr-jub-ring" />
            <span className="gr-jub-medal">
              <b>{detail.replace(/\D/g, '').slice(0, 3) || '✦'}</b>
              <i className="gr-jub-shine" />
            </span>
          </div>
        )}

        {look === 'kids' && (
          <div className="gr-balloons">
            {BALLOONS.map(([x, size, d, c], i) => (
              <i key={i} className={`b${c}`} style={{ left: `${x}%`, '--s': `${size}px`, '--d': `${d}ms` } as CSSProperties}>
                {i === 2 && <b>{detail.replace(/\D/g, '').slice(0, 2)}</b>}
              </i>
            ))}
          </div>
        )}

        {look === 'graduation' && (
          <div className="gr-grad">
            <span className="gr-grad-cap">
              <i className="gr-grad-board" />
              <i className="gr-grad-crown" />
              <i className="gr-grad-tassel" />
            </span>
            <i className="gr-grad-shadow" />
          </div>
        )}

        {look === 'gala' && (
          <div className="gr-deco">
            {Array.from({ length: 13 }, (_, i) => (
              <i key={i} className={i % 2 ? 'is-short' : ''} style={{ '--a': `${-90 + i * 15}deg`, '--d': `${Math.abs(6 - i) * 45}ms` } as CSSProperties} />
            ))}
            <b className="gr-deco-sun" />
            <span className="gr-deco-rule" />
          </div>
        )}

        {look === 'introduction' && (
          <div className="gr-cal">
            <span className="gr-cal-kola"><i /><i /><i /></span>
            <i className="gr-cal-bowl" />
            <i className="gr-cal-lid" />
          </div>
        )}

        {look === 'trad' && (
          <div className="gr-cloth">
            <div className="gr-cloth-weave" />
            <div className="gr-cloth-roll" />
          </div>
        )}

        {(look === 'birthday' || look === 'owambe') && (
          <div className="gr-confetti">
            {CONFETTI.map((p, i) => (
              <i
                key={i}
                className={`c${p.c} ${p.w}`}
                style={{ '--x': `${p.x}vmin`, '--y': `${p.y}vmin`, '--r': `${p.r}deg`, '--d': `${p.d}ms` } as CSSProperties}
              />
            ))}
          </div>
        )}

        {look === 'naming' && (
          <div className="gr-stars">
            {STARS.map(([x, y, d], i) => (
              <i key={i} style={{ left: `${x}%`, top: `${y}%`, '--d': `${d}ms` } as CSSProperties}>✦</i>
            ))}
          </div>
        )}

        {look === 'thanksgiving' && (
          <div className="gr-sun">
            <div className="gr-sun-rays" />
            <div className="gr-sun-disc" />
          </div>
        )}

        {remembrance && (
          <div className="gr-candle">
            <i className="gr-candle-glow" />
            <i className="gr-candle-flame" />
            <i className="gr-candle-wax" />
          </div>
        )}
      </div>

      <div className="gr-words" aria-hidden="true">
        <p className="gr-dear">{first ? `Dear ${first}` : remembrance ? 'With love' : 'You are invited'}</p>
        <p className="gr-name">{eventName}</p>
      </div>

      <button
        type="button"
        className="gr-skip"
        onClick={(e) => { e.stopPropagation(); skip(); }}
      >
        Skip
      </button>
    </div>
  );
}
