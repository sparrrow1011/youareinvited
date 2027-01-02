import Link from 'next/link';
import Wordmark from '@/components/bidden/Wordmark';
import SocialLinks from '@/components/SocialLinks';

type PublicSiteFooterProps = {
  id?: string;
  className?: string;
};

const COLUMNS = [
  {
    title: 'Platform',
    links: [
      { label: 'Features', href: '/features' },
      { label: 'How it works', href: '/how-it-works' },
      { label: 'Templates', href: '/templates' },
      { label: 'Pricing', href: '/pricing' },
      { label: 'Guest experience', href: '/guest-experience' },
    ],
  },
  {
    title: 'Resources',
    links: [
      { label: 'FAQ', href: '/faq' },
      { label: 'CSV import guide', href: '/csv-import-guide' },
      { label: 'Template design guide', href: '/template-design-guide' },
      { label: 'Support centre', href: '/support' },
      { label: 'Status', href: '/support/status' },
    ],
  },
  {
    title: 'Get started',
    links: [
      { label: 'Create an event', href: '/signup' },
      { label: 'Log in', href: '/login' },
      { label: 'Contact sales', href: '/support' },
    ],
  },
] as const;

/** bidden site footer, matching the homepage footer. */
export default function PublicSiteFooter({ id, className = '' }: PublicSiteFooterProps) {
  return (
    <footer id={id} className={`bd-ft ${className}`.trim()} aria-labelledby="bd-ft-h">
      <h2 id="bd-ft-h" className="sr-only">
        Site footer
      </h2>
      <div className="bd-ft-top">
        <div className="bd-ft-brand">
          <Link href="/" className="bd-ft-logo" aria-label="bidden, home">
            <Wordmark className="bd-wm" />
          </Link>
          <p>Sealed by hand. Opened online.</p>
          <SocialLinks />
        </div>
        {COLUMNS.map((col) => (
          <nav key={col.title} className="bd-ft-col" aria-label={col.title}>
            <h3>{col.title}</h3>
            <ul>
              {col.links.map((l) => (
                <li key={l.label}>
                  <Link href={l.href}>{l.label}</Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      <div className="bd-ft-bot">
        <p>© {new Date().getFullYear()} bidden</p>
        <nav aria-label="Legal">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/cookies">Cookies</Link>
        </nav>
      </div>
      <Wordmark className="bd-ft-giant" accent="#006B5F" />
    </footer>
  );
}
