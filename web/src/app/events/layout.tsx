import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import AppTheme from '@/components/bidden/AppTheme';
import { siteName } from '@/lib/seo';

// The template keeps " | bidden" on pages inside, like New event.
export const metadata: Metadata = { title: { default: 'Your event', template: `%s | ${siteName}` } };

export default function Layout({ children }: { children: ReactNode }) {
  return <AppTheme>{children}</AppTheme>;
}
