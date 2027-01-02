import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import NavBar from '@/components/NavBar';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { absoluteUrl, createPageMetadata } from '@/lib/seo';
import { Arrow, Lines } from '@/components/bidden/Editorial';

export const metadata = createPageMetadata({
  title: 'Features',
  description:
    'Personal invites by link or WhatsApp, RSVPs with meal choices and reminders, aso-ebi orders, a gift list, and QR check-in at the door.',
  path: '/features',
});

const CHAPTERS = [
  { id: 'design', n: '01', label: 'Design' },
  { id: 'guests', n: '02', label: 'Guests' },
  { id: 'replies', n: '03', label: 'Replies' },
  { id: 'aso-ebi', n: '04', label: 'Aso-ebi' },
  { id: 'gifts', n: '05', label: 'Gifts' },
  { id: 'arrival', n: '06', label: 'Arrival' },
] as const;

const EXTRAS = [
  { title: 'Your own artwork', body: 'Upload the invitation you already love, or start from one of our themes.' },
  { title: 'CSV import', body: 'Bring the whole guest list in at once, seats and tags included.' },
  { title: 'One QR per guest', body: 'Every invite carries its own code, so no two guests share an entry.' },
  { title: 'WhatsApp ready', body: 'Send each guest their own link, with the message already written.' },
  { title: 'Live attendance', body: 'Watch arrivals come in during the night, from any phone.' },
  { title: 'Staff PIN', body: 'Door staff check guests in behind a PIN, away from your dashboard.' },
] as const;

const OCCASIONS = [
  { src: '/loopwell-invites/01-wedding.webp', label: 'Weddings', alt: 'A wedding invite with a burgundy wax seal' },
  { src: '/loopwell-invites/02-birthday.webp', label: 'Birthdays', alt: 'A pink birthday invite' },
  { src: '/loopwell-invites/03-baby-shower.webp', label: 'Baby showers', alt: 'A cream baby shower invite' },
  { src: '/loopwell-invites/04-engagement.webp', label: 'Engagements', alt: 'A lilac engagement invite' },
  { src: '/loopwell-invites/05-graduation.webp', label: 'Graduations', alt: 'A gold graduation invite' },
  { src: '/loopwell-invites/06-christening.webp', label: 'Christenings', alt: 'A pale blue christening invite' },
] as const;

const GUESTS = [
  { name: 'Amara Okafor', seat: 'Table 4', tag: 'Family', state: 'Opened' },
  { name: 'Daniel Mensah', seat: 'Table 4', tag: 'Family', state: 'Opened' },
  { name: 'Ife Adeyemi', seat: 'Table 7', tag: 'Friends', state: 'Sent' },
  { name: 'Hannah Lucas', seat: 'Table 2', tag: 'VIP', state: 'Opened' },
  { name: 'Tobi Bakare', seat: 'Table 9', tag: 'Friends', state: 'Sent' },
] as const;

const DISHES = [
  { name: 'Jollof rice and grilled chicken', count: 62 },
  { name: 'Pounded yam and egusi', count: 40 },
  { name: 'Ofada rice and ayamase', count: 14 },
  { name: 'Still to choose', count: 4 },
] as const;

const ORDERS = [
  { name: 'Tobi Bakare', what: 'Lace, 5 yards', price: '₦65,000', state: 'Waiting' },
  { name: 'Hannah Lucas', what: 'Gele × 2', price: '₦30,000', state: 'Waiting' },
  { name: 'Daniel Mensah', what: 'Fila', price: '₦8,000', state: 'Paid' },
  { name: 'Ife Adeyemi', what: 'Lace, 5 yards', price: '₦65,000', state: 'Collected' },
] as const;

const GIFTS = [
  { name: 'Chief & Mrs Okafor', note: '“God bless your home.”', amount: '₦100,000', thanked: false },
  { name: 'Ife Adeyemi', note: 'Towards the honeymoon', amount: '₦50,000', thanked: false },
  { name: 'Hannah Lucas', note: 'Cash gift', amount: '₦20,000', thanked: true },
] as const;

export default function FeaturesPage() {
  return (
    <div className="bidden fx">
      <NavBar />

      <main>
        {/* ───── hero ───── */}
        <section className="fx-hero" aria-labelledby="fx-h1">
          <p className="fx-ghost" aria-hidden="true">
            Features
          </p>
          <div className="fx-hero-copy">
            <p className="fx-lbl">What&rsquo;s inside bidden</p>
            <h1 id="fx-h1" className="fx-hl">
              <Lines>
                One invite.
                <br />
                Every part of <em>the night.</em>
              </Lines>
            </h1>
            <p className="fx-lead">
              Design the card and send it to every guest by name. Then keep the replies, the meals, the
              aso-ebi and the gifts in one place, right up to the scan at the door.
            </p>
            <div className="fx-actions">
              <Link href="/signup" className="fx-pill">
                Create an event
                <Arrow />
              </Link>
              <Link href="/how-it-works" className="fx-link">
                See how it works
                <Arrow />
              </Link>
            </div>
          </div>
          <div className="fx-hero-fan" aria-hidden="true">
            <img src="/loopwell-invites/02-birthday.webp" alt="" className="fx-fan-c fx-fan-l" decoding="async" />
            <img src="/loopwell-invites/06-christening.webp" alt="" className="fx-fan-c fx-fan-r" decoding="async" />
            <img src="/loopwell-invites/01-wedding.webp" alt="" className="fx-fan-c fx-fan-m" decoding="async" />
          </div>
          <nav className="fx-chapters" aria-label="On this page">
            {CHAPTERS.map((c) => (
              <a key={c.id} href={`#${c.id}`}>
                <span>{c.n}</span>
                {c.label}
              </a>
            ))}
          </nav>
        </section>

        {/* ───── 01 design ───── */}
        <section id="design" className="fx-ch" aria-labelledby="fx-design-h">
          <div className="fx-ch-copy">
            <p className="fx-num">01</p>
            <p className="fx-lbl">Design</p>
            <h2 id="fx-design-h" className="fx-h2 fx-rv">
              <Lines>
                Your artwork,
                <br />
                <em>every guest&rsquo;s name.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              Upload the invitation you designed, then mark where the guest&rsquo;s name, seat and QR
              code should sit. bidden makes a personal copy for everyone on your list.
            </p>
            <ul className="fx-points">
              <li>Drag the name, tag and QR zones into place</li>
              <li>Use your own artwork or one of our themes</li>
              <li>Show your organiser branding if you want it</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-zones" aria-label="An invite with the guest name, table and QR code placed on it">
            <img src="/loopwell-invites/01-wedding.webp" alt="" decoding="async" loading="lazy" />
            <span className="fx-zone fx-zone-name">
              <small>Guest name</small>Amara Okafor
            </span>
            <span className="fx-zone fx-zone-seat">
              <small>Seat</small>Table 4
            </span>
            <span className="fx-zone fx-zone-qr">
              <QRCodeSVG value={absoluteUrl('/')} size={64} bgColor="transparent" fgColor="#2b1c24" />
            </span>
          </figure>
        </section>

        {/* ───── 02 guests ───── */}
        <section id="guests" className="fx-ch fx-ch-flip" aria-labelledby="fx-guests-h">
          <div className="fx-ch-copy">
            <p className="fx-num">02</p>
            <p className="fx-lbl">Guests</p>
            <h2 id="fx-guests-h" className="fx-h2 fx-rv">
              <Lines>
                One list,
                <br />
                <em>every invite sent.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              Import your guests from a spreadsheet or add them one by one. Each guest gets their own
              invite link, ready to share by WhatsApp, and you can see who has opened theirs.
            </p>
            <ul className="fx-points">
              <li>Import a CSV with seats and tags</li>
              <li>One invite, one link, one QR per guest</li>
              <li>Send by WhatsApp with the message written for you</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-list" aria-label="A guest list with seats, tags and whether each invite was opened">
            <div className="fx-list-hd">
              <span>Amara &amp; Daniel</span>
              <b>142 guests</b>
            </div>
            <ul>
              {GUESTS.map((g) => (
                <li key={g.name}>
                  <span className="fx-list-name">{g.name}</span>
                  <span className="fx-list-meta">
                    {g.seat} · {g.tag}
                  </span>
                  <span className={`fx-chip${g.state === 'Opened' ? ' is-on' : ''}`}>{g.state}</span>
                </li>
              ))}
            </ul>
            <div className="fx-list-ft">
              <span>Send all by WhatsApp</span>
              <Arrow />
            </div>
          </figure>
        </section>

        {/* ───── 03 replies: reminders and meals ───── */}
        <section id="replies" className="fx-ch" aria-labelledby="fx-replies-h">
          <div className="fx-ch-copy">
            <p className="fx-num">03</p>
            <p className="fx-lbl">Replies and meals</p>
            <h2 id="fx-replies-h" className="fx-h2 fx-rv">
              <Lines>
                Who&rsquo;s coming,
                <br />
                <em>and what they&rsquo;ll eat.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              Guests reply on their own invite, say how many are coming and choose from your menu. Your
              caterer gets the count, and you don&rsquo;t have to phone anyone for it.
            </p>
            <ul className="fx-points">
              <li>
                On paid plans, one WhatsApp or SMS reminder to guests who haven&rsquo;t replied, three
                days before. Move it or switch it off
              </li>
              <li>Up to 20 dishes, with one choice for each person in the party</li>
              <li>Allergies listed by name and table</li>
              <li>A meal list to download for your caterer</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-list" aria-label="Replies for an event: 126 of 142 guests have replied, a reminder is set, and meals are counted for the caterer">
            <div className="fx-list-hd">
              <span>Replies</span>
              <b>126 of 142</b>
            </div>
            <div className="fx-remind">
              <small>Next reminder</small>
              <p>3 days before, 10:00 am</p>
              <span>Goes to the 16 guests who haven&rsquo;t replied</span>
            </div>
            <p className="fx-list-sub">For your caterer</p>
            <ul className="fx-dishes">
              {DISHES.map((d) => (
                <li key={d.name}>
                  <span>{d.name}</span>
                  <b>{d.count}</b>
                </li>
              ))}
            </ul>
          </figure>
        </section>

        {/* ───── 04 aso-ebi ───── */}
        <section id="aso-ebi" className="fx-ch fx-ch-flip fx-ch-adire" aria-labelledby="fx-aso-h">
          <div className="fx-ch-copy">
            <p className="fx-num">04</p>
            <p className="fx-lbl">Aso-ebi</p>
            <h2 id="fx-aso-h" className="fx-h2 fx-rv">
              <Lines>
                Every yard,
                <br />
                <em>accounted for.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              List the lace, the gele and the fila with your prices, then share one link. Guests order
              for themselves and pay into your own bank account.
            </p>
            <ul className="fx-points">
              <li>A photo, a colour and a price for each item</li>
              <li>Guests tell you when they&rsquo;ve sent the transfer, and you mark it paid</li>
              <li>See who has paid and who has collected</li>
              <li>Set a last day for orders</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-list" aria-label="An aso-ebi order list with what has been paid, what is waiting and what has been collected">
            <div className="fx-list-hd">
              <span>Aso-ebi orders</span>
              <b>29 orders</b>
            </div>
            <dl className="fx-tiles">
              <div>
                <dt>Paid</dt>
                <dd>₦1,625,000</dd>
              </div>
              <div>
                <dt>Waiting</dt>
                <dd>₦95,000</dd>
              </div>
            </dl>
            <ul>
              {ORDERS.map((o) => (
                <li key={o.name}>
                  <span className="fx-list-name">{o.name}</span>
                  <span className="fx-list-meta">
                    {o.what} · {o.price}
                  </span>
                  <span className={`fx-chip${o.state === 'Waiting' ? '' : ' is-on'}`}>{o.state}</span>
                </li>
              ))}
            </ul>
            <div className="fx-list-ft">
              <span>Share on WhatsApp</span>
              <Arrow />
            </div>
          </figure>
        </section>

        {/* ───── 05 gifts ───── */}
        <section id="gifts" className="fx-ch" aria-labelledby="fx-gifts-h">
          <div className="fx-ch-copy">
            <p className="fx-num">05</p>
            <p className="fx-lbl">Gifts</p>
            <h2 id="fx-gifts-h" className="fx-h2 fx-rv">
              <Lines>
                Know who gave,
                <br />
                <em>thank them by name.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              Guests send a gift to your bank account with a message, any amount or towards something
              on your wishlist. You keep one list of what came in and who you still need to thank.
            </p>
            <ul className="fx-points">
              <li>A wishlist, a plain cash gift, or both</li>
              <li>Thank each person on WhatsApp, with the message written for you</li>
              <li>Only you and your team see who gave what, unless you turn on the gift wall</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-list" aria-label="A gift list showing what each guest gave and who has been thanked">
            <div className="fx-list-hd">
              <span>Gifts</span>
              <b>2 to thank</b>
            </div>
            <ul>
              {GIFTS.map((g) => (
                <li key={g.name}>
                  <span className="fx-list-name">{g.name}</span>
                  <span className="fx-list-meta">
                    {g.amount} · {g.note}
                  </span>
                  <span className={`fx-chip${g.thanked ? ' is-on' : ''}`}>{g.thanked ? 'Thanked' : 'To thank'}</span>
                </li>
              ))}
            </ul>
            <div className="fx-list-ft">
              <span>Thank on WhatsApp</span>
              <Arrow />
            </div>
          </figure>
        </section>

        {/* ───── 06 arrival ───── */}
        <section id="arrival" className="fx-ch fx-ch-flip" aria-labelledby="fx-arrival-h">
          <div className="fx-ch-copy">
            <p className="fx-num">06</p>
            <p className="fx-lbl">Arrival</p>
            <h2 id="fx-arrival-h" className="fx-h2 fx-rv">
              <Lines>
                A quiet door,
                <br />
                <em>no paper lists.</em>
              </Lines>
            </h2>
            <p className="fx-body">
              Guests show their invite, your staff scan it, and they&rsquo;re in. Check-in sits behind
              a PIN, and you watch arrivals come in live.
            </p>
            <ul className="fx-points">
              <li>Scan each guest&rsquo;s QR at the door</li>
              <li>A PIN keeps check-in for staff only</li>
              <li>Live arrivals on the host dashboard</li>
            </ul>
          </div>
          <figure className="fx-ch-art fx-door" aria-label="A check-in screen showing a guest checked in and 118 of 142 guests arrived">
            <div className="fx-door-scan">
              <QRCodeSVG value={absoluteUrl('/')} size={120} bgColor="transparent" fgColor="#2b1c24" />
              <span className="fx-door-ok">
                <svg viewBox="0 0 16 16" aria-hidden="true">
                  <path d="M3 8.5 6.5 12 13 4.5" />
                </svg>
              </span>
            </div>
            <p className="fx-door-who">Amara Okafor</p>
            <p className="fx-door-when">Checked in · 7:42 pm · Table 4</p>
            <div className="fx-door-count">
              <span>Arrived</span>
              <b>
                118 <small>/ 142</small>
              </b>
            </div>
            <div className="fx-door-bar">
              <i style={{ width: '83%' }} />
            </div>
          </figure>
        </section>

        {/* ───── extras ───── */}
        <section className="fx-extras" aria-labelledby="fx-extras-h">
          <div className="fx-extras-hd">
            <p className="fx-lbl">In every event</p>
            <h2 id="fx-extras-h" className="fx-h2 fx-rv">
              <Lines>
                The small things,
                <br />
                <em>already done.</em>
              </Lines>
            </h2>
          </div>
          <ol className="fx-extras-list">
            {EXTRAS.map((x, i) => (
              <li key={x.title}>
                <span className="fx-extras-n">{String(i + 1).padStart(2, '0')}</span>
                <h3>{x.title}</h3>
                <p>{x.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* ───── occasions ───── */}
        <section className="fx-occ" aria-labelledby="fx-occ-h">
          <div className="fx-occ-hd">
            <p className="fx-lbl">Made for</p>
            <h2 id="fx-occ-h" className="fx-h2 fx-rv">
              <Lines>
                Every day
                <br />
                <em>worth keeping.</em>
              </Lines>
            </h2>
          </div>
          <ul className="fx-occ-row">
            {OCCASIONS.map((o) => (
              <li key={o.label}>
                <img src={o.src} alt={o.alt} decoding="async" loading="lazy" />
                <span>{o.label}</span>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <PublicSiteFooter />
    </div>
  );
}
