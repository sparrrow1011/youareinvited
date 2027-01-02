'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import { QRCodeSVG } from 'qrcode.react';
import { formatNaira, giftService, type GiftWall, type WallGift } from '@/lib/api';
import { pageColourVars } from '@/themes/colourways';
import '@/components/guest/guest.css';
import './wall.css';

const POLL_MS = 6000;
/** How long each gift holds the middle of the screen. */
const HOLD_MS = 9000;
const NOTES = Array.from({ length: 22 }, (_, i) => i);
const LOOKS = new Set(['wedding', 'trad', 'birthday', 'owambe', 'naming', 'thanksgiving']);

type Showing = { gift: WallGift; fresh: boolean };

const firstWords = (text: string, limit: number): string =>
  (text.length <= limit ? text : `${text.slice(0, limit).replace(/\s+\S*$/, '')}…`);

/** The gift wall for a screen at the venue: new gifts jump to the middle, then the
 *  latest ones take turns. Only gifts whose senders agreed ever reach this page. */
export default function GiftWallPage() {
  const key = useParams().key as string;
  const [wall, setWall] = useState<GiftWall | null>(null);
  const [off, setOff] = useState(false);
  const [now, setNow] = useState<Showing | null>(null);
  const [round, setRound] = useState(0);
  const [origin, setOrigin] = useState('');
  const [full, setFull] = useState(false);

  const gifts = useRef<WallGift[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const waiting = useRef<WallGift[]>([]);  // new since the screen opened, oldest first
  const showing = useRef<Showing | null>(null);
  const turn = useRef(-1);

  useEffect(() => { setOrigin(window.location.origin); }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await giftService.wall(key);
        if (stopped) return;
        gifts.current = next.gifts;
        // What was already there when the screen opened isn't news.
        const known = seen.current;
        if (known) waiting.current.push(...next.gifts.filter((g) => !known.has(g.id)).reverse());
        seen.current = new Set([...Array.from(known ?? []), ...next.gifts.map((g) => g.id)]);
        // Taken down by its sender or the hosts: it leaves the screen now.
        const live = new Map(next.gifts.map((g) => [g.id, g]));
        waiting.current = waiting.current.flatMap((g) => live.get(g.id) ?? []);
        // Move on at once for the first load, a new gift, or when the one showing was taken down.
        const current = showing.current;
        const latest = current && live.get(current.gift.id);
        const gone = current !== null && !latest;
        // The sender may have hidden the amount since: always show their latest choice.
        if (current && latest) {
          showing.current = { ...current, gift: latest };
          setNow(showing.current);
        }
        if (!current || gone || (waiting.current.length > 0 && !current.fresh)) setRound((n) => n + 1);
        setWall(next);
        setOff(false);
      } catch (err) {
        // Venue Wi-Fi drops: keep what is on screen and try again. 404 means it was switched off.
        if (!stopped && isAxiosError(err) && err.response?.status === 404) { setOff(true); setWall(null); }
      }
      if (!stopped) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => { stopped = true; clearTimeout(timer); };
  }, [key]);

  // Each round starts by showing the next gift, then keeps taking turns.
  useEffect(() => {
    const show = () => {
      const fresh = waiting.current.shift();
      const list = gifts.current;
      let next: Showing | null = null;
      if (fresh) next = { gift: fresh, fresh: true };
      else if (list.length > 0) {
        turn.current = (turn.current + 1) % list.length;
        next = { gift: list[turn.current], fresh: false };
      }
      showing.current = next;
      setNow(next);
    };
    show();
    const timer = setInterval(show, HOLD_MS);
    return () => clearInterval(timer);
  }, [round]);

  // Keep the screen from going to sleep during the party, where the browser allows it.
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & { wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> } };
    const hold = () => {
      if (document.visibilityState === 'visible') nav.wakeLock?.request('screen').then((l) => { lock = l; }).catch(() => undefined);
    };
    const onFull = () => setFull(Boolean(document.fullscreenElement));
    hold();
    document.addEventListener('visibilitychange', hold);
    document.addEventListener('fullscreenchange', onFull);
    return () => {
      document.removeEventListener('visibilitychange', hold);
      document.removeEventListener('fullscreenchange', onFull);
      lock?.release().catch(() => undefined);
    };
  }, []);

  if (off || !wall) {
    return (
      <main className="gp gw gw-msg" data-look="bidden">
        {off ? (
          <div>
            <h1 className="wall-off-h">This gift wall is off</h1>
            <p role="status">Ask the hosts for the current link.</p>
          </div>
        ) : (
          <p role="status">Opening the gift wall…</p>
        )}
      </main>
    );
  }

  const look = wall.target.look && LOOKS.has(wall.target.look) ? wall.target.look : 'bidden';
  const gift = now?.gift;
  const recent = wall.gifts.filter((g) => g.id !== gift?.id).slice(0, 6);
  const giveLink = `${origin}/g/${wall.gift_page}`;

  return (
    <main className="gp gw" data-look={look} style={pageColourVars(look, wall.target.colourway)}>
      <header className="gw-top">
        <h1>{wall.target.name}</h1>
        {!full && typeof document !== 'undefined' && document.fullscreenEnabled && (
          <button type="button" onClick={() => document.documentElement.requestFullscreen().catch(() => undefined)}>
            Full screen
          </button>
        )}
      </header>

      <section className="gw-now" aria-live="polite">
        {gift ? (
          <article key={gift.id} className={now?.fresh ? 'gw-gift is-fresh' : 'gw-gift'}>
            <p className="gw-lead">{now?.fresh ? 'Just now, a gift from' : 'With love from'}</p>
            <h2 className={gift.name.length > 22 ? 'is-long' : ''}>{gift.name}</h2>
            {gift.amount_kobo !== null && <p className="gw-amount">{formatNaira(gift.amount_kobo)}</p>}
            {gift.message && <p className="gw-text">“{firstWords(gift.message, 180)}”</p>}
            {gift.item && <p className="gw-item">Towards {gift.item}</p>}
          </article>
        ) : (
          <article className="gw-gift">
            <p className="gw-lead">Spray them from your phone</p>
            <h2>Be the first</h2>
            <p className="gw-text">Scan the code, send a gift and see your name up here.</p>
          </article>
        )}
      </section>

      {now?.fresh && (
        <div className="gw-spray" key={`spray-${now.gift.id}`} aria-hidden="true">
          {NOTES.map((i) => (
            <i key={i} style={{ left: `${(i * 37) % 100}%`, animationDelay: `${(i % 9) * 0.22}s`, animationDuration: `${3.4 + (i % 5) * 0.45}s` }}>₦</i>
          ))}
        </div>
      )}

      <footer className="gw-foot">
        {wall.is_open && origin && (
          <div className="gw-give">
            <span className="gw-qr"><QRCodeSVG value={giveLink} size={256} level="M" bgColor="#ffffff" fgColor="#1a1216" /></span>
            <p><b>Scan to spray</b>Send a gift from your phone. You choose if it shows here.</p>
          </div>
        )}
        {recent.length > 0 && (
          <ul className="gw-recent" aria-label="Latest gifts">
            {recent.map((g) => <li key={g.id}>{g.name}</li>)}
          </ul>
        )}
        <p className="gw-made">Made with <b>bidden</b><br />bidden.live</p>
      </footer>
    </main>
  );
}
