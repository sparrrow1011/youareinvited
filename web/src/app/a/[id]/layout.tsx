import type { Metadata } from 'next';

// Shared in family WhatsApp groups; keep it out of search engines.
export const metadata: Metadata = {
  title: 'Aso-ebi',
  robots: { index: false, follow: false },
};

export default function AsoEbiShopLayout({ children }: { children: React.ReactNode }) {
  return children;
}
