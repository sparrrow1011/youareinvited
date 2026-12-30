import type { ReactNode } from 'react';
import AppShell from '@/components/bidden/AppShell';

export default function Layout({ children }: { children: ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
