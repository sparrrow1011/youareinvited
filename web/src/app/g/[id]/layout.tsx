import type { Metadata } from 'next';

// Shared with guests; keep it out of search engines.
export const metadata: Metadata = {
  title: 'Send a gift',
  robots: { index: false, follow: false },
};

export default function GiftShopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
