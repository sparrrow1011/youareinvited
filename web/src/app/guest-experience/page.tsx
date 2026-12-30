import { QRCodeSVG } from 'qrcode.react';
import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { absoluteUrl, createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'Guest Invitation Experience',
  description:
    'Give guests a polished mobile invitation experience with personalized event details, shareable links, and QR access ready for venue arrival.',
  path: '/guest-experience',
  image: '/img/lady_standing.webp',
});

const JOURNEY = [
  { title: 'A personal invite arrives', body: 'Each guest gets their own link, with their name, seat and the event details already on the card.' },
  { title: 'They open it on their phone', body: 'No app and no sign-in. The invite opens in the browser and looks right on any screen.' },
  { title: 'They walk straight in', body: 'The same invite carries their QR code, so staff scan it at the door and they are checked in.' },
] as const;

const VALUES = [
  { title: 'Their name, on the card', body: 'Names, seats and tags are printed into the invitation itself, not added in a message underneath.' },
  { title: 'Made for phones', body: 'Guests can read the details and show their QR without downloading anything.' },
  { title: 'Easy to share', body: 'Links and WhatsApp messages are ready to send, so the invite reaches people the way they already talk.' },
  { title: 'Something to keep', body: 'The invitation stays online after the night, a small keepsake rather than a message that gets buried.' },
] as const;

export default function GuestExperiencePage() {
  return (
    <PageShell>
      <PageHead
        ghost="Guests"
        label="The guest experience"
        title={
          <>
            The invite is
            <br />
            <em>part of the night.</em>
          </>
        }
        lead="Your guests don’t get a plain link. They get a personal invitation, made from your design, that carries them from the first open to the front door."
        primary={{ href: '/signup', label: 'Create an event' }}
        secondary={{ href: '/how-it-works', label: 'How it works' }}
        art={
          <div className="fx-phone" aria-hidden="true">
            <div className="fx-phone-in">
              <div className="fx-inv">
                <img src="/loopwell-invites/01-wedding.webp" alt="" decoding="async" />
                <p className="fx-inv-to">You are invited</p>
                <p className="fx-inv-name">Amara Okafor</p>
                <p className="fx-inv-meta">
                  <span>Sat 14 June</span>
                  <span>Table 4</span>
                </p>
                <span className="fx-inv-qr">
                  <QRCodeSVG value={absoluteUrl('/guest-experience')} size={92} bgColor="#ffffff" fgColor="#2b1c24" level="M" />
                </span>
              </div>
            </div>
          </div>
        }
      />

      <section className="fx-sec" aria-labelledby="gx-journey">
        <SectionHead
          id="gx-journey"
          label="The guest’s journey"
          title={
            <>
              Three moments,
              <br />
              <em>no confusion.</em>
            </>
          }
          body="A clear invite means fewer questions before the day and a calmer door on the night."
        />
        <ol className="fx-steps fx-sec-bd">
          {JOURNEY.map((s) => (
            <li key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="fx-sec fx-sec-paper" aria-labelledby="gx-values">
        <SectionHead
          id="gx-values"
          label="What guests notice"
          title={
            <>
              Small touches,
              <br />
              <em>made for them.</em>
            </>
          }
        />
        <ul className="fx-notes fx-sec-bd" style={{ ['--cols' as string]: 4 }}>
          {VALUES.map((v, i) => (
            <li key={v.title}>
              <span className="fx-extras-n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{v.title}</h3>
              <p>{v.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
