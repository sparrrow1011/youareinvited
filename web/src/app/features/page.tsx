import Link from 'next/link';
import { QRCodeSVG } from 'qrcode.react';
import NavBar from '@/components/NavBar';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import { createPageMetadata } from '@/lib/seo';
import { Arrow, Lines } from '@/components/bidden/Editorial';

export const metadata = createPageMetadata({
  title: 'Features',
  description:
    'Design your own invitation, send every guest a personal invite by link or WhatsApp, and check them in at the door with a QR code. Live attendance for the host.',
  path: '/features',
});

const CHAPTERS = [
  { id: 'design', n: '01', label: 'Design' },
  { id: 'guests', n: '02', label: 'Guests' },
  { id: 'arrival', n: '03', label: 'Arrival' },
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
              Design the card, send it to every guest by name, and welcome them at the door with a
              scan. The whole evening, kept in one place.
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
              <QRCodeSVG value="https://youare-invited.com/" size={64} bgColor="transparent" fgColor="#2b1c24" />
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

        {/* ───── 03 arrival ───── */}
        <section id="arrival" className="fx-ch" aria-labelledby="fx-arrival-h">
          <div className="fx-ch-copy">
            <p className="fx-num">03</p>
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
              <QRCodeSVG value="https://youare-invited.com/" size={120} bgColor="transparent" fgColor="#2b1c24" />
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
