import { socialLinks } from '@/lib/site';

/*
 * bidden's social accounts as a row of icons. Styles: public/bidden/shell.css
 * (.bd-social). The static homepage (public/loopwell.html) carries the same
 * markup, so change both together.
 */

const ICONS: Record<(typeof socialLinks)[number]['name'], JSX.Element> = {
  Instagram: (
    <g fill="none" stroke="currentColor" strokeWidth="1.8">
      <rect x="3" y="3" width="18" height="18" rx="5" />
      <circle cx="12" cy="12" r="4.2" />
      <circle cx="17.4" cy="6.6" r="1.1" fill="currentColor" stroke="none" />
    </g>
  ),
  Facebook: (
    <path
      fill="currentColor"
      d="M13.5 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.8v3h2.6V21h3.1Z"
    />
  ),
  TikTok: (
    <path
      fill="currentColor"
      d="M16.6 3h-3.1v12.2a2.7 2.7 0 1 1-2.7-2.7c.3 0 .6 0 .8.1V9.4a5.9 5.9 0 1 0 5 5.8V9.1a7.6 7.6 0 0 0 4.4 1.4V7.4c-2.4 0-4.4-2-4.4-4.4Z"
    />
  ),
  Pinterest: (
    <path
      fill="currentColor"
      d="M12 2a10 10 0 0 0-3.6 19.3c-.1-.8-.2-2 0-2.9l1.2-5s-.3-.6-.3-1.5c0-1.4.8-2.4 1.8-2.4.8 0 1.2.6 1.2 1.4 0 .8-.5 2.1-.8 3.2-.2 1 .5 1.8 1.5 1.8 1.8 0 3.2-1.9 3.2-4.6 0-2.4-1.7-4.1-4.2-4.1-2.9 0-4.5 2.1-4.5 4.4 0 .9.3 1.8.8 2.3.1.1.1.2.1.3l-.3 1.2c0 .2-.2.3-.4.2-1.3-.6-2.1-2.5-2.1-4 0-3.3 2.4-6.3 6.9-6.3 3.6 0 6.4 2.6 6.4 6 0 3.6-2.3 6.5-5.4 6.5-1.1 0-2.1-.6-2.4-1.2l-.7 2.5c-.2.9-.9 2.1-1.3 2.8A10 10 0 1 0 12 2Z"
    />
  ),
  X: (
    <path
      fill="currentColor"
      d="M17.2 3h3l-6.6 7.6L21.4 21h-6.1l-4.8-6.3L5 21H2l7.1-8.1L1.6 3h6.2l4.3 5.7L17.2 3Zm-1 16.2h1.7L7 4.7H5.2l11 14.5Z"
    />
  ),
};

export default function SocialLinks() {
  return (
    <ul className="bd-social" aria-label="bidden on social media">
      {socialLinks.map(({ name, href }) => (
        <li key={name}>
          <a href={href} target="_blank" rel="noopener noreferrer" aria-label={`bidden on ${name}`} title={name}>
            <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
              {ICONS[name]}
            </svg>
          </a>
        </li>
      ))}
    </ul>
  );
}
