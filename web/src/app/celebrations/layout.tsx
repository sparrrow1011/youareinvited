import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import AppShell from '@/components/bidden/AppShell';

export const metadata: Metadata = { title: 'Celebration' };

export default function Layout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
