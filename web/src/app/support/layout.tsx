import type { ReactNode } from 'react';
import { createPageMetadata, siteName } from '@/lib/seo';

const base = createPageMetadata({
  title: 'Support',
  description: 'Set-up guides, answers to common questions, and ways to reach the bidden team.',
  path: '/support',
});

// Keep the site-wide "%s | bidden" template for /support/status underneath this layout.
export const metadata = { ...base, title: { default: 'Support', template: `%s | ${siteName}` } };

export default function SupportLayout({ children }: { children: ReactNode }) {
  return children;
}
