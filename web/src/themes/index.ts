import type { ThemeMeta } from './types';
import BirthdayTheme from './birthday';
import GalaTheme from './gala';
import GraduationTheme from './graduation';
import IntroductionTheme from './introduction';
import JubileeTheme from './jubilee';
import KidsTheme from './kids';
import NamingTheme from './naming';
import OwambeTheme from './owambe';
import RemembranceTheme from './remembrance';
import ThanksgivingTheme from './thanksgiving';
import TradTheme from './trad';
import WhiteWeddingTheme from './whitewedding';
import WeddingTheme from './wedding';

export const THEMES: ThemeMeta[] = [
  {
    id: 'wedding',
    name: 'Wedding',
    description: 'Editorial wedding invitation with custom photography and formal guest pass details',
    accentColor: '#B9975B',
    component: WeddingTheme,
    occasions: ['wedding'],
    extraFields: [
      { key: 'location', label: 'Venue', placeholder: 'Chateau du Lac' },
      { key: 'time', label: 'Time', placeholder: '4PM Prompt' },
      { key: 'dressCode', label: 'Dress Code', placeholder: 'Garden formal in soft neutrals' },
      { key: 'note', label: 'Invitation Note', placeholder: 'Celebrate this day of joy and devotion with us.' },
    ],
  },
  {
    id: 'whitewedding',
    name: 'White Wedding',
    description: 'Light and formal: ivory and soft greens, the church and the reception as two stops',
    accentColor: '#6E8B6A',
    component: WhiteWeddingTheme,
    occasions: ['wedding'],
    extraFields: [
      { key: 'location', label: 'Church', placeholder: 'Our Saviour Anglican Church, Tafawa Balewa Square, Lagos' },
      { key: 'time', label: 'Church service time', placeholder: '10:00 am' },
      { key: 'minister', label: 'Officiating minister', placeholder: 'The Ven. Dr. Samuel Okeke' },
      { key: 'reception', label: 'Reception venue', placeholder: 'Harbour Point, Victoria Island' },
      { key: 'receptionTime', label: 'Reception time', placeholder: '2:00 pm' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Formal. Ladies, please no white.' },
      { key: 'note', label: 'Invitation note', placeholder: 'We would be honoured to have you witness our vows and celebrate with us after.' },
    ],
  },
  {
    id: 'trad',
    name: 'Traditional Engagement',
    description: 'Woven aso-oke colours, both families named, and the colours of the day for your guests',
    accentColor: '#B8432B',
    component: TradTheme,
    occasions: ['trad', 'wedding'],
    extraFields: [
      { key: 'families', label: 'Families', placeholder: 'The families of Okafor & Adeyemi' },
      { key: 'location', label: 'Venue', placeholder: "The bride's family house, Enugu" },
      { key: 'time', label: 'Time', placeholder: '11:00 am prompt' },
      { key: 'colours', label: 'Colours of the day', placeholder: 'Wine & Gold', hint: 'Colour names like wine, gold, emerald or royal blue show as swatches.' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Traditional attire. Aso-ebi available from the families.' },
      { key: 'note', label: 'Invitation note', placeholder: 'Two families, one joy. Come and witness the knocking of the door, the prayers and the dancing.' },
    ],
  },
  {
    id: 'introduction',
    name: 'Introduction',
    description: 'Warm and family-first: both families named large, kola nuts and a carved calabash',
    accentColor: '#A4492A',
    component: IntroductionTheme,
    occasions: ['introduction', 'trad'],
    extraFields: [
      { key: 'groomFamily', label: "Groom's family", placeholder: 'The Okafor family of Nnewi' },
      { key: 'brideFamily', label: "Bride's family", placeholder: 'The Adeyemi family of Ibadan' },
      { key: 'introducing', label: 'Who is introducing whom', placeholder: 'Chukwuemeka, son of Mr & Mrs Okafor, comes to ask for the hand of Folake, daughter of Mr & Mrs Adeyemi', multiline: true },
      { key: 'location', label: 'Venue', placeholder: "The bride's family house, Bodija, Ibadan" },
      { key: 'time', label: 'Time', placeholder: '12:00 noon' },
      { key: 'colours', label: 'Colours of the day', placeholder: 'Terracotta & gold', hint: 'Colour names like wine, gold, emerald or royal blue show as swatches.' },
      { key: 'dressCode', label: 'What to wear', placeholder: 'Traditional attire' },
      { key: 'note', label: 'Invitation note', placeholder: 'Two families meeting as one. Come and share the kola, the prayers and the joy.' },
    ],
  },
  {
    id: 'birthday',
    name: 'Birthday',
    description: 'Luxury birthday soirée with portrait-led editorial styling',
    accentColor: '#D8B15F',
    component: BirthdayTheme,
    occasions: ['birthday'],
    extraFields: [
      { key: 'ageNumber', label: 'Age (number)', placeholder: '30' },
      { key: 'ageWord',   label: 'Age (in words)', placeholder: 'thirty' },
      { key: 'location',  label: 'Venue', placeholder: 'The Grand Ballroom, Lagos' },
      { key: 'time',      label: 'Time', placeholder: '4PM Prompt' },
    ],
  },
  {
    id: 'owambe',
    name: 'Owambe',
    description: 'Loud, gold and full of life: for milestone birthdays, anniversaries and big parties',
    accentColor: '#E0218A',
    component: OwambeTheme,
    occasions: ['owambe', 'birthday'],
    extraFields: [
      { key: 'celebrating', label: 'What we are celebrating', placeholder: 'Sixty years of grace and good living' },
      { key: 'location', label: 'Venue', placeholder: 'Eko Hotel Convention Centre, Victoria Island' },
      { key: 'time', label: 'Time', placeholder: '2:00 pm till late' },
      { key: 'music', label: 'Music', placeholder: 'Live band & DJ' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Aso-ebi: royal blue and gold. Gele high, agbada flowing.' },
      { key: 'note', label: 'Invitation note', placeholder: 'Come and celebrate with us! Food dey, drinks dey, music dey.' },
    ],
  },
  {
    id: 'jubilee',
    name: 'Jubilee',
    description: 'Grand and gold for a 50th, 60th, 70th or more: the age in laurels and a framed portrait',
    accentColor: '#C9A55A',
    component: JubileeTheme,
    occasions: ['birthday', 'owambe', 'thanksgiving'],
    extraFields: [
      { key: 'age', label: 'Age or years', placeholder: '70' },
      { key: 'milestone', label: 'Celebrating', placeholder: 'Birthday', hint: 'For example Birthday, or Wedding anniversary.' },
      { key: 'honoree', label: 'Name and title', placeholder: 'Chief (Mrs) Abosede Adeyemi' },
      { key: 'location', label: 'Venue', placeholder: 'Civic Centre, Victoria Island, Lagos' },
      { key: 'time', label: 'Time', placeholder: '2:00 pm' },
      { key: 'colours', label: 'Colours of the day', placeholder: 'Emerald & Gold' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Aso-ebi or formal native attire' },
      { key: 'note', label: 'Invitation note', placeholder: 'Seventy years of grace. Come and give thanks and celebrate with our family.' },
    ],
  },
  {
    id: 'kids',
    name: "Kids' Party",
    description: 'Bunting, balloons and a big sunny age badge for a little one\'s birthday',
    accentColor: '#F2542D',
    component: KidsTheme,
    occasions: ['birthday'],
    extraFields: [
      { key: 'age', label: 'Turning (age)', placeholder: '5' },
      { key: 'partyTheme', label: 'Party theme', placeholder: 'Superheroes', hint: 'Shown as "Superheroes party".' },
      { key: 'location', label: 'Venue', placeholder: 'Fun Factory, Lekki Phase 1' },
      { key: 'time', label: 'Start time', placeholder: '12:00 pm' },
      { key: 'pickup', label: 'Pick-up time', placeholder: '4:00 pm' },
      { key: 'dressCode', label: 'Dress up', placeholder: 'Come dressed as your favourite superhero' },
      { key: 'note', label: 'Invitation note', placeholder: 'There will be games, cake and a bouncy castle. Parents are welcome to stay!' },
    ],
  },
  {
    id: 'naming',
    name: 'Naming Ceremony',
    description: "Soft and airy, with the baby's names and what they mean",
    accentColor: '#7F9C86',
    component: NamingTheme,
    occasions: ['naming'],
    extraFields: [
      { key: 'parents', label: 'Parents', placeholder: 'Mr & Mrs Adewale' },
      { key: 'babyNames', label: 'Names and meanings', placeholder: 'Oluwatobiloba - God is great\nAdaeze - The king\'s daughter', multiline: true, hint: 'One name per line: the name, a dash, then what it means.' },
      { key: 'location', label: 'Venue', placeholder: 'Our home, 12 Allen Avenue, Ikeja' },
      { key: 'time', label: 'Time', placeholder: '10:00 am' },
      { key: 'note', label: 'Invitation note', placeholder: 'Come and rejoice with us as we give our little one their names.' },
    ],
  },
  {
    id: 'graduation',
    name: 'Graduation',
    description: 'The class year in big type under a school-colour band, with the degree on a diploma ribbon',
    accentColor: '#1B2A4A',
    component: GraduationTheme,
    occasions: ['graduation'],
    extraFields: [
      { key: 'graduate', label: "Graduate's name", placeholder: 'Toluwani Adebayo' },
      { key: 'degree', label: 'Degree', placeholder: 'B.Sc. Computer Science, First Class Honours' },
      { key: 'school', label: 'School', placeholder: 'University of Lagos' },
      { key: 'classOf', label: 'Class of', placeholder: '2027', hint: 'Leave empty to use the event year.' },
      { key: 'location', label: 'Venue', placeholder: 'The Civic Centre, Victoria Island' },
      { key: 'time', label: 'Time', placeholder: '3:00 pm' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Smart casual in navy and gold' },
      { key: 'note', label: 'Invitation note', placeholder: 'Four years, many late nights and one big thank you. Come and celebrate with us.' },
    ],
  },
  {
    id: 'gala',
    name: 'Gala',
    description: 'Black tie and art deco gold: for dinners, award nights, launches and fundraisers',
    accentColor: '#D4B676',
    component: GalaTheme,
    occasions: ['other', 'owambe', 'birthday'],
    extraFields: [
      { key: 'presentedBy', label: 'Hosted by', placeholder: 'The Lagos Business Circle', hint: 'Shown as "… requests the pleasure of your company at".' },
      { key: 'location', label: 'Venue', placeholder: 'The Grand Ballroom, Eko Hotel, Victoria Island' },
      { key: 'time', label: 'Time', placeholder: '7:00 pm for 7:30 pm' },
      { key: 'dressCode', label: 'Dress code', placeholder: 'Black tie' },
      { key: 'programme', label: 'The evening', placeholder: 'Cocktails | 7:00 pm\nDinner | 8:00 pm\nAwards | 9:30 pm', multiline: true, hint: 'One item per line: what | when.' },
      { key: 'note', label: 'Invitation note', placeholder: 'All proceeds support girls in STEM across Lagos State.' },
    ],
  },
  {
    id: 'thanksgiving',
    name: 'Thanksgiving Service',
    description: 'A church order of service with a scripture, the service and the reception after',
    accentColor: '#17284A',
    component: ThanksgivingTheme,
    occasions: ['thanksgiving'],
    extraFields: [
      { key: 'reason', label: 'Giving thanks for', placeholder: "giving thanks for 70 years of God's faithfulness" },
      { key: 'location', label: 'Church', placeholder: 'Cathedral Church of Christ, Marina, Lagos' },
      { key: 'time', label: 'Service time', placeholder: '10:00 am' },
      { key: 'scripture', label: 'Scripture', placeholder: 'O give thanks unto the Lord, for he is good.', multiline: true },
      { key: 'scriptureRef', label: 'Scripture reference', placeholder: 'Psalm 136:1' },
      { key: 'reception', label: 'Reception', placeholder: 'Immediately after, at the church hall' },
      { key: 'note', label: 'Invitation note', placeholder: 'Please join us in church, and stay for lunch afterwards.' },
    ],
  },
  {
    id: 'remembrance',
    name: 'Celebration of Life',
    description: 'Calm and dignified, with a portrait, years of life and the order of events',
    accentColor: '#8C7FA6',
    component: RemembranceTheme,
    occasions: ['remembrance'],
    extraFields: [
      { key: 'years', label: 'Years', placeholder: '1941 – 2026' },
      { key: 'tribute', label: 'A few words', placeholder: 'A loving mother, grandmother and friend, who lived a full life of faith and kindness.', multiline: true },
      { key: 'programme', label: 'Order of events', placeholder: "Service of songs | Friday 6pm | Family house\nFuneral service | Saturday 10am | St. Paul's Church\nReception | Afterwards | Family compound", multiline: true, hint: 'One event per line: what | when | where.' },
      { key: 'location', label: 'Main venue', placeholder: "St. Paul's Anglican Church, Ibadan" },
      { key: 'time', label: 'Main time', placeholder: '10:00 am' },
    ],
  },
];

export function getTheme(id: string): ThemeMeta | undefined {
  return THEMES.find((t) => t.id === id);
}

/** Occasions guests and hosts can filter templates by, in display order. */
export const OCCASION_FILTERS: { id: string; label: string }[] = [
  { id: 'wedding', label: 'Weddings' },
  { id: 'trad', label: 'Traditional engagements' },
  { id: 'introduction', label: 'Introductions' },
  { id: 'birthday', label: 'Birthdays' },
  { id: 'owambe', label: 'Owambe' },
  { id: 'naming', label: 'Naming ceremonies' },
  { id: 'graduation', label: 'Graduations' },
  { id: 'thanksgiving', label: 'Thanksgiving' },
  { id: 'remembrance', label: 'Remembrance' },
];

export function themesFor(occasion: string): ThemeMeta[] {
  return occasion ? THEMES.filter((t) => t.occasions.includes(occasion)) : THEMES;
}
