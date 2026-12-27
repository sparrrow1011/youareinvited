import type { Metadata } from 'next';
import CookieSettingsClient from './CookieSettingsClient';

export const metadata: Metadata = {
  title: 'Cookie Settings',
  description: 'Manage essential and optional cookie preferences for bidden.',
};

export default function CookieSettingsPage() {
  return <CookieSettingsClient />;
}
