import Link from 'next/link';
import { Arrow, PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { formatNaira, type PlanTier } from '@/lib/api';
import { createPageMetadata } from '@/lib/seo';
import './pricing.css';

export const metadata = createPageMetadata({
  title: 'Pricing',
  description:
    'Start free with a small guest list. Bigger events pay once, with no subscription: send invitations from your own WhatsApp, or have bidden send them for you.',
  path: '/pricing',
});

// Price changes show within five minutes.
export const revalidate = 300;

const BACKEND_URL = (
  process.env.BACKEND_URL ??
  (process.env.NODE_ENV === 'development' ? 'http://127.0.0.1:8000' : 'https://backend.v0.youare-invited.com')
).replace(/\/$/, '');

type PlannerPlan = {
  code: string;
  name: string;
  days: number;
  price_kobo: number;
  event_limit: number;
  monthly_guest_limit: number | null;
  extra_pack_price_kobo: number | null;
};

type Pricing = {
  free_guest_limit: number;
  pack_size: number;
  sending_ready: boolean;
  reminders_ready: boolean;
  tiers: PlanTier[];
  planner_plans: PlannerPlan[];
  planner_reminder_limit: number;
};

/** Prices come from the server, so the page always shows what checkout charges. */
async function loadPricing(): Promise<Pricing | null> {
  try {
    const res = await fetch(`${BACKEND_URL}/api/pricing/`, { next: { revalidate } });
    if (!res.ok) throw new Error(`Pricing returned ${res.status}`);
    return await res.json();
  } catch (error) {
    // A new version of the site can be built before the server has started again.
    if (process.env.NEXT_PHASE === 'phase-production-build') return null;
    throw error; // keeps showing the last page that loaded
  }
}

const count = (n: number) => n.toLocaleString('en-NG');
const size = (limit: number | null) => (limit === null ? 'Any number of guests' : `Up to ${count(limit)} guests`);

const WAYS = [
  {
    send: false,
    id: 'self',
    title: 'You send it',
    body: 'From your own WhatsApp, one tap per guest. The message and their link are already written.',
    first: 'Invitations come from your own number',
  },
  {
    send: true,
    id: 'sent',
    title: 'We send it for you',
    body: 'Press send once. bidden messages every guest on WhatsApp.',
    first: 'One WhatsApp invitation to each guest',
  },
] as const;

/** What every plan in the list includes. */
const perks = (tiers: PlanTier[], reminders: boolean) => [
  ...(reminders && tiers.every((t) => t.auto_reminders) ? ['One automatic reminder to guests who haven’t replied'] : []),
  ...(tiers.every((t) => t.removes_watermark) ? ['No bidden mark on your invitation cards'] : []),
  ...(tiers.every((t) => t.gallery) ? ['Guest photo album, and a photo wall for the venue'] : []),
  'Several gates for check-in',
];

const EVERY_EVENT = [
  { title: 'A page for each guest', body: 'Their name, the details of the day and their own link.' },
  { title: 'Replies and meals', body: 'Who is coming, how many, and what they would like to eat.' },
  { title: 'QR check-in', body: 'Each guest has their own code. Your team scans it at the door.' },
  { title: 'Guestbook', body: 'Guests leave you a message, and you choose what shows.' },
] as const;

export default async function PricingPage() {
  const pricing = await loadPricing();
  if (!pricing) {
    return (
      <PageShell>
        <PageHead
          ghost="Pricing"
          label="Pricing"
          title={<>Prices are on<br /><em>their way back.</em></>}
          lead="We couldn’t load them just now. Please try again in a few minutes."
          primary={{ href: '/support', label: 'Ask us' }}
        />
      </PageShell>
    );
  }

  const { tiers, planner_plans: planners, pack_size: packSize } = pricing;
  const free = count(pricing.free_guest_limit);
  const pack = tiers.find((t) => t.extra_pack_price_kobo && t.guest_limit);
  const monthly = planners.find((p) => p.days <= 31);
  const planner = planners[0];

  const questions = [
    { q: 'Is this a subscription?', a: 'No. You pay once for each event. Only planner plans run for a set time, and they don’t renew by themselves.' },
    { q: 'What counts as a guest?', a: 'Each invitation counts once, even when it admits a couple or a whole family.' },
    { q: 'Can I start free and upgrade later?', a: `Yes. Add up to ${free} guests free, then upgrade when you need more. If you move to a bigger plan, you pay only the difference.` },
    ...(pack?.extra_pack_price_kobo && pack.guest_limit
      ? [{
        q: `What if I have more than ${count(pack.guest_limit)} guests?`,
        a: `On the biggest plans you can add ${count(packSize)} more guests at a time for ${formatNaira(pack.extra_pack_price_kobo)}. You message those extra guests from your own WhatsApp.`,
      }]
      : []),
    ...(tiers.some((t) => t.auto_send)
      ? [{ q: 'What if a message doesn’t reach a guest?', a: 'A message that fails doesn’t use up your plan. You can send it again, or share that guest’s link yourself.' }]
      : []),
    { q: 'How do I pay?', a: 'In naira, through Paystack’s secure checkout.' },
  ];

  return (
    <PageShell>
      <PageHead
        ghost="Pricing"
        label="Pricing"
        title={<>Pay once,<br /><em>for the day itself.</em></>}
        lead={`Free for up to ${free} guests. Bigger events pay one price, with no subscription.`}
        primary={{ href: '/signup', label: 'Start free' }}
        secondary={{ href: '#plans', label: 'See the prices' }}
      />

      <section id="plans" className="fx-sec fx-sec-paper" aria-labelledby="pr-plans-h">
        <SectionHead
          id="pr-plans-h"
          label="One event"
          title={<>Who sends<br /><em>the invitations?</em></>}
          body="Choose who does the sending, then the size of your guest list."
        />
        <div className="fx-sec-bd pr-ways">
          {WAYS.map((way) => {
            const list = tiers.filter((t) => t.auto_send === way.send);
            if (list.length === 0) return null;
            const soon = way.send && !pricing.sending_ready;
            return (
              <article key={way.id} className="fx-card pr-way" aria-labelledby={`pr-${way.id}`}>
                <h3 id={`pr-${way.id}`}>{way.title}</h3>
                <p className="pr-way-body">{way.body}</p>
                <dl className="pr-list">
                  {list.map((tier) => (
                    <div key={tier.code}>
                      <dt>{size(tier.guest_limit)}</dt>
                      <dd>{formatNaira(tier.price_kobo)}</dd>
                    </div>
                  ))}
                </dl>
                <ul className="pr-perks">
                  {[way.first, ...perks(list, pricing.reminders_ready)].map((perk) => <li key={perk}>{perk}</li>)}
                </ul>
                {soon
                  ? <p className="pr-soon">Coming soon</p>
                  : <Link href="/signup" className="fx-pill" aria-label={`Create an event: ${way.title}`}>Create an event<Arrow /></Link>}
              </article>
            );
          })}
        </div>
      </section>

      <section className="fx-sec" aria-labelledby="pr-free-h">
        <SectionHead
          id="pr-free-h"
          label={`Free, up to ${free} guests`}
          title={<>Small gathering?<br /><em>It’s on us.</em></>}
          body="You send the invitations from your own WhatsApp, and your cards carry a small bidden mark. Every event, free or paid, comes with these."
        />
        <ul className="fx-sec-bd pr-every">
          {EVERY_EVENT.map((item) => (
            <li key={item.title}>
              <h3>{item.title}</h3>
              <p>{item.body}</p>
            </li>
          ))}
        </ul>
      </section>

      {planner && (
        <section className="fx-sec fx-sec-paper" aria-labelledby="pr-planner-h">
          <SectionHead
            id="pr-planner-h"
            label="For event planners"
            title={<>Every client,<br /><em>one plan.</em></>}
            body={`Cover up to ${count(planner.event_limit)} upcoming events at once.`}
          />
          <div className="fx-sec-bd pr-planner">
            <dl className="pr-list">
              {planners.map((plan) => {
                const saved = monthly && plan.days >= 365 ? monthly.price_kobo * 12 - plan.price_kobo : 0;
                return (
                  <div key={plan.code}>
                    <dt>
                      {plan.days >= 365 ? 'One year' : `${plan.days} days`}
                      {saved > 0 && <small>{formatNaira(saved)} less than paying monthly</small>}
                    </dt>
                    <dd>{formatNaira(plan.price_kobo)}</dd>
                  </div>
                );
              })}
            </dl>
            <ul className="pr-perks">
              {planner.monthly_guest_limit && <li>{count(planner.monthly_guest_limit)} guests a month across your events</li>}
              {pricing.reminders_ready && (
                <li>An automatic reminder for the first {count(pricing.planner_reminder_limit)} guests of each event who haven’t replied</li>
              )}
              <li>No bidden mark, and the guest photo album on every event</li>
              <li>You send the invitations. Add “We send it for you” to any event at its usual price</li>
            </ul>
          </div>
        </section>
      )}

      <section className="fx-sec" aria-labelledby="pr-faq-h">
        <SectionHead id="pr-faq-h" label="Before you pay" title={<>Plain<br /><em>answers.</em></>} />
        <div className="fx-sec-bd fx-faq">
          {questions.map((item, i) => (
            <details key={item.q} open={i === 0}>
              <summary>
                <i>{String(i + 1).padStart(2, '0')}</i>
                <span>{item.q}</span>
              </summary>
              <p className="fx-faq-a">{item.a}</p>
            </details>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
