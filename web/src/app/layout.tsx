import type { Metadata } from 'next';
import localFont from 'next/font/local';
import GoogleAuthProvider from '@/components/GoogleAuthProvider';
import { DialogProvider } from '@/components/DialogProvider';
import {
  defaultDescription,
  organizationJsonLd,
  seoKeywords,
  siteName,
  siteUrl,
  softwareApplicationJsonLd,
  websiteJsonLd,
} from '@/lib/seo';
import PageTransitions from '@/components/bidden/PageTransitions';
import './globals.css';

// Fonts are self-hosted from the @fontsource-variable packages so builds never
// download from Google Fonts (those downloads failed now and then and broke
// the build). Each file is a variable font, so every weight comes from it.
const notoSerif = localFont({
  src: [
    { path: '../../node_modules/@fontsource-variable/noto-serif/files/noto-serif-latin-wght-normal.woff2', weight: '100 900', style: 'normal' },
    { path: '../../node_modules/@fontsource-variable/noto-serif/files/noto-serif-latin-wght-italic.woff2', weight: '100 900', style: 'italic' },
  ],
  variable: '--font-noto-serif',
  adjustFontFallback: 'Times New Roman',
  fallback: ['Georgia', 'serif'],
});

const manrope = localFont({
  src: '../../node_modules/@fontsource-variable/manrope/files/manrope-latin-wght-normal.woff2',
  weight: '200 800',
  variable: '--font-manrope',
  fallback: ['system-ui', 'sans-serif'],
});

// bidden brand fonts, used by pages that opt into the `.bidden` theme.
const newsreader = localFont({
  src: [
    { path: '../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-normal.woff2', weight: '200 800', style: 'normal' },
    { path: '../../node_modules/@fontsource-variable/newsreader/files/newsreader-latin-wght-italic.woff2', weight: '200 800', style: 'italic' },
  ],
  variable: '--font-newsreader',
  adjustFontFallback: 'Times New Roman',
  fallback: ['Georgia', 'serif'],
});

const josefin = localFont({
  src: '../../node_modules/@fontsource-variable/josefin-sans/files/josefin-sans-latin-wght-normal.woff2',
  weight: '100 700',
  variable: '--font-josefin',
  fallback: ['system-ui', 'sans-serif'],
});

export const metadata: Metadata = {
  metadataBase: siteUrl,
  title: {
    default: 'bidden | Digital Invitations With QR Check-In',
    template: `%s | ${siteName}`,
  },
  description: defaultDescription,
  applicationName: siteName,
  keywords: seoKeywords,
  authors: [{ name: siteName }],
  creator: siteName,
  publisher: siteName,
  alternates: {
    canonical: '/',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-image-preview': 'large',
      'max-snippet': -1,
      'max-video-preview': -1,
    },
  },
  openGraph: {
    title: 'bidden | Digital Invitations With QR Check-In',
    description: defaultDescription,
    url: '/',
    siteName,
    type: 'website',
    images: [
      {
        url: '/img/event.jpg',
        width: 1200,
        height: 630,
        alt: 'bidden digital event invitation platform',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'bidden | Digital Invitations With QR Check-In',
    description: defaultDescription,
    images: ['/img/event.jpg'],
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="bd-first" suppressHydrationWarning>
      <head>
        {/* Shared bidden nav, menu and footer styles; the static homepage links the same file. */}
        <link rel="stylesheet" href="/bidden/shell.css" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:opsz,wght,FILL,GRAD@24,300,0,0"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify([
              organizationJsonLd,
              websiteJsonLd,
              softwareApplicationJsonLd,
            ]),
          }}
        />
      </head>
      <body className={`${notoSerif.variable} ${manrope.variable} ${newsreader.variable} ${josefin.variable} font-body bg-lp-background text-on-lp-background`}>
        <PageTransitions />
        <GoogleAuthProvider>
          <DialogProvider>
            {children}
          </DialogProvider>
        </GoogleAuthProvider>
      </body>
    </html>
  );
}
