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
