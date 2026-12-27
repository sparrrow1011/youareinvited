import type { Metadata } from 'next';
import { Inter, Noto_Serif, Manrope, Newsreader, Josefin_Sans } from 'next/font/google';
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

const inter = Inter({ subsets: ['latin'] });

const notoSerif = Noto_Serif({
  subsets: ['latin'],
  variable: '--font-noto-serif',
  style: ['normal', 'italic'],
  weight: ['300', '400', '700'],
});

const manrope = Manrope({
  subsets: ['latin'],
  variable: '--font-manrope',
  weight: ['300', '400', '500', '600', '700'],
});

// bidden brand fonts, used by pages that opt into the `.bidden` theme.
const newsreader = Newsreader({
  subsets: ['latin'],
  variable: '--font-newsreader',
  style: ['normal', 'italic'],
  weight: ['300', '400', '500'],
  // Next has no fallback metrics for Newsreader; skip the size-adjust step.
  adjustFontFallback: false,
  fallback: ['Georgia', 'serif'],
});

const josefin = Josefin_Sans({
  subsets: ['latin'],
  variable: '--font-josefin',
  weight: ['300', '400', '600', '700'],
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
      <body className={`${inter.className} ${notoSerif.variable} ${manrope.variable} ${newsreader.variable} ${josefin.variable}`}>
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
