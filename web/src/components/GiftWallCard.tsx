'use client';

import { useState } from 'react';
import { formatNaira, giftService, type Gift, type GiftPage } from '@/lib/api';

type Run = (action: () => Promise<unknown>, fallback: string, ok?: string) => Promise<boolean>;

const isShowing = (gift: Gift, review: boolean): boolean =>
  (review ? gift.wall.state === 'shown' : gift.wall.state !== 'hidden');

/** Host controls for the gift wall on a screen at the venue: switch it on, open the
 *  screen, and decide which of the agreed gifts show. */
export default function GiftWallCard({ page, gifts, run }: { page: GiftPage; gifts: Gift[]; run: Run }) {
  const [copied, setCopied] = useState(false);
  const { wall } = page;
  if (!wall.available) return null;

  const link = `${window.location.origin}/wall/${wall.key}`;
  const agreed = gifts.filter((g) => g.wall.agreed && g.status === 'received');
  const change = (data: Parameters<typeof giftService.updateWall>[1], ok?: string) =>
    run(() => giftService.updateWall(page.id, data), 'Could not change the gift wall.', ok);

  const copy = async () => {
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const newLink = () => {
    if (window.confirm('Make a new link? Screens using the old one will stop.')) change({ new_link: true }, 'New link made.');
  };

  return (
    <section className="mt-12" aria-labelledby="gift-wall">
      <h2 id="gift-wall" className="font-headline text-2xl">Gift wall at the venue</h2>
      <p className="text-sm text-on-surface-variant">
        Put it on a big screen. Guests scan the code, send a gift, and their name and message appear.
      </p>
      <div className="mt-5 rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm">
        <label className="flex min-h-11 items-center gap-3 text-sm font-semibold">
          <input type="checkbox" checked={wall.on} onChange={() => change({ on: !wall.on })} className="h-4 w-4 accent-brand" />
          Turn on the gift wall
        </label>
        <p className="mt-1 text-sm text-on-surface-variant">
          Only guests who say yes appear, once you have received their gift. Each guest chooses whether the amount shows.
        </p>

        {wall.on && (
          <>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <a href={link} target="_blank" rel="noopener noreferrer" className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white">Open the screen</a>
              <button type="button" onClick={copy} className="rounded-full bg-surface-container px-4 py-2.5 text-sm font-semibold">{copied ? 'Copied' : 'Copy screen link'}</button>
              <button type="button" onClick={newLink} className="px-3 py-2.5 text-sm font-semibold text-on-surface-variant hover:text-on-surface">Make a new link</button>
            </div>
            <p className="mt-2 text-xs text-on-surface-variant">Give the screen link only to whoever runs the screen. Anyone who has it can see the wall.</p>

            <label className="mt-5 flex min-h-11 items-center gap-3 text-sm font-semibold">
              <input type="checkbox" checked={wall.review} onChange={() => change({ review: !wall.review })} className="h-4 w-4 accent-brand" />
              Let me check each gift before it shows
            </label>

            {agreed.length === 0 ? (
              <p className="mt-3 text-sm text-on-surface-variant">No gifts for the wall yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-outline-variant/20">
                {agreed.map((gift) => {
                  const showing = isShowing(gift, wall.review);
                  return (
                    <li key={gift.id} className="flex items-start justify-between gap-4 py-3 text-sm">
                      <div className="min-w-0">
                        <p className="font-semibold">
                          {gift.giver_name}
                          {gift.wall.show_amount && <span className="ml-2 font-normal text-on-surface-variant">{formatNaira(gift.amount_kobo)}</span>}
                        </p>
                        {gift.message && <p className="break-words text-on-surface-variant">“{gift.message}”</p>}
                        <p className="mt-1 text-xs text-on-surface-variant">
                          {showing ? 'On the wall' : gift.wall.state === 'hidden' ? 'Hidden' : 'Waiting for you'}
                        </p>
                      </div>
                      <button
                        type="button"
                        aria-label={`${showing ? 'Hide' : 'Show'} ${gift.giver_name}'s gift`}
                        onClick={() => run(
                          () => giftService.updateGift(page.id, gift.id, { wall_state: showing ? 'hidden' : 'shown' }),
                          'Could not change that.',
                        )}
                        className="min-h-11 shrink-0 px-2 font-semibold text-brand"
                      >
                        {showing ? 'Hide' : 'Show'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
    </section>
  );
}
