import type { ReactNode } from 'react';
import { createPageMetadata } from '@/lib/seo';

export const metadata = createPageMetadata({
  title: 'Create an account',
  description: 'Create a bidden account to send invitations, track RSVPs and check guests in at the door.',
  path: '/signup',
});

export default function SignupLayout({ children }: { children: ReactNode }) {
  return children;
}
