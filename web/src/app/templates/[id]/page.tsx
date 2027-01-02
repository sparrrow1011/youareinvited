import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Arrow, Lines, PageHead, PageShell } from '@/components/bidden/Editorial';
import ThemeRenderer from '@/components/ThemeRenderer';
import { createPageMetadata } from '@/lib/seo';
import { THEMES, getTheme } from '@/themes';
import { getThemeSamplePhotos, getThemeSampleProps } from '@/themes/samples';

export function generateStaticParams() {
  return THEMES.map((theme) => ({ id: theme.id }));
}

export function generateMetadata({ params }: { params: { id: string } }) {
  const theme = getTheme(params.id);
  return createPageMetadata({
    title: theme ? `${theme.name} Template` : 'Template',
    description: theme?.description ?? 'Preview a bidden invitation template.',
    path: `/templates/${params.id}`,
  });
}

export default function TemplatePreviewPage({ params }: { params: { id: string } }) {
  const theme = getTheme(params.id);
  const sample = getThemeSampleProps(params.id);

  if (!theme || !sample) {
    notFound();
  }

  return (
    <PageShell>
      <PageHead
        ghost="Preview"
        label="Template preview"
        title={theme.name}
        lead={theme.description}
        primary={{ href: '/signup', label: 'Use this style' }}
        secondary={{ href: '/templates', label: 'All templates' }}
        small
      />

      <section className="fx-sec" aria-labelledby="tp-sample">
        <div className="fx-grid2" style={{ alignItems: 'center' }}>
          <div className="fx-phone">
            <div className="fx-phone-in">
              <div className="fx-phone-scroll">
                <ThemeRenderer themeId={theme.id} props={{ ...sample, ...getThemeSamplePhotos(theme.id) }} />
              </div>
            </div>
          </div>

          <div>
            <p className="fx-lbl">Sample event</p>
            <h2 id="tp-sample" className="fx-h2 fx-rv">
              <Lines>
                {sample.eventName}
              </Lines>
            </h2>
            <dl className="fx-dl" style={{ marginTop: '2rem' }}>
              <dt>Guest</dt>
              <dd>{sample.inviteeName}</dd>
              <dt>Date</dt>
              <dd>{sample.eventDate}</dd>
              {sample.time && (
                <>
                  <dt>Time</dt>
                  <dd>{sample.time}</dd>
                </>
              )}
              {sample.location && (
                <>
                  <dt>Venue</dt>
                  <dd>{sample.location}</dd>
                </>
              )}
            </dl>
            <ul className="fx-points">
              <li>This is the page a guest sees when they open their invite link.</li>
              <li>Real events can add your own artwork, each guest’s name, seat and tag.</li>
              <li>Every guest’s invite carries its own QR code for the door.</li>
            </ul>
            <div className="fx-actions">
              <Link href="/signup" className="fx-pill">
                Create an event
                <Arrow />
              </Link>
              <Link href="/templates" className="fx-link">
                Back to templates
                <Arrow />
              </Link>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
