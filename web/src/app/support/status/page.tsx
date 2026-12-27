import { PageHead, PageShell, SectionHead } from '@/components/bidden/Editorial';
import { createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'System Status',
  description: 'A simple status board for bidden services, checked by our team before your event.',
  path: '/support/status',
});

const STATUS_ITEMS = [
  { name: 'Host web app', watch: false, note: 'Dashboard, event editing and invitation pages are available.' },
  { name: 'Sign-in and API', watch: false, note: 'Log-in, event loading and guest actions are responding normally.' },
  { name: 'QR check-in', watch: false, note: 'The staff PIN, QR links and guest check-in are available.' },
  { name: 'Invite images', watch: true, note: 'Template uploads and generated invite images are being watched closely.' },
] as const;

const NOTES = [
  { title: 'No active incidents', body: 'Our team updates this board by hand whenever there is an important change to the service.' },
  { title: 'Before a live event', body: 'Open one sample invite, check the QR reaches the staff page, and make sure your door team can sign in.' },
] as const;

export default function SupportStatusPage() {
  return (
    <PageShell>
      <PageHead
        ghost="Status"
        label="System status"
        title={
          <>
            All core services
            <br />
            <em>are running.</em>
          </>
        }
        lead="A quick readiness board to check before you send invites or open the door on the night."
        primary={{ href: '/support#contact', label: 'Contact support' }}
        secondary={{ href: '/support', label: 'Back to support' }}
        small
      />

      <section className="fx-sec" aria-labelledby="st-services">
        <SectionHead id="st-services" label="Services" title={<em>Right now</em>} />
        <ul className="fx-status fx-sec-bd">
          {STATUS_ITEMS.map((item) => (
            <li key={item.name}>
              <h3>{item.name}</h3>
              <p>{item.note}</p>
              <span className={`fx-state${item.watch ? ' is-watch' : ''}`}>{item.watch ? 'Monitoring' : 'Operational'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="fx-sec fx-sec-paper" aria-labelledby="st-notes">
        <SectionHead id="st-notes" label="Notes" title={<em>Recent updates</em>} />
        <ul className="fx-notes fx-sec-bd" style={{ ['--cols' as string]: 2 }}>
          {NOTES.map((n) => (
            <li key={n.title}>
              <h3>{n.title}</h3>
              <p>{n.body}</p>
            </li>
          ))}
        </ul>
      </section>
    </PageShell>
  );
}
