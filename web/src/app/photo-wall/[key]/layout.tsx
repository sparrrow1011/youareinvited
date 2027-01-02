import type { Metadata } from 'next';

// A private link for the screen at the venue; keep it out of search engines.
export const metadata: Metadata = {
  title: 'Photo wall',
  robots: { index: false, follow: false },
};

export default function PhotoWallLayout({ children }: { children: React.ReactNode }) {
  return children;
}
