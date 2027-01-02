'use client';

import { useState } from 'react';
import { photoWallService, type PhotoWallSettings } from '@/lib/api';
import './bidden/guestpage.css';

/** Host controls for the live photo wall: switch it on, open the screen, and
 *  choose whether photos wait for a check. Hiding one is on the photo itself. */
export default function PhotoWallCard({ eventId, wall, onChange }: {
  eventId: string;
  wall: PhotoWallSettings;
  onChange: (wall: PhotoWallSettings) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/photo-wall/${wall.key}`;

  const change = async (data: { on?: boolean; review?: boolean; new_link?: boolean }) => {
    setBusy(true);
    setError('');
    try {
      onChange(await photoWallService.update(eventId, data));
    } catch {
      setError('Could not change the photo wall. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy. Open the screen and copy its address instead.');
    }
  };

  const newLink = () => {
    if (window.confirm('Make a new link? Screens using the old one will stop.')) change({ new_link: true });
  };

  return (
    <section className="ba-card ba-sh-sec ba-pw" aria-labelledby="photo-wall-title">
      <p className="ba-kicker">On a screen at the venue</p>
      <h2 id="photo-wall-title" className="ba-sh-h">Photo <em>wall</em></h2>
      <p className="ba-sh-sub">Guests&apos; photos appear on a big screen as they add them, with their name.</p>

      <label className="ba-switch-row ba-pw-row">
        <input type="checkbox" className="ba-toggle" checked={wall.on} disabled={busy} onChange={() => change({ on: !wall.on })} />
        Turn on the photo wall
      </label>

      {wall.on && (
        <>
          <label className="ba-switch-row ba-pw-row">
            <input type="checkbox" className="ba-toggle" checked={wall.review} disabled={busy} onChange={() => change({ review: !wall.review })} />
            Let me check each photo first
          </label>
          {wall.review && (
            <p className="ba-sh-note">
              {wall.waiting > 0
                ? `${wall.waiting} ${wall.waiting === 1 ? 'photo is' : 'photos are'} waiting. Press Show on a photo to put it up.`
                : 'Nothing is waiting. New photos show up in the album within 15 seconds.'}
            </p>
          )}
          <div className="ba-pw-acts">
            <a href={link} target="_blank" rel="noopener noreferrer" className="fx-pill ba-sh-btn">Open the screen</a>
            <button type="button" onClick={copy} className="ba-ghost">{copied ? 'Copied' : 'Copy link'}</button>
          </div>
          <p className="ba-sh-note">Anyone with this link can see the wall, so give it only to whoever runs the screen.</p>
          <button type="button" onClick={newLink} disabled={busy} className="ba-sh-text-btn ba-pw-new">Make a new link</button>
        </>
      )}
      {error && <p className="ba-sh-err" role="alert">{error}</p>}
    </section>
  );
}
