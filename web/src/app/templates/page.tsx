import Link from 'next/link';
import { Arrow, Lines, PageHead, PageShell } from '@/components/bidden/Editorial';
import ThemeCardPreview from '@/components/ThemeCardPreview';
import { createPageMetadata } from '@/lib/seo';
import { OCCASION_FILTERS, themesFor } from '@/themes';
import { getThemeSampleData, getThemeSampleProps } from '@/themes/samples';

export const metadata = createPageMetadata({
  title: 'Digital Invitation Templates',
  description:
    'Digital invitation templates for weddings, traditional engagements, owambe parties, naming ceremonies, thanksgiving services and celebrations of life.',
  path: '/templates',
  image: '/img/theme.png',
});

export default function TemplatesPage({ searchParams }: { searchParams?: { occasion?: string } }) {
  const wanted = searchParams?.occasion ?? '';
  const occasion = OCCASION_FILTERS.some((o) => o.id === wanted) ? wanted : '';
  const themes = themesFor(occasion);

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
        <nav className="fx-filters" aria-label="Filter templates by occasion">
          <Link href="/templates" className={`fx-filter${occasion ? '' : ' is-on'}`} aria-current={occasion ? undefined : 'page'} scroll={false}>
            All
          </Link>
          {OCCASION_FILTERS.map((item) => (
            <Link
              key={item.id}
              href={`/templates?occasion=${item.id}`}
              className={`fx-filter${occasion === item.id ? ' is-on' : ''}`}
              aria-current={occasion === item.id ? 'page' : undefined}
              scroll={false}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        <div className="fx-tpls">
          {themes.map((theme, i) => {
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
