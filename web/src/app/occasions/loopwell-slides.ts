export type LoopwellWidgetType =
  | 'rsvp'
  | 'countdown'
  | 'registry'
  | 'calendar'
  | 'guestbook'
  | 'details';

export type LoopwellSlide = {
  id: 'wedding' | 'birthday' | 'baby-shower' | 'engagement' | 'graduation' | 'christening';
  label: string;
  bgHex: string;
  /** Text colour that reads on bgHex (rail labels, headline). */
  ink: string;
  /** Accent used by the digital card (buttons, seal stand-in). */
  accent: string;
  sealedImage: string; // true-alpha WebP, 4:5, no baked copy
  sealAnchor: {
    x: number; // normalised 0..1 from left
    y: number; // normalised 0..1 from top
  };
  microLoop?: {
    webm: string; // VP9 alpha
    mov?: string; // HEVC alpha for Safari/iOS
    durationSec: number;
  };
  digital: {
    eyebrow: string;
    title: string;
    metaLine: string;
    widgetLabel: string;
    widgetType: LoopwellWidgetType;
  };
};

// sealAnchor values are printed by web/scripts/loopwell/strip_bg.py.
export const LOOPWELL_SLIDES: LoopwellSlide[] = [
  {
    id: 'wedding',
    label: 'Wedding',
    bgHex: '#a63c51',
    ink: '#fff3e6',
    accent: '#8e2f43',
    sealedImage: '/loopwell-invites/01-wedding.webp',
    sealAnchor: { x: 0.444, y: 0.644 },
    digital: {
      eyebrow: 'Wedding Invitation',
      title: 'Amara & Daniel',
      metaLine: 'Saturday, 18 July · The Glasshouse',
      widgetLabel: 'Confirm RSVP & Seating',
      widgetType: 'rsvp',
    },
  },
  {
    id: 'birthday',
    label: 'Birthday',
    bgHex: '#f7d3d2',
    ink: '#4a2f3a',
    accent: '#d9567a',
    sealedImage: '/loopwell-invites/02-birthday.webp',
    sealAnchor: { x: 0.507, y: 0.716 },
    digital: {
      eyebrow: 'Birthday Celebration',
      title: 'Maya’s 30th',
      metaLine: 'Friday, 28 August · 7:30 PM',
      widgetLabel: 'View Countdown & Playlist',
      widgetType: 'countdown',
    },
  },
  {
    id: 'baby-shower',
    label: 'Baby shower',
    bgHex: '#f3e6cf',
    ink: '#4a3a2a',
    accent: '#7d9488',
    sealedImage: '/loopwell-invites/03-baby-shower.webp',
    sealAnchor: { x: 0.527, y: 0.729 },
    digital: {
      eyebrow: 'Baby Shower',
      title: 'Celebrating Baby Ellis',
      metaLine: 'Sunday, 6 September · Garden Room',
      widgetLabel: 'Open Registry & Meal Train',
      widgetType: 'registry',
    },
  },
  {
    id: 'engagement',
    label: 'Engagement',
    bgHex: '#7568a2',
    ink: '#f6f2ff',
    accent: '#5b3fa0',
    sealedImage: '/loopwell-invites/04-engagement.webp',
    sealAnchor: { x: 0.509, y: 0.748 },
    digital: {
      eyebrow: 'Engagement Party',
      title: 'Hannah & Lucas',
      metaLine: 'Saturday, 19 September · Rooftop Terrace',
      widgetLabel: 'Save the Date & Map Pin',
      widgetType: 'calendar',
    },
  },
  {
    id: 'graduation',
    label: 'Graduation',
    bgHex: '#f0d9a0',
    ink: '#4a3714',
    accent: '#a67c1e',
    sealedImage: '/loopwell-invites/05-graduation.webp',
    sealAnchor: { x: 0.455, y: 0.662 },
    digital: {
      eyebrow: 'Class of 2026',
      title: 'Tobi’s Graduation',
      metaLine: 'Thursday, 22 October · Great Hall',
      widgetLabel: 'Sign Video Guestbook',
      widgetType: 'guestbook',
    },
  },
  {
    id: 'christening',
    label: 'Christening',
    bgHex: '#c5cfea',
    ink: '#24304f',
    accent: '#4f6aa8',
    sealedImage: '/loopwell-invites/06-christening.webp',
    sealAnchor: { x: 0.536, y: 0.735 },
    digital: {
      eyebrow: 'Christening Service',
      title: 'Noah Oliver',
      metaLine: 'Sunday, 8 November · St. Jude’s Church',
      widgetLabel: 'Venue Details & Dress Code',
      widgetType: 'details',
    },
  },
];
