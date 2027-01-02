import type { ReactNode } from 'react';
import './editorial.css';
import './app.css';
import './dialog.css';
import './phone.css';

/**
 * Puts the signed-in organiser pages (dashboard, events, analytics, settings) in the
 * bidden theme: `.bidden` re-themes the Tailwind colour/font tokens, `.fx` brings the
 * editorial kit, and `.ba-app` (app.css) takes the old frosted-glass styling back to
 * flat Paper surfaces. Used from each route's layout.tsx.
 */
export default function AppTheme({ children }: { children: ReactNode }) {
  return <div className="bidden fx ba-app">{children}</div>;
}
