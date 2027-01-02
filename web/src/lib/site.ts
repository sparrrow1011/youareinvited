/**
 * The site's public address, in one place.
 *
 * bidden.live and the old domain both work. These values decide which one we
 * print in canonical tags, the sitemap, sample QR codes and support links. To
 * switch, set NEXT_PUBLIC_SITE_URL and NEXT_PUBLIC_SUPPORT_EMAIL and redeploy.
 * Steps: docs/DOMAIN_MOVE.md.
 */
export const LEGACY_SITE_ORIGIN = 'https://youare-invited.com';

export const siteUrl = new URL(process.env.NEXT_PUBLIC_SITE_URL || LEGACY_SITE_ORIGIN);

export const absoluteUrl = (path = '/') => new URL(path, siteUrl).toString();

export const supportEmail = process.env.NEXT_PUBLIC_SUPPORT_EMAIL || 'support@bidden.live';

/** bidden's own social accounts: the site footers and the search-engine data use this list. */
export const socialLinks = [
  { name: 'Instagram', href: 'https://www.instagram.com/bidden.live/' },
  { name: 'Facebook', href: 'https://www.facebook.com/biddenlive/' },
  { name: 'TikTok', href: 'https://www.tiktok.com/@bidden.live' },
  { name: 'Pinterest', href: 'https://www.pinterest.com/biddenlive/' },
  { name: 'X', href: 'https://x.com/biddenlive' },
] as const;

/**
 * The company that runs bidden, named in the Privacy Policy and Terms. Set
 * NEXT_PUBLIC_LEGAL_NAME, NEXT_PUBLIC_LEGAL_RC and NEXT_PUBLIC_LEGAL_ADDRESS once
 * the Nigerian company is registered, and NEXT_PUBLIC_PRIVACY_EMAIL once a data
 * protection officer has their own address. Until then the pages say so plainly.
 */
export const legalEntity = {
  name: process.env.NEXT_PUBLIC_LEGAL_NAME || '',
  rcNumber: process.env.NEXT_PUBLIC_LEGAL_RC || '',
  address: process.env.NEXT_PUBLIC_LEGAL_ADDRESS || '',
};

export const privacyEmail = process.env.NEXT_PUBLIC_PRIVACY_EMAIL || supportEmail;

/** "bidden is run by …" for the legal pages. */
export const operatorSentence = (): string => {
  const { name, rcNumber, address } = legalEntity;
  if (!name) {
    return 'bidden is being registered as a Nigerian company. Until that is complete, bidden is run by its founders, and this page will name the company, its registration number and address as soon as it is registered.';
  }
  const rc = rcNumber ? ` (RC ${rcNumber})` : '';
  const at = address ? `, ${address}` : '';
  return `bidden is a trading name of ${name}${rc}${at}. On this page, "bidden", "we" and "us" mean ${name}.`;
};
