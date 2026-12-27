import Link from 'next/link';
import { Arrow, Lines, PageHead, PageShell } from '@/components/bidden/Editorial';
import ThemeCardPreview from '@/components/ThemeCardPreview';
import { createPageMetadata } from '@/lib/seo';
import { THEMES } from '@/themes';
import { getThemeSampleData, getThemeSampleProps } from '@/themes/samples';

export const metadata = createPageMetadata({
  title: 'Digital Invitation Templates',
  description:
    'Browse digital invitation templates for weddings, birthdays, and private events, then create a personalized guest invite experience.',
  path: '/templates',
  image: '/img/theme.png',
});

export default function TemplatesPage() {
  return (
    <PageShell>
      <PageHead
        ghost="Templates"
        label="Template gallery"
        title={
          <>
            Pick a mood,
            <br />
            <em>make it yours.</em>
          </>
        }
        lead="Each theme is the page your guests open from their invite link. Preview one, then use it as it is or add your own artwork on top."
        primary={{ href: '/signup', label: 'Create an event' }}
        secondary={{ href: '/template-design-guide', label: 'Design your own' }}
      />

      <section className="fx-sec" aria-label="Themes">
        <div className="fx-tpls">
          {THEMES.map((theme, i) => {
            const sample = getThemeSampleProps(theme.id);
            return (
              <article key={theme.id} className="fx-tpl">
                <div className="fx-tpl-art">
                  <ThemeCardPreview
                    themeId={theme.id}
                    themeName={theme.name}
                    accentColor={theme.accentColor}
                    previewEventName={sample?.eventName ?? theme.name}
                    previewThemeData={getThemeSampleData(theme.id)}
                  />
                </div>
                <div className="fx-tpl-body">
                  <p className="fx-tpl-n" aria-hidden="true">{String(i + 1).padStart(2, '0')}</p>
                  <p className="fx-lbl">Theme</p>
                  <h2 className="fx-h2 fx-rv">
                    <Lines>{theme.name}</Lines>
                  </h2>
                  <p className="fx-body">{theme.description}</p>
                  {sample && (
                    <dl className="fx-dl">
                      <dt>Sample</dt>
                      <dd>{sample.eventName}</dd>
                      <dt>Date</dt>
                      <dd>{sample.eventDate}</dd>
                      {sample.location && (
                        <>
                          <dt>Venue</dt>
                          <dd>{sample.location}</dd>
                        </>
                      )}
                    </dl>
                  )}
                  <div className="fx-actions">
                    <Link href={`/templates/${theme.id}`} className="fx-pill">
                      Preview
                      <Arrow />
                    </Link>
                    <Link href="/signup" className="fx-link">
                      Use this style
                      <Arrow />
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      </section>
    </PageShell>
  );
}
