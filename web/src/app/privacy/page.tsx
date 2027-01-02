import type { Metadata } from 'next';
import LegalPageShell from '@/components/LegalPageShell';
import { operatorSentence, privacyEmail } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'What bidden collects about hosts and guests, why, who we share it with, how long we keep it, and your rights.',
};

const PRIVACY_SECTIONS = [
  {
    title: 'Who we are',
    paragraphs: [
      operatorSentence(),
      `bidden helps people invite guests to events, collect RSVPs, check guests in at the gate, and run aso-ebi, gifts, photos and a guestbook for the event. Our data protection contact can be reached at ${privacyEmail}.`,
      'We follow the Nigeria Data Protection Act 2023 (NDPA) and the rules of the Nigeria Data Protection Commission (NDPC).',
    ],
  },
  {
    title: 'Who this covers',
    paragraphs: ['This policy covers everyone whose details pass through bidden:'],
    bullets: [
      'Hosts: people who create an account and run events, including planners and their event teams (co-hosts and ushers).',
      'Guests: people a host invites, whether or not they reply.',
      'Aso-ebi buyers and gift givers: people who order aso-ebi or send a gift for an event.',
      'Planner clients: people a planner keeps on their client list.',
    ],
  },
  {
    title: 'What we collect',
    paragraphs: ['What we hold depends on how you use bidden.'],
    bullets: [
      'Hosts: name, email address, password (stored only as a secure hash) or your Google sign-in, brand name and logo if you add them, the plans you buy, who referred you or which guest page you signed up from, any referral credit, and messages you send to support.',
      'Hosts who take aso-ebi or gift money by bank transfer: the bank details you add, which are shown to guests on those pages.',
      'Hosts who receive payments in the app: the bank, account number and account name for payouts, checked with Paystack.',
      'Guests, from the host: name, phone number, seat or table, the group or tag the host uses, and how many people the invitation admits.',
      'Guests, from you: whether you are coming, how many, what each person would like to eat, allergies (only if you tick the box that lets us keep them), a note to the host, and whether you need parking or hotel information.',
      'Guests, recorded by the app: when your invitation is opened or shared, when you arrive at the gate and who checked you in, and whether each message to you was delivered.',
      'Photos you add to an event’s album. We take the hidden details, such as where a photo was taken, out of the file when you upload it.',
      'The message you leave in an event’s guestbook, signed with your name.',
      'Aso-ebi buyers and gift givers: name, phone number, email, what you ordered or gave, your message, and whether the payment arrived.',
      'Planner clients: name, phone number, email and the planner’s private notes.',
      'Technical records: IP address, browser and device details in our server logs and security records, used to keep the service running and stop abuse.',
    ],
  },
  {
    title: 'Why we use it',
    paragraphs: ['We only use personal data where the NDPA allows it. For each use, this is the reason:'],
    bullets: [
      'Running your account and the events you create, including plans you pay for: to perform our contract with you.',
      'Creating invitations, QR codes, wallet passes and guest pages, sending invitations and reminders, and checking guests in: to perform our contract with the host, on the host’s instructions.',
      'Keeping allergies: your consent, given with the tick box on your RSVP. You can withdraw it by removing your details.',
      'Photos and guestbook messages: to run the event pages the host set up. Adding one is your choice, and you can ask for it to be removed.',
      'Showing a gift giver’s name and message on the live gift wall at the venue: your consent, given when you tick that box. Amounts are shown only if you also choose that.',
      'Security logs, fraud checks and limits on repeated attempts: our legitimate interest in keeping bidden safe. These records are short-lived.',
      'Keeping payment, gift and order records: our legal duty to keep financial records.',
      'Understanding how bidden is used, using counts that do not identify anyone: our legitimate interest in improving the service.',
    ],
  },
  {
    title: 'Guest lists belong to the host',
    paragraphs: [
      'The host decides who to invite and what to do with their guest list, so the host is the data controller for it. bidden processes guest lists on the host’s behalf, under the data processing terms in our Terms of Service.',
      'Before adding guests, a host confirms they have a lawful reason to share their guests’ details with us, and that their guests may receive invitations and reminders from bidden by WhatsApp or SMS.',
      'A guest list is used only for that host’s events. When a host groups several events into one celebration, the same list is used across those events.',
      'We never use guests’ details to market bidden or anything else to them. A guest page may show a small “made with bidden” link; it carries no personal data.',
    ],
  },
  {
    title: 'What other guests can see',
    paragraphs: ['Some things you add are meant to be shared at the event:'],
    bullets: [
      'Album photos: the host, and guests of that event once they can open the album. They see the name of the guest who added each photo.',
      'The photo wall: if the host turns it on, album photos can show on a screen at the venue, with the name of the guest who added them. The host can check photos first, and can hide any of them.',
      'The guestbook: if the host keeps it on, other guests of that event can read your message and the name on it. You can change or delete it at any time, and the host can hide it.',
      'Your phone number, allergies, meal choice and notes are never shown to other guests.',
    ],
  },
  {
    title: 'Messages',
    paragraphs: [
      'When a host’s plan includes sending, we send invitations and reminders by WhatsApp, or by SMS where we offer it, through our messaging providers. They receive the phone number and the message text only to deliver the message. We keep a record of each message and whether it arrived, so the host can see who has been reached. Hosts can also message guests themselves from their own WhatsApp; WhatsApp’s own terms cover those messages.',
      'We send hosts emails about their account and events, such as the email that verifies their address, or a note that they have earned referral credit (which does not name the friend). Paystack may email a receipt when you pay.',
    ],
  },
  {
    title: 'Payments',
    paragraphs: [
      'Payments are handled by Paystack. Card and bank details you enter at checkout go to Paystack, not to us. We keep a record of each payment: who paid, how much, for what and when.',
      'For hosts who receive aso-ebi or gift money in the app, the money is paid straight to the host’s bank account through Paystack.',
    ],
  },
  {
    title: 'Who we share it with',
    paragraphs: [
      'We do not sell personal data. We share it only with the host of the event, with the providers below who run parts of bidden for us, and where the law requires it.',
    ],
    bullets: [
      'DigitalOcean: our server and database, in London, United Kingdom.',
      'Amazon Web Services: storage for invitation images and photos in London, and copies of our database backups in Ireland, encrypted at rest.',
      'Vercel: hosts the website pages (it does not hold the database).',
      'Paystack: payments, in Nigeria.',
      'Twilio and Meta (WhatsApp): WhatsApp delivery. Termii: SMS delivery, where we offer SMS.',
      'Resend: email delivery.',
      'Google: sign-in with Google (only on the sign-in and sign-up pages) and, where we offer them, Google Wallet passes. Apple: Apple Wallet passes, where we offer them. Wallet passes are made only if a guest asks for one.',
    ],
  },
  {
    title: 'Data outside Nigeria',
    paragraphs: [
      'Our server and storage are in the United Kingdom and Ireland, and some providers above are based in the United States. Sending data there is needed to provide bidden. We rely on the grounds the NDPA allows for transfers, including the provider’s contract terms and data protection commitments, and we choose providers that protect data to a standard at least equal to the NDPA.',
    ],
  },
  {
    title: 'How long we keep it',
    paragraphs: ['We keep data only as long as we need it:'],
    bullets: [
      'Guests’ contact and personal details (phone number, meal choice, allergies, notes, parking and hotel needs), and the phone numbers in message records: erased 6 months after the event. For a celebration, 6 months after its last event.',
      'Aso-ebi buyers’ and gift givers’ phone numbers, emails and notes: erased 6 months after the event.',
      'Guest names, RSVP answers, head counts, gate arrivals, gift and guestbook messages, and photos: kept with the event as the host’s record until the host deletes the event or their account.',
      'Host accounts: until you delete your account. Deleting it deletes your events, guest lists and images.',
      'Payments made to bidden, and their refunds: 6 years after the payment, for our tax records. If you delete your account, they stay without your name, email or event name.',
      'Gift and aso-ebi order records: kept with the event, and deleted when the host deletes their account. Hosts should download any they need for their own records first.',
      'Backups: deleted data can remain in our backups for up to 14 days, until those backups are replaced.',
      'Server logs, including IP addresses: about 14 days, to find faults and stop abuse.',
    ],
  },
  {
    title: 'Keeping it safe',
    paragraphs: [
      'We use encrypted connections, hashed passwords, access limited to the people who need it, limits on repeated sign-in and PIN attempts, secret links for guests and gate staff, and daily backups. If a breach puts people at risk, we tell the NDPC within 72 hours and tell the people affected.',
      'No system is perfectly secure. Hosts should keep their password, staff PINs and gate links private.',
    ],
  },
  {
    title: 'Your rights',
    paragraphs: [
      'Under the NDPA you can ask to see the personal data we hold about you, get a copy, correct it, delete it, object to or restrict how we use it, and withdraw any consent you gave. Withdrawing consent does not affect what was done before.',
      'Guests can remove their phone number, meal choice, allergies, notes, guestbook message and the photos they added at any time with “Remove my details” on their invitation page. The host keeps your name so you can still be checked in.',
      'Hosts can download their data and delete their account in Settings.',
      `For anything else, email ${privacyEmail}. For a guest list, we may pass your request to the host, who controls it. We reply within 30 days. If you are not satisfied, you can complain to the Nigeria Data Protection Commission (ndpc.gov.ng).`,
    ],
  },
  {
    title: 'Cookies',
    paragraphs: [
      'bidden uses only the cookies and browser storage needed to sign you in, keep you signed in and remember which invitation is yours and what you have already seen. We use no advertising or tracking cookies. The Cookies page lists each one.',
    ],
  },
  {
    title: 'Children',
    paragraphs: [
      'You must be 18 or older to create a bidden account. Guest lists for weddings, namings and birthdays often include children; the host adds them and is responsible for having a parent’s or guardian’s agreement. We use children’s details only to deliver that event, and hosts should avoid adding children’s phone numbers.',
    ],
  },
  {
    title: 'Changes and contact',
    paragraphs: [
      `If we change this policy in a way that matters, we update the date at the top and tell hosts by email. Questions or requests: ${privacyEmail}.`,
    ],
  },
] as const;

export default function PrivacyPage() {
  return (
    <LegalPageShell
      eyebrow="Privacy"
      title="Privacy Policy"
      description="What bidden collects about hosts and guests, why, who we share it with, how long we keep it, and your rights."
      lastUpdated="January 2, 2027"
      sections={[...PRIVACY_SECTIONS]}
    />
  );
}
