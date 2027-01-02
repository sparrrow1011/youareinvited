'use client';

import { useEffect, useRef, useState } from 'react';
import { useParams } from 'next/navigation';
import { isAxiosError } from 'axios';
import { QRCodeSVG } from 'qrcode.react';
import { photoWallService, resolveMediaUrl, type PhotoWall, type WallPhoto } from '@/lib/api';
import { LOOKS, pageColourVars } from '@/themes/colourways';
import '@/components/guest/guest.css';
import './photo-wall.css';

const POLL_MS = 6000;
/** How long each photo holds the screen. */
const HOLD_MS = 7000;
/** Skip a photo that won't download; it gets another turn later. */
const LOAD_MS = 20_000;
const SIDE = 6;

type Showing = { photo: WallPhoto; fresh: boolean };

/** Resolves once the picture is downloaded, so it never appears half drawn. */
const loaded = (photo: WallPhoto): Promise<boolean> => new Promise((resolve) => {
  const img = new window.Image();
  img.onload = () => resolve(true);
  img.onerror = () => resolve(false);
  img.src = resolveMediaUrl(photo.image_url);
  setTimeout(() => resolve(false), LOAD_MS);
});

/** The photo wall for a screen at the venue: a new photo takes the screen as soon
 *  as it is in, then all of them take turns. */
export default function PhotoWallPage() {
  const key = useParams().key as string;
  const [wall, setWall] = useState<PhotoWall | null>(null);
  const [off, setOff] = useState(false);
  const [now, setNow] = useState<Showing | null>(null);
  const [round, setRound] = useState(0);
  const [origin, setOrigin] = useState('');
  const [full, setFull] = useState(false);

  const photos = useRef<WallPhoto[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const waiting = useRef<WallPhoto[]>([]);  // added since the screen opened, oldest first
  const showing = useRef<Showing | null>(null);
  const turn = useRef(-1);
  const loading = useRef(false);

  useEffect(() => { setOrigin(window.location.origin); }, []);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const next = await photoWallService.wall(key);
        if (stopped) return;
        photos.current = next.photos;
        const known = seen.current;
        // What was already there when the screen opened isn't news.
        if (known) waiting.current.push(...next.photos.filter((p) => !known.has(p.id)).reverse());
        seen.current = new Set([...Array.from(known ?? []), ...next.photos.map((p) => p.id)]);
        // Hidden or deleted: it leaves the screen now.
        const live = new Set(next.photos.map((p) => p.id));
        waiting.current = waiting.current.filter((p) => live.has(p.id));
        const current = showing.current;
        const gone = current !== null && !live.has(current.photo.id);
        if (gone) { showing.current = null; setNow(null); }
        // Start over for a new photo or an empty screen, but never cut short a slow download.
        const idle = !current && next.photos.length > 0;
        if (gone || (!loading.current && (idle || (waiting.current.length > 0 && !current?.fresh)))) setRound((n) => n + 1);
        setWall(next);
        setOff(false);
      } catch (err) {
        // Venue Wi-Fi drops: keep what is on screen and try again. 404 means it was switched off.
        if (!stopped && isAxiosError(err) && err.response?.status === 404) {
          setOff(true);
          setWall(null);
          setNow(null);
          showing.current = null;
        }
      }
      if (!stopped) timer = setTimeout(load, POLL_MS);
    };
    load();
    return () => { stopped = true; clearTimeout(timer); };
  }, [key]);

  // Each round starts by showing the next photo, then keeps taking turns.
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const show = async () => {
      const fresh = waiting.current.shift();
      const list = photos.current;
      let next: Showing | null = null;
      if (fresh) next = { photo: fresh, fresh: true };
      else if (list.length > 0) {
        turn.current = (turn.current + 1) % list.length;
        next = { photo: list[turn.current], fresh: false };
      }
      if (next && next.photo.id !== showing.current?.photo.id) {
        loading.current = true;
        const ok = await loaded(next.photo);
        if (!stopped) loading.current = false;
        if (stopped) {
          // A newer round took over while this one was downloading: don't lose the photo.
          if (fresh) waiting.current.unshift(fresh);
          return;
        }
        // It may have been taken down during the download.
        if (ok && photos.current.some((p) => p.id === next?.photo.id)) {
          showing.current = next;
          setNow(next);
        }
      }
      timer = setTimeout(show, HOLD_MS);
    };
    show();
    return () => { stopped = true; loading.current = false; clearTimeout(timer); };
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
      <main className="gp pw pw-msg" data-look="bidden">
        {off ? (
          <div>
            <h1 className="wall-off-h">This photo wall is off</h1>
            <p role="status">Ask the hosts for the current link.</p>
          </div>
        ) : (
          <p role="status">Opening the photo wall…</p>
        )}
      </main>
    );
  }

  const look = wall.look && LOOKS.has(wall.look) ? wall.look : 'bidden';
  const photo = now?.photo;
  const side = wall.photos.filter((p) => p.id !== photo?.id).slice(0, SIDE);

  return (
    <main className={`gp pw${side.length > 0 ? ' has-side' : ''}`} data-look={look} style={pageColourVars(look, wall.colourway)}>
      <header className="pw-top">
        <h1>{wall.name}</h1>
        {wall.hashtag && <p>{wall.hashtag}</p>}
        {!full && typeof document !== 'undefined' && document.fullscreenEnabled && (
          <button type="button" onClick={() => document.documentElement.requestFullscreen().catch(() => undefined)}>
            Full screen
          </button>
        )}
      </header>

      <section className="pw-now">
        {photo ? (
          <figure key={photo.id} className={now?.fresh ? 'is-fresh' : ''}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={resolveMediaUrl(photo.image_url)} alt={photo.by ? `Photo from ${photo.by}` : 'Photo from a guest'} />
            {(photo.by || now?.fresh) && (
              <figcaption aria-live="polite">
                {now?.fresh && <span>Just in</span>}
                {photo.by && <b>{photo.by}</b>}
              </figcaption>
            )}
          </figure>
        ) : wall.photos.length === 0 && (
          <div className="pw-empty">
            <h2>{wall.occasion === 'remembrance' ? 'Share a moment' : 'Your photos go here'}</h2>
            <p>Scan the code and add the first one.</p>
          </div>
        )}
      </section>

      {side.length > 0 && (
        <ul className="pw-side" aria-hidden="true">
          {side.map((p) => (
            <li key={p.id}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={resolveMediaUrl(p.image_url)} alt="" />
            </li>
          ))}
        </ul>
      )}

      <footer className="pw-foot">
        {origin && (
          <div className="pw-add">
            <span className="pw-qr"><QRCodeSVG value={`${origin}/events/${wall.event}/photos`} size={256} level="M" bgColor="#ffffff" fgColor="#1a1216" /></span>
            <p><b>Scan to add yours</b>For guests who have checked in. Keep your invitation link handy.</p>
          </div>
        )}
        <p className="pw-made">Made with <b>bidden</b><br />bidden.live</p>
      </footer>
    </main>
  );
}
