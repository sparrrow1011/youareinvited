'use client';

import { useEffect, useRef, useState } from 'react';
import { formatNaira, referralService, type ReferralSummary } from '@/lib/api';

const DATE = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });

/** The host's own link for bringing other hosts, and the credit it has earned.
 *  Hidden if referrals are off or can't be loaded. */
export default function ReferralCard({ id, ready = true, className = '', forPlanner = false }: {
  id?: string;
  /** False while content above is still loading and could push the card down. */
  ready?: boolean;
  className?: string;
  forPlanner?: boolean;
}) {
  const [data, setData] = useState<ReferralSummary | null>(null);
  const [copied, setCopied] = useState(false);
  const sectionRef = useRef<HTMLElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);

  useEffect(() => { referralService.get().then(setData).catch(() => undefined); }, []);
  // A link straight here arrives before the card has loaded, so go to it once it has.
  // Jump, as a long smooth scroll can be cut short while the page is still filling in.
  useEffect(() => {
    if (!data || !ready || !id || window.location.hash !== `#${id}`) return;
    sectionRef.current?.scrollIntoView({ behavior: 'instant' });
    titleRef.current?.focus({ preventScroll: true });
  }, [data, ready, id]);
  if (!data || (!data.on && data.balance_kobo === 0)) return null;

  const copy = async () => {
    await navigator.clipboard.writeText(data.link);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };
  const message = `I use bidden for invitations, RSVPs and the gate. Start your event here: ${data.link}`;

  return (
    <section ref={sectionRef} id={id} className={className} aria-labelledby="referral-title">
      <h2 ref={titleRef} tabIndex={-1} id="referral-title" className="font-headline text-2xl outline-none">
        {forPlanner ? 'Bring another planner or host' : 'Bring another host'}
      </h2>
      <p className="mt-2 max-w-2xl text-sm text-on-surface-variant">
        When they pay for their first plan, you get {data.percent}% of it as credit, up to {formatNaira(data.max_kobo)}.
        Credit takes up to half off your own plans. It can&apos;t be paid out as cash. Plans where bidden sends the
        invitations for you don&apos;t earn or use credit.
      </p>
      {data.on && (
        <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:items-center">
          <input
            readOnly
            value={data.link}
            aria-label="Your link"
            onFocus={(e) => e.target.select()}
            className="min-w-0 flex-1 rounded-xl border border-outline-variant/30 bg-white px-4 py-2.5 text-sm sm:max-w-md"
          />
          <div className="flex gap-2">
            <button type="button" onClick={copy} className="min-h-11 rounded-full bg-surface-container px-5 text-sm font-semibold">
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(message)}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center rounded-full bg-brand px-5 text-sm font-semibold text-white"
            >
              Share on WhatsApp
            </a>
          </div>
        </div>
      )}
      <dl className="mt-5 flex flex-wrap gap-x-8 gap-y-3 text-sm">
        {([
          ['Credit to use', formatNaira(data.balance_kobo - data.held_kobo)],
          ['Earned so far', formatNaira(data.earned_kobo)],
          ['Signed up', data.joined.toLocaleString()],
          ['Bought a plan', data.paid.toLocaleString()],
        ] as const).map(([label, value]) => (
          <div key={label}>
            <dt className="text-xs text-on-surface-variant">{label}</dt>
            <dd className="mt-0.5 font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {data.recent.length > 0 && (
        <div className="mt-5 max-w-md">
          <h3 className="text-xs text-on-surface-variant">{data.paid > data.recent.length ? 'Latest earnings' : 'Earnings'}</h3>
          <ul className="mt-1 divide-y divide-outline-variant/15">
            {data.recent.map((row) => (
              <li key={row.at} className="flex items-baseline justify-between gap-4 py-2 text-sm">
                <span>{DATE.format(new Date(row.at))}</span>
                <span className="font-semibold text-brand">+{formatNaira(row.amount_kobo)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {data.held_kobo > 0 && (
        <p className="mt-3 text-sm text-on-surface-variant">
          {formatNaira(data.held_kobo)} is set aside for a payment you started. If you don&apos;t finish it, the credit comes back within 24 hours.
        </p>
      )}
    </section>
  );
}
