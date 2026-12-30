'use client';

import { useEffect, useRef } from 'react';
import Link from 'next/link';
import { countSignupPrompt } from '@/lib/api';
import { signupHref, wordingFor, type Wording } from '@/lib/signupSource';
import './host-your-own.css';

export type HostPlace = 'guest_reply' | 'guest_thanks';

type Copy = { kicker: string; title: string; text: string; button: string };

// Two wordings of each, compared in the admin panel. Once one is clearly ahead,
// make both the same (or try a new second one).
const COPY: Record<HostPlace, Record<Wording, Copy>> = {
  guest_reply: {
    a: {
      kicker: 'Hosting something too?',
      title: 'Make an invitation like this one',
      text: 'Pick a look, add your guests and send it on WhatsApp. Free to start.',
      button: 'Create your own',
    },
    b: {
      kicker: 'That was quick',
      title: 'Your guests could reply this fast',
      text: 'No more chasing people for an answer. See who is coming as they reply. Free to start.',
      button: 'Start your guest list',
    },
  },
  guest_thanks: {
    a: {
      kicker: 'Your turn next?',
      title: 'Host the next one with bidden',
      text: 'Invitations, replies and the gate, all in one place. Free to start.',
      button: 'Create your own',
    },
    b: {
      kicker: 'Planning something?',
      title: 'Give your guests a page like this',
      text: 'From the first invitation to the thank-you, for your own day. Free to start.',
      button: 'Start your event',
    },
  },
};

// Counted once per page load, also when a guest changes their reply.
const counted = new Set<string>();

/** Invites a guest to host something of their own. Links to signup with the place
 *  and wording, and adds to that wording's totals when it is seen and tapped. */
export default function HostYourOwn({ place, guestId, eventId, preview = false }: {
  place: HostPlace; guestId: string; eventId: string; preview?: boolean;
}) {
  const wording = wordingFor(guestId);
  const copy = COPY[place][wording];
  const ref = useRef<HTMLElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (preview || !el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      const key = `${place}:${guestId}`;
      if (counted.has(key)) return;
      counted.add(key);
      countSignupPrompt(place, wording, 'shown');
    }, { threshold: 0.5 });
    observer.observe(el);
    return () => observer.disconnect();
  }, [place, guestId, wording, preview]);

  return (
    <section className="gp-sec" ref={ref} aria-label="Host your own event">
      <div className="gp-box gp-own">
        <p className="gp-k">{copy.kicker}</p>
        <h2 className="gp-h">{copy.title}</h2>
        <p className="gp-p">{copy.text}</p>
        {preview ? (
          <span className="gp-own-cta">{copy.button}</span>
        ) : (
          <Link
            className="gp-own-cta"
            href={signupHref(place, eventId, wording)}
            onClick={() => countSignupPrompt(place, wording, 'tapped')}
          >
            {copy.button}
          </Link>
        )}
      </div>
    </section>
  );
}
