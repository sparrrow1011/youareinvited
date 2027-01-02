import type { Metadata } from 'next';
import { absoluteUrl, siteUrl, socialLinks } from './site';

export { absoluteUrl, siteUrl };

export const siteName = 'bidden';

export const defaultTitle = 'bidden: invites, RSVPs & gate check-in for Nigerian events';

export const defaultDescription =
  "Send digital invitations for weddings, owambe, naming and birthdays by WhatsApp or SMS. Track RSVPs on each guest's page and check guests in at the gate by QR.";

// The link preview image (1200x630) shown when a bidden page is shared.
export const ogImage = {
  url: '/img/og-bidden.png',
  width: 1200,
  height: 630,
  alt: 'bidden invitation on a phone: guest RSVP buttons and a QR gate pass',
};

export const seoKeywords = [
  'digital invitations',
  'online invitations',
  'event invitations',
  'wedding invitations',
  'birthday invitations',
  'QR code check-in',
  'guest list management',
  'event RSVP',
];

export const publicRoutes = [
  { path: '/', priority: 1 },
  { path: '/features', priority: 0.9 },
  { path: '/how-it-works', priority: 0.85 },
  { path: '/templates', priority: 0.85 },
  { path: '/pricing', priority: 0.85 },
  { path: '/guest-experience', priority: 0.8 },
  { path: '/faq', priority: 0.7 },
  { path: '/support', priority: 0.65 },
  { path: '/support/status', priority: 0.5 },
  { path: '/csv-import-guide', priority: 0.55 },
  { path: '/template-design-guide', priority: 0.55 },
  { path: '/privacy', priority: 0.3 },
  { path: '/terms', priority: 0.3 },
  { path: '/cookies', priority: 0.3 },
  { path: '/signup', priority: 0.75 },
  { path: '/login', priority: 0.35 },
] as const;

type SeoMetadataInput = {
  title: string;
  description: string;
  path: string;
  image?: string;
};

export function createPageMetadata({
  title,
  description,
  path,
  image = ogImage.url,
}: SeoMetadataInput): Metadata {
  const url = absoluteUrl(path);
  const imageUrl = absoluteUrl(image);

  return {
    title,
    description,
    alternates: { canonical: url },
    keywords: seoKeywords,
    openGraph: {
      title,
      description,
      url,
      siteName,
      type: 'website',
      images: [
        {
          url: imageUrl,
          width: ogImage.width,
          height: ogImage.height,
          alt: image === ogImage.url ? ogImage.alt : `${siteName} digital invitation platform`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: [imageUrl],
    },
  };
}

export const organizationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'Organization',
  name: siteName,
  url: siteUrl.toString(),
  description: defaultDescription,
  sameAs: socialLinks.map((link) => link.href),
};

export const websiteJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebSite',
  name: siteName,
  url: siteUrl.toString(),
};

export const softwareApplicationJsonLd = {
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: siteName,
  applicationCategory: 'EventManagementApplication',
  operatingSystem: 'Web',
  url: siteUrl.toString(),
  description: defaultDescription,
};
