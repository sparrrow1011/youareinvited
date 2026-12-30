import type { ReactNode } from 'react';
import AppTheme from '@/components/bidden/AppTheme';

export default function Layout({ children }: { children: ReactNode }) {
  return <AppTheme>{children}</AppTheme>;
}
