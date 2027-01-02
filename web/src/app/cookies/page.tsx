import type { Metadata } from 'next';
import LegalPageShell from '@/components/LegalPageShell';

export const metadata: Metadata = {
  title: 'Cookies',
  description: 'What bidden stores in your browser, why, and for how long.',
};

// Keep this in step with the code: every cookie and browser storage key we set is listed here.
const COOKIE_SECTIONS = [
  {
    title: 'The short version',
    paragraphs: [
      'bidden uses only the cookies and browser storage it needs to work. We have no analytics, advertising or tracking cookies, so there is nothing to switch on or off.',
      'Opening an invitation as a guest sets no cookies. Your browser only remembers which invitation is yours and that you have seen its opening animation.',
    ],
  },
  {
    title: 'What we store',
    paragraphs: ['Cookies and similar storage in your browser:'],
    bullets: [
      'Sign-in cookies: two cookies keep hosts signed in, until you sign out or 14 days after you last used bidden.',
      'Gate cookie and pass: keep ushers signed in to the gate page. The cookie lasts 12 hours.',
      'Gate data: the guest list, check-ins, and the usher’s name and gate are kept on the usher’s device, with a copy of the gate page, so check-in works without internet. They stay until you clear your browser data.',
      'Invitation opening: remembers that you have seen an invitation’s opening animation, so it plays only once. It stays until you clear your browser data.',
      'Your invitation: remembers which invitation is yours for an event, so the photo code at the venue opens straight to your page. It stays until you clear your browser data.',
      'Homepage intro: remembers that you have seen the opening animation, until you close the tab.',
      'Support checklist: remembers the steps you ticked on the Support page, until you clear your browser data.',
    ],
  },
  {
    title: 'Google sign-in',
    paragraphs: [
      'The sign-in and sign-up pages load Google’s sign-in button. Google may set its own cookies there. No other page loads it.',
    ],
  },
  {
    title: 'Clearing them',
    paragraphs: [
      'You can delete cookies and site data in your browser settings at any time. You will be signed out, and a gate device will need its PIN again and lose any check-ins it has not sent yet.',
    ],
  },
] as const;

export default function CookiesPage() {
  return (
    <LegalPageShell
      eyebrow="Cookies"
      title="Cookies"
      description="What bidden stores in your browser, and why."
      lastUpdated="January 2, 2027"
      sections={[...COOKIE_SECTIONS]}
    />
  );
}
