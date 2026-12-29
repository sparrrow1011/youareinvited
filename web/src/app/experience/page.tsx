import type { Metadata } from 'next';
import ExperienceClient from './ExperienceClient';

export const metadata: Metadata = {
  title: 'Create, send, arrive',
  description: 'From a beautiful invitation to a one-scan welcome at the door — see how YouAreInvited works.',
  robots: { index: false, follow: false },
};

export default function ExperiencePage() {
  return <ExperienceClient />;
}
