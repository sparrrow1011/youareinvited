import type { Metadata } from 'next';

// A buyer's own order: the link is their key, so keep it out of search engines.
export const metadata: Metadata = {
  title: 'Your aso-ebi order',
  robots: { index: false, follow: false },
};

export default function AsoEbiOrderLayout({ children }: { children: React.ReactNode }) {
  return children;
}
