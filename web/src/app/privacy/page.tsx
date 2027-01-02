import type { Metadata } from 'next';
import LegalPageShell from '@/components/LegalPageShell';
import { supportEmail } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description: 'Learn how bidden collects, uses, stores, and protects organizer and guest data.',
};

const PRIVACY_SECTIONS = [
  {
    title: 'Overview',
    paragraphs: [
      'This Privacy Policy explains how bidden collects, uses, and protects information when organizers create events, upload invitation designs, manage guest lists, and use venue check-in tools.',
      'We collect only the information needed to operate the platform, support event delivery, secure access, and improve the service experience for organizers, guests, security staff, and platform administrators.',
    ],
  },
  {
    title: 'Information We Collect',
    paragraphs: [
      'We collect organizer account details such as name, email address, login credentials, profile settings, plan information, and support communications.',
      'We also collect event and guest data supplied by organizers, including event details, invitation designs, guest names, phone numbers, seat assignments, guest tags, invitation links, check-in status, and invitation performance metrics such as views and share activity.',
      'Guests may give us their RSVP, the number of people coming, meal choices, allergies and notes for the host when they reply on their invitation page.',
      'Guests can add photos to an event’s album. The organizer and other guests can see them with the name of the guest who added them, and the organizer can show them on a screen at the venue.',
      'If the organizer keeps the guestbook on, guests can leave a message there. It is signed with their name, and other guests of that event can read it. Guests can change or delete their message at any time.',
    ],
    bullets: [
      'Account information used to authenticate users and manage subscriptions.',
      'Event and invitation data required to create, personalize, and deliver invites.',
      'Operational data such as device, browser, logs, and security events used to prevent abuse and troubleshoot issues.',
      'Support messages, bug reports, and other communications submitted through the platform.',
    ],
  },
  {
    title: 'How We Use Information',
    paragraphs: [
      'We use personal and event data to run the service, generate invitations and QR codes, enable guest check-in, process organizer requests, provide support, and maintain platform security.',
      'We may also use aggregated or de-identified data to understand product usage, monitor performance, improve features, and plan future roadmap decisions.',
    ],
    bullets: [
      'Authenticate users and keep accounts secure.',
      'Create invitation pages, e-invite images, QR codes, and public or staff-facing links.',
      'Track delivery, invitation views, shares, and check-in progress.',
      'Communicate service updates, respond to support requests, and investigate suspected misuse.',
    ],
  },
  {
    title: 'Nigeria Data Protection Act',
    paragraphs: [
      'We process personal data in line with the Nigeria Data Protection Act 2023 (NDPA) and the rules of the Nigeria Data Protection Commission (NDPC).',
      'For organizer accounts, bidden decides how the data is used and is the data controller. For guest lists, the organizer decides who to invite and is the controller; bidden processes guest data on the organizer’s behalf to deliver the event.',
      'We rely on our contract with organizers to run their accounts and events. Before adding guests to an event, the organizer confirms they have their guests’ permission to share names and phone numbers with us so we can send invitations. We use guest data only for that event.',
    ],
  },
  {
    title: 'Phone Numbers and Messages',
    paragraphs: [
      'Guest phone numbers are used to send invitations, RSVP reminders and event updates by WhatsApp or SMS, and to show the organizer who has been reached. We do not use them for our own marketing.',
      'Messages are sent through messaging providers such as WhatsApp (Meta) and Termii, which receive the phone number and message text only to deliver the message. We keep a record of each message and whether it was delivered.',
    ],
  },
  {
    title: 'Your Rights',
    paragraphs: [
      'Under the NDPA you can ask to see the personal data we hold about you, correct it, delete it, object to or restrict how we use it, receive a copy, and withdraw any permission you gave.',
      'Guests can remove their phone number, meal choice, notes and guestbook message at any time with the “Remove my details” button on their invitation page. The organizer keeps the guest’s name so they can still check in at the gate, and the phone number cannot be added back to that invitation.',
      'To exercise any other right, contact the event organizer or email us at the address below. We respond within the time the law allows. If you are not satisfied, you can complain to the Nigeria Data Protection Commission.',
    ],
  },
  {
    title: 'When We Share Information',
    paragraphs: [
      'We do not sell organizer or guest personal data. We share data only when needed to provide the service, comply with law, protect rights, or work with infrastructure providers that host or process data on our behalf.',
      'This may include cloud hosting, email delivery, WhatsApp and SMS delivery, media storage, analytics, payment processing (Paystack), and customer support tools, each under appropriate contractual or operational controls.',
      'Some of these providers store or process data outside Nigeria. When data leaves Nigeria we rely on the safeguards the NDPA allows, such as contractual protections with the provider.',
    ],
  },
  {
    title: 'Retention and Security',
    paragraphs: [
      'We retain data for as long as necessary to operate active accounts, support event history, comply with legal obligations, resolve disputes, and enforce our terms.',
      'We apply reasonable administrative, technical, and organizational safeguards designed to protect account access, invitation records, uploaded assets, and venue check-in data. No system is perfectly secure, so organizers should also protect their own credentials and staff access links.',
    ],
  },
  {
    title: 'Your Choices',
    paragraphs: [
      'Organizers can update profile details, event content, templates, and support preferences from within the platform. Organizers may also request account deletion or data export where available.',
      'Guests can remove their details from their invitation page, or contact the event organizer, who controls the guest list they upload.',
    ],
    bullets: [
      'See what bidden stores in your browser on the Cookies page.',
      'Request support, data export, or account deletion from the Settings or Support areas.',
      'Use updated sharing or security settings to limit how invitation links are distributed.',
    ],
  },
  {
    title: 'Contact',
    paragraphs: [
      `If you have privacy questions, contact bidden at ${supportEmail}. We may update this policy from time to time, and material changes will be reflected by updating the effective date on this page.`,
    ],
  },
] as const;

export default function PrivacyPage() {
  return (
    <LegalPageShell
      eyebrow="Privacy"
      title="Privacy Policy"
      description="A clear summary of what data bidden collects, why we collect it, and how organizers and guests can control it."
      lastUpdated="December 27, 2026"
      sections={[...PRIVACY_SECTIONS]}
    />
  );
}
