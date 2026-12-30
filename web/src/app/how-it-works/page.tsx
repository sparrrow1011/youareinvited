import { QRCodeSVG } from 'qrcode.react';
import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { absoluteUrl, createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'How Digital Invitations Work',
  description:
    'See how bidden connects event setup, invitation design, guest sharing, QR verification, and arrival tracking in one workflow.',
  path: '/how-it-works',
});

const STEPS = [
  { title: 'Create the event', body: 'Give it a name, a date and a place. That is the whole set-up, and you can change any of it later.' },
  { title: 'Bring your design', body: 'Upload the invitation you made, or pick one of our themes. Mark where each guest’s name, seat and QR code should sit.' },
  { title: 'Add your guests', body: 'Type them in or import a spreadsheet. bidden makes a personal invite for every name, each with its own QR code.' },
  { title: 'Send the invites', body: 'Share each guest’s link by WhatsApp with the message already written, or copy the links and send them your way.' },
  { title: 'Welcome them in', body: 'Door staff open the check-in page behind a PIN and scan each guest’s QR. No paper list, no queue at the door.' },
  { title: 'Watch the night', body: 'Arrivals appear on your dashboard as they happen, so you always know who is in the room.' },
] as const;

const WHY = [
  { title: 'One place, not five tools', body: 'The design, the guest list, the QR codes and the door all share the same event, so nothing has to be copied across.' },
  { title: 'Made for hosts and their teams', body: 'You stay in charge, guests get a lovely invite, and the people on the door get a check-in that just works.' },
  { title: 'Feels like the occasion', body: 'The first thing guests see is your invitation, with their name on it. The rest stays quietly out of the way.' },
] as const;

export default function HowItWorksPage() {
  return (
    <PageShell>
      <PageHead
        ghost="Six steps"
        label="How it works"
        title={
          <>
            From a blank page
            <br />
            <em>to the last guest.</em>
          </>
        }
        lead="bidden keeps the invitation and the guest list in one place, so the card you design is the same one that gets your guests through the door."
        primary={{ href: '/signup', label: 'Create an event' }}
        secondary={{ href: '/features', label: 'See the features' }}
        art={
          <div className="fx-door" aria-hidden="true">
            <div className="fx-door-scan">
              <QRCodeSVG value={absoluteUrl('/how-it-works')} size={120} bgColor="transparent" fgColor="#2b1c24" level="M" />
              <span className="fx-door-ok">
                <svg viewBox="0 0 20 20">
                  <path d="M5 10.5 8.5 14 15 6.5" />
                </svg>
              </span>
            </div>
            <p className="fx-door-who">Daniel Mensah</p>
            <p className="fx-door-when">Checked in · 7:51 pm · Table 4</p>
            <div className="fx-door-count">
              <span>Arrived</span>
              <b>
                119 <small>/ 142</small>
              </b>
            </div>
            <div className="fx-door-bar">
              <i style={{ width: '84%' }} />
            </div>
          </div>
        }
      />

      <section className="fx-sec" aria-labelledby="hiw-steps">
        <SectionHead
          id="hiw-steps"
          label="The steps"
          title={
            <>
              Six steps,
              <br />
              <em>one evening.</em>
            </>
          }
          body="Most hosts set up an event in an afternoon. Here is what happens, in order."
        />
        <ol className="fx-steps fx-sec-bd">
          {STEPS.map((s) => (
            <li key={s.title}>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="fx-sec fx-sec-paper" aria-labelledby="hiw-why">
        <SectionHead
          id="hiw-why"
          label="Why it works"
          title={
            <>
              The invite and the door,
              <br />
              <em>in one place.</em>
            </>
          }
        />
        <ul className="fx-notes fx-sec-bd">
          {WHY.map((w, i) => (
            <li key={w.title}>
              <span className="fx-extras-n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{w.title}</h3>
              <p>{w.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
