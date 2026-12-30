import Link from 'next/link';
import { PageHead, PageShell } from '@/components/bidden/Editorial';
import { supportEmail } from '@/lib/site';

type LegalSection = {
  title: string;
  paragraphs: readonly string[];
  bullets?: readonly string[];
};

type LegalPageShellProps = {
  eyebrow: string;
  title: string;
  description: string;
  lastUpdated: string;
  sections?: readonly LegalSection[];
  children?: React.ReactNode;
};

const LEGAL_LINKS = [
  { href: '/privacy', label: 'Privacy policy' },
  { href: '/terms', label: 'Terms of service' },
  { href: '/cookies', label: 'Cookie settings' },
];

const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export default function LegalPageShell({
  eyebrow,
  title,
  description,
  lastUpdated,
  sections = [],
  children,
}: LegalPageShellProps) {
  return (
    <PageShell>
      <PageHead ghost="Legal" label={eyebrow} title={title} lead={description} small>
        <p className="fx-head-meta">Last updated {lastUpdated}</p>
      </PageHead>

      <section className="fx-sec" aria-label={title}>
        <div className="fx-legal">
          <nav aria-label="Contents">
            {sections.length > 0 && (
              <ol className="fx-toc">
                {sections.map((section) => (
                  <li key={section.title}>
                    <a href={`#${slug(section.title)}`}>{section.title}</a>
                  </li>
                ))}
              </ol>
            )}
          </nav>

          <div className="fx-prose">
            {sections.map((section) => (
              <section key={section.title} id={slug(section.title)}>
                <h2>{section.title}</h2>
                {section.paragraphs.map((paragraph) => (
                  <p key={paragraph}>{paragraph}</p>
                ))}
                {section.bullets && section.bullets.length > 0 && (
                  <ul>
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            {children && <div className="fx-legal-extra">{children}</div>}

            <div className="fx-legal-ft">
              <p>
                Questions about these policies? Write to{' '}
                <a href={`mailto:${supportEmail}`}>{supportEmail}</a>.
              </p>
              <nav className="fx-jump" aria-label="Legal pages" style={{ borderTop: 0, paddingTop: 0, marginTop: '1.2rem' }}>
                {LEGAL_LINKS.map((link) => (
                  <Link key={link.href} href={link.href}>
                    {link.label}
                  </Link>
                ))}
              </nav>
            </div>
          </div>
        </div>
      </section>
    </PageShell>
  );
}
