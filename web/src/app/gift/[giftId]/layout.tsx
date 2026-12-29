import type { Metadata } from 'next';

// The giver's private page; keep it out of search engines.
export const metadata: Metadata = {
  title: 'Your gift',
  robots: { index: false, follow: false },
};

export default function GiftLayout({ children }: { children: React.ReactNode }) {
  return children;
}
