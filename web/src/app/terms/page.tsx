import type { Metadata } from 'next';
import LegalPageShell from '@/components/LegalPageShell';
import { operatorSentence, privacyEmail, supportEmail } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Terms of Service',
  description: 'The agreement between bidden and the people who use it: accounts, plans and payments, aso-ebi and gifts, guest data, and our responsibilities.',
};

const TERMS_SECTIONS = [
  {
    title: 'About these terms',
    paragraphs: [
      operatorSentence(),
      'These terms are the agreement between bidden and anyone who creates a bidden account (a “host”), including planners and the co-hosts and ushers they add. By creating an account you agree to them. If you use bidden for a business or organisation, you confirm you may agree on its behalf.',
      'Guests do not need an account. Guests who RSVP, order aso-ebi or send a gift agree to the parts of these terms that apply to what they do.',
    ],
  },
  {
    title: 'Your account',
    paragraphs: [
      'You must be 18 or older to create an account. Give accurate details, keep your password private, and tell us at once if you think someone else has used your account.',
      'You are responsible for what happens under your account, including what your co-hosts, planners and ushers do, and for anyone you give a staff link or PIN to.',
    ],
  },
  {
    title: 'Plans and payments',
    paragraphs: [
      'Small events can use bidden free, within the free plan’s limits. Paid plans are bought for one event at a time, or as a planner plan for a set number of days. The pricing page shows what each plan includes and costs before you pay. Prices are in naira and include any fees we charge.',
      'Moving an event to a bigger plan costs the difference from what you already paid. Planner plans do not renew by themselves. Extra guests bought on top of a plan’s limit are added to that event, or for a planner, to the month they were bought in.',
      'On plans where bidden sends the invitations, the price covers one WhatsApp invitation for each guest in the plan. Plans with automatic reminders cover one reminder for each guest who has not replied. A message that fails does not count. Extra guests bought on top of a plan do not add more messages; you can message them yourself.',
      'Payments are handled by Paystack. A plan starts once Paystack confirms the payment.',
      'Referral credit can only be used towards bidden plans, up to the share of the price shown on your account, and not towards plans where bidden sends the invitations for you. It has no cash value, cannot be transferred, and is taken back if the payment that earned it is refunded.',
    ],
  },
  {
    title: 'Refunds',
    paragraphs: [
      'If you bought a plan and haven’t used it yet (no invitations sent through it and the event hasn’t happened), you can ask for a full refund within 14 days of paying.',
      'If bidden failed to deliver something you paid for because of a fault on our side, we will refund you or fix it, whichever you prefer.',
      `Otherwise payments are not refundable once the plan has been used. To ask for a refund, email ${supportEmail} with the event name. A refunded plan goes back to what the event had before.`,
    ],
  },
  {
    title: 'Aso-ebi and gifts',
    paragraphs: [
      'Aso-ebi sales and gifts are between the host and their guests. bidden provides the pages, order lists and gift lists; we are not the seller and we do not hold the money.',
      'When paying by bank transfer or cash, the guest pays the host directly and the host marks it as received. When paying in the app, Paystack pays the money to the host’s bank account, and the guest pays the fee shown before they pay.',
      'Hosts are responsible for delivering aso-ebi that was paid for, for the accuracy of what they offer, and for any tax on what they receive. Questions about an order or gift go to the host first; we will help where we can.',
      'A gift giver’s name and message appear on the live gift wall only if they agree when sending the gift, and the host can hide any gift from the wall.',
    ],
  },
  {
    title: 'Your guests and their data',
    paragraphs: [
      'You decide who to invite, so you are the data controller for your guest list and bidden processes it for you. The data processing terms below are part of this agreement.',
      'You confirm that you have a lawful reason to give us your guests’ details, that your guests may be contacted by bidden on your behalf with invitations, reminders and event updates by WhatsApp or SMS, and, for children on your list, that a parent or guardian agrees.',
      'Do not upload details you are not allowed to share, and do not use bidden to send messages your guests would not expect from your event.',
    ],
  },
  {
    title: 'Acceptable use',
    paragraphs: ['You must not use bidden to:'],
    bullets: [
      'Send spam, scams or messages unrelated to a real event.',
      'Harass, threaten or deceive anyone, or pretend to be someone else.',
      'Upload content that is unlawful, hateful, sexually explicit, or that you do not have the right to use.',
      'Collect other people’s data from bidden, break or test our security, or overload the service.',
      'Resell bidden or copy it, except as the law allows.',
    ],
  },
  {
    title: 'Your content and ours',
    paragraphs: [
      'You own what you upload: invitation designs, photos, logos and text. You give us permission to store, process, show and send it only as needed to run bidden for you. Photos and guestbook messages belong to the guests who add them. By adding one, a guest lets the host and other guests of that event see it, and lets the host show photos on a screen at the venue and keep a copy.',
      'Hosts can hide or delete any photo or guestbook message, and are responsible for what they choose to show. Tell us about anything unlawful or harmful and we will look into it.',
      'bidden owns the service, its software, themes, designs and brand. You may use the themes for your events on bidden, but not elsewhere.',
    ],
  },
  {
    title: 'The service',
    paragraphs: [
      'We work hard to keep bidden running, especially on event days, but we cannot promise it will never be interrupted. WhatsApp, SMS and email delivery also depend on providers and networks outside our control, so a message may arrive late or not at all.',
      'We may improve or change features. If we remove something you paid for before your event, we will give you something equivalent or a refund for it.',
    ],
  },
  {
    title: 'Responsibility and limits',
    paragraphs: [
      'Nothing in these terms limits responsibility that the law does not allow us to limit, including for fraud, or for death or injury caused by negligence.',
      'Otherwise, we are not responsible for losses we could not reasonably foresee, or for loss of profit, business or opportunity. Our total responsibility to you for any claim is limited to what you paid bidden in the 12 months before it arose, or ₦50,000 if that is more.',
      'Hosts are responsible for their events, what they tell guests, and what they sell or collect through bidden.',
    ],
  },
  {
    title: 'Suspending or closing accounts',
    paragraphs: [
      'You can delete your account at any time in Settings. We may suspend or close an account that breaks these terms, puts others at risk or is used for fraud. Where we can, we will tell you first and give you a chance to put it right.',
      'If your account is closed, the data processing terms still apply to anything we hold until it is deleted.',
    ],
  },
  {
    title: 'Changes to these terms',
    paragraphs: [
      'If we change these terms in a way that matters, we will email hosts at least 14 days before the change takes effect. If you do not agree, you can delete your account before then, and we will refund any plan bought for an event that has not happened yet.',
    ],
  },
  {
    title: 'Law and disputes',
    paragraphs: [
      `These terms are governed by the laws of the Federal Republic of Nigeria. If something goes wrong, email ${supportEmail} first and we will try to resolve it within 30 days. If we cannot, the courts of Lagos State will decide.`,
    ],
  },
  {
    title: 'Data processing terms',
    paragraphs: [
      'These terms apply when bidden processes personal data for a host (NDPA section 29). In them, the host is the controller and bidden is the processor.',
      'What is processed: the details of guests, aso-ebi buyers, gift givers, event team members and planner clients that a host adds or that those people give through the host’s event pages, as listed in our Privacy Policy. Why: to deliver the host’s invitations, RSVPs, reminders, gate check-in, aso-ebi, gifts, photos and guestbook. For how long: for as long as the host uses bidden, and no longer than the periods in our Privacy Policy.',
      'bidden will:',
    ],
    bullets: [
      'Use the data only to provide bidden to the host, following the host’s settings and instructions, unless the law requires otherwise.',
      'Make sure everyone at bidden who can see the data must keep it confidential.',
      'Keep the data secure, as described in our Privacy Policy.',
      'Use only the providers named in our Privacy Policy to help run bidden, under terms that protect the data, and tell hosts before adding a new one. A host who objects may delete their account.',
      'Transfer data outside Nigeria only as the NDPA allows.',
      'Help the host answer requests from people exercising their rights, and pass on any request we receive about the host’s guest list.',
      'Tell the host without undue delay after becoming aware of a breach affecting their data, with what we know, and help them meet their own duties.',
      'Help the host with impact assessments and questions from the NDPC, where it concerns how bidden processes the data.',
      'Delete or erase the data when the host deletes it, deletes their account, or the retention periods in our Privacy Policy end, except records the law requires us to keep.',
      `Give the host the information needed to show these terms are met. Requests go to ${privacyEmail}.`,
    ],
  },
  {
    title: 'Contact',
    paragraphs: [
      `Questions about these terms: ${supportEmail}. Privacy questions: ${privacyEmail}.`,
    ],
  },
] as const;

export default function TermsPage() {
  return (
    <LegalPageShell
      eyebrow="Terms"
      title="Terms of Service"
      description="The agreement between bidden and the people who use it: accounts, plans and payments, aso-ebi and gifts, guest data, and our responsibilities."
      lastUpdated="January 2, 2027"
      sections={[...TERMS_SECTIONS]}
    />
  );
}
