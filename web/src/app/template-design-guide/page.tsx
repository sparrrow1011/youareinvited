import { QRCodeSVG } from 'qrcode.react';
import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { GUIDE_CARDS } from '@/app/support/content';
import { absoluteUrl, createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'Template Design Guide',
  description: 'How to design an invitation background that still looks right once each guest’s name, seat and QR code are added.',
  path: '/template-design-guide',
});

const templateGuide = GUIDE_CARDS.find((guide) => guide.id === 'template-guide');

const PRINCIPLES = [
  { title: 'Leave the space clear', body: 'Keep calm areas where the name, seat and QR code will sit, so the finished invite never looks crowded.' },
  { title: 'Design for a phone', body: 'Most guests open their invite on a phone. Tiny type, busy edges and low contrast are the first things to suffer.' },
  { title: 'Plan for long names', body: 'Names vary a lot in length. Give the name area room for “Bo” and for “Oluwaseun Adebayo-Williams”.' },
] as const;

const AVOID = [
  'Small decorative lettering where guest details need to go.',
  'Important artwork or text right at the edges of the image.',
  'A busy pattern directly behind the QR code.',
  'Low-resolution files that turn soft once invites are made.',
] as const;

export default function TemplateDesignGuidePage() {
  if (!templateGuide) {
    throw new Error('Template guide content is missing.');
  }

  return (
    <PageShell>
      <PageHead
        ghost="Design"
        label="Template design guide"
        title={
          <>
            Leave room
            <br />
            <em>for every name.</em>
          </>
        }
        lead="A good invitation background is beautiful on its own and still balanced once each guest’s details and QR code are placed on it."
        primary={{ href: '/signup', label: 'Create an event' }}
        secondary={{ href: '/templates', label: 'Browse templates' }}
        art={
          <figure className="fx-zones" style={{ position: 'relative', margin: 0 }} aria-label="An invite showing where the name, seat and QR code go">
            <img src="/loopwell-invites/04-engagement.webp" alt="" decoding="async" />
            <span className="fx-zone fx-zone-name">
              <small>Guest name</small>Oluwaseun A.
            </span>
            <span className="fx-zone fx-zone-seat">
              <small>Seat</small>Table 12
            </span>
            <span className="fx-zone fx-zone-qr">
              <QRCodeSVG value={absoluteUrl('/template-design-guide')} size={54} bgColor="transparent" fgColor="#2b1c24" level="L" />
            </span>
          </figure>
        }
      />

      <section className="fx-sec" aria-labelledby="tg-steps">
        <SectionHead
          id="tg-steps"
          label="Set-up"
          title={
            <>
              Four steps
              <br />
              <em>to your own card.</em>
            </>
          }
          body="Upload the artwork, mark the zones, and bidden makes a personal copy for each guest."
        />
        <ol className="fx-steps fx-steps-plain fx-sec-bd">
          {templateGuide.steps.map((step) => (
            <li key={step}>
              <p>{step}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="fx-sec fx-sec-paper" aria-labelledby="tg-principles">
        <SectionHead
          id="tg-principles"
          label="Good practice"
          title={
            <>
              Balanced, flexible,
              <br />
              <em>easy to read.</em>
            </>
          }
        />
        <ul className="fx-notes fx-sec-bd">
          {PRINCIPLES.map((p, i) => (
            <li key={p.title}>
              <span className="fx-extras-n">{String(i + 1).padStart(2, '0')}</span>
              <h3>{p.title}</h3>
              <p>{p.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section className="fx-sec" aria-labelledby="tg-avoid">
        <SectionHead
          id="tg-avoid"
          label="Avoid these"
          title={
            <>
              Don’t crowd
              <br />
              <em>the details.</em>
            </>
          }
        />
        <ul className="fx-notes fx-notes-warn fx-sec-bd" style={{ ['--cols' as string]: 2 }}>
          {AVOID.map((item) => (
            <li key={item}>
              <p style={{ marginTop: 0 }}>{item}</p>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
