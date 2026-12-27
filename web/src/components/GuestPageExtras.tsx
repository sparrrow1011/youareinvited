'use client';

import { useState } from 'react';
import Link from 'next/link';
import { rememberSignupSource } from '@/lib/signupSource';

type Props = {
  eventId: string;
  hashtag?: string;
};

/** The event hashtag (when the host set one) and a "Create your own" link for guests. */
export default function GuestPageExtras({ eventId, hashtag }: Props) {
  const [copied, setCopied] = useState(false);

  const copyHashtag = async () => {
    if (!hashtag) return;
    try {
      await navigator.clipboard.writeText(hashtag);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the hashtag is still on screen.
    }
  };

  return (
    <>
      {hashtag && (
        <div className="w-full rounded-3xl border border-white/40 bg-white/70 p-5 text-center shadow-xl sm:p-6">
          <p className="mb-2 text-xs font-label font-semibold uppercase tracking-widest text-brand">Share your photos with</p>
          <p className="break-all font-headline text-2xl text-on-lp-background">{hashtag}</p>
          <button
            type="button"
            onClick={copyHashtag}
            className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-surface-container px-4 text-sm font-semibold text-on-surface transition hover:bg-surface-container-high"
          >
            <span className="material-symbols-outlined text-[18px]">{copied ? 'check' : 'content_copy'}</span>
            {copied ? 'Copied' : 'Copy hashtag'}
          </button>
        </div>
      )}

      <div className="w-full rounded-3xl border border-white/40 bg-white/70 p-5 text-center shadow-xl sm:p-6">
        <p className="font-headline text-lg text-on-lp-background">Planning an event?</p>
        <p className="mt-1 text-sm text-on-surface-variant">Send invitations, collect RSVPs and check guests in at the gate.</p>
        <Link
          href="/signup"
          onClick={() => rememberSignupSource('guest_page', eventId)}
          className="mt-4 inline-flex h-10 items-center gap-2 rounded-full bg-brand px-5 text-sm font-semibold text-white transition hover:bg-brand/90"
        >
          Create your own
          <span className="material-symbols-outlined text-[18px]">arrow_forward</span>
        </Link>
      </div>
    </>
  );
}
