import type { Metadata } from 'next';

// A guest's own page: their link is their key, so keep it out of search engines.
export const metadata: Metadata = {
  title: 'Your invitation',
  robots: { index: false, follow: false },
};

export default function CelebrationGuestLayout({ children }: { children: React.ReactNode }) {
  return children;
}
