'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { authService, type AuthUser } from '@/lib/api';
import AppTheme from './AppTheme';
import AppTopBar from './AppTopBar';

/** The bidden theme plus the organiser top bar, for routes whose pages don't
 *  load the signed-in user themselves (celebrations, aso-ebi, gift pages). */
export default function AppShell({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  useEffect(() => {
    authService.me().then(setUser).catch(() => setUser(null));
  }, []);
  return (
    <AppTheme>
      <AppTopBar user={user} />
      {children}
    </AppTheme>
  );
}
