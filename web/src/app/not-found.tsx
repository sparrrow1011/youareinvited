import type { Metadata } from 'next';
import { PageHead, PageShell } from '@/components/bidden/Editorial';

// Shown for any address that doesn't exist (Next sends a 404 status with it).
export const metadata: Metadata = {
  title: 'Page not found',
  robots: { index: false, follow: true },
};

export default function NotFound() {
  return (
    <PageShell>
      <PageHead
        ghost="404"
        label="Page not found"
        title={
          <>
            This page
            <br />
            <em>isn&apos;t on the list.</em>
          </>
        }
        lead="The link may be mistyped or out of date. If a host sent you an invitation, open the link from their message again, or start from the home page."
        primary={{ href: '/', label: 'Go to the home page' }}
        secondary={{ href: '/support', label: 'Get help' }}
        small
      />
    </PageShell>
  );
}
