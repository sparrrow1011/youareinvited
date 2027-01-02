import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import AppTheme from '@/components/bidden/AppTheme';

export const metadata: Metadata = { title: 'Analytics' };

export default function Layout({ children }: { children: ReactNode }) {
  return <AppTheme>{children}</AppTheme>;
}
