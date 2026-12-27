import { PageHead, PageShell } from '@/components/bidden/Editorial';
import { FAQ_ITEMS } from '@/app/support/content';
import { createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'FAQ',
  description: 'Answers to the setup, sharing and event-day questions hosts ask most about bidden invitations and QR check-in.',
  path: '/faq',
});

export default function FaqPage() {
  return (
    <PageShell>
      <PageHead
        ghost="Questions"
        label="Frequently asked"
        title={
          <>
            Good questions,
            <br />
            <em>short answers.</em>
          </>
        }
        lead="The things hosts ask most before they send invites, test the door, or go live with guests."
        primary={{ href: '/support', label: 'Open support' }}
        secondary={{ href: '/signup', label: 'Create an event' }}
      />

      <section className="fx-sec" aria-label="Questions">
        <div className="fx-faq">
          {FAQ_ITEMS.map((item, i) => (
            <details key={item.question} open={i === 0}>
              <summary>
                <i>{String(i + 1).padStart(2, '0')}</i>
                <span>{item.question}</span>
              </summary>
              <p className="fx-faq-a">{item.answer}</p>
            </details>
          ))}
        </div>
      </section>
    </PageShell>
  );
}
