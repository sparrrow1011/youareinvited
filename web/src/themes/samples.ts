import type { ThemeProps } from './types';

const THEME_SAMPLE_PROPS: Record<string, ThemeProps> = {
  birthday: {
    eventName: 'Aurelia at Thirty',
    inviteeName: 'Amina Bello',
    seatNumber: 'A-12',
    tag: 'VIP',
    eventDate: '2027-10-23',
    location: 'The Grand Ballroom, Lagos',
    time: '4PM Prompt',
    ageNumber: '30',
    ageWord: 'thirty',
  },
  wedding: {
    eventName: 'Ngozi & Femi',
    inviteeName: 'Mrs Ireti Coker',
    seatNumber: 'Front Row',
    tag: 'Family',
    eventDate: '2027-06-12',
    location: 'The Garden Pavilion, Ikoyi, Lagos',
    time: '3PM Arrival',
    dressCode: 'Garden formal in soft neutrals, champagne tones, or classic black.',
    note: 'We have waited for this day with full hearts and would be honoured to celebrate it with you.',
  },
  trad: {
    eventName: 'Adaeze & Tunde',
    inviteeName: 'Chidinma Obi',
    seatNumber: '7',
    tag: "Bride's family",
    eventDate: '2027-04-17',
    location: "The bride's family house, Enugu",
    time: '11:00 am prompt',
    families: 'The families of Okafor & Adeyemi',
    colours: 'Wine & Gold',
    dressCode: 'Traditional attire. Aso-ebi available from the families.',
  },
  owambe: {
    eventName: "Mama Ronke's 60th",
    inviteeName: 'Tayo Bakare',
    seatNumber: '12',
    tag: 'VIP',
    eventDate: '2027-03-06',
    location: 'Eko Hotel Convention Centre, Victoria Island',
    time: '2:00 pm till late',
    celebrating: 'Sixty years of grace and good living',
    music: 'Live band & DJ',
    dressCode: 'Aso-ebi: royal blue and gold. Gele high, agbada flowing.',
  },
  naming: {
    eventName: 'Baby Adewale',
    inviteeName: 'Funmi Lawal',
    eventDate: '2027-01-23',
    location: 'Our home, 12 Allen Avenue, Ikeja',
    time: '10:00 am',
    parents: 'Mr & Mrs Adewale',
    babyNames: "Oluwatobiloba - God is great\nAdaeze - The king's daughter\nIfeoluwa - The love of God",
  },
  thanksgiving: {
    eventName: 'The Okonkwo Family',
    inviteeName: 'Pastor & Mrs Eze',
    seatNumber: 'Front pew',
    eventDate: '2027-05-02',
    location: 'Cathedral Church of Christ, Marina, Lagos',
    time: '10:00 am',
    reason: "giving thanks for 70 years of God's faithfulness",
    reception: 'Immediately after, at the church hall',
  },
  whitewedding: {
    eventName: 'Kemi & David',
    inviteeName: 'Dr & Mrs Bankole',
    seatNumber: '12',
    tag: "Bride's family",
    eventDate: '2027-04-17',
    location: 'Our Saviour Anglican Church, Tafawa Balewa Square, Lagos',
    time: '10:00 am',
    minister: 'The Ven. Dr. Samuel Okeke',
    reception: 'Harbour Point, Victoria Island',
    receptionTime: '2:00 pm',
    dressCode: 'Formal. Ladies, please no white.',
    note: 'We would be honoured to have you witness our vows and celebrate with us after.',
  },
  jubilee: {
    eventName: "Mama's 70th",
    inviteeName: 'Mr & Mrs Okonkwo',
    seatNumber: '8',
    tag: 'Family friend',
    eventDate: '2027-03-13',
    age: '70',
    milestone: 'Birthday',
    honoree: 'Chief (Mrs) Abosede Adeyemi',
    location: 'Civic Centre, Victoria Island, Lagos',
    time: '2:00 pm',
    colours: 'Emerald & Gold',
    dressCode: 'Aso-ebi or formal native attire',
    note: 'Seventy years of grace. Come and give thanks and celebrate with our family.',
  },
  kids: {
    eventName: 'Tobi',
    inviteeName: 'Ada & Mummy',
    seatNumber: '',
    tag: 'Classmate',
    eventDate: '2027-02-20',
    age: '5',
    partyTheme: 'Superheroes',
    location: 'Fun Factory, Lekki Phase 1',
    time: '12:00 pm',
    pickup: '4:00 pm',
    dressCode: 'Come dressed as your favourite superhero',
    note: 'There will be games, cake and a bouncy castle. Parents are welcome to stay!',
  },
  graduation: {
    eventName: "Tolu's Graduation",
    inviteeName: 'Uncle Femi',
    seatNumber: '4',
    tag: 'Family',
    eventDate: '2027-07-24',
    graduate: 'Toluwani Adebayo',
    degree: 'B.Sc. Computer Science, First Class Honours',
    school: 'University of Lagos',
    classOf: '2027',
    location: 'The Civic Centre, Victoria Island',
    time: '3:00 pm',
    dressCode: 'Smart casual in navy and gold',
    note: 'Four years, many late nights and one big thank you. Come and celebrate with us.',
  },
  gala: {
    eventName: 'The Annual Charity Gala',
    inviteeName: 'Mr & Mrs Danjuma',
    seatNumber: '3',
    tag: 'Patron',
    eventDate: '2027-11-20',
    presentedBy: 'The Lagos Business Circle',
    location: 'The Grand Ballroom, Eko Hotel, Victoria Island',
    time: '7:00 pm for 7:30 pm',
    dressCode: 'Black tie',
    programme: 'Cocktails | 7:00 pm\nDinner | 8:00 pm\nAwards | 9:30 pm',
    note: 'All proceeds support girls in STEM across Lagos State.',
  },
  introduction: {
    eventName: "Emeka & Folake's Introduction",
    inviteeName: 'Aunty Ngozi Eze',
    seatNumber: '4',
    tag: "Groom's family",
    eventDate: '2027-03-06',
    location: "The bride's family house, Bodija, Ibadan",
    time: '12:00 noon',
    groomFamily: 'The Okafor family',
    brideFamily: 'The Adeyemi family',
    introducing: 'Chukwuemeka, son of Mr & Mrs Okafor, comes to ask for the hand of Folake, daughter of Mr & Mrs Adeyemi',
    colours: 'Terracotta & gold',
    note: 'Two families meeting as one. Come and share the kola, the prayers and the joy.',
  },
  remembrance: {
    eventName: 'Chief (Mrs) Abosede Adeleke',
    inviteeName: 'Kunle Adebayo',
    eventDate: '2027-02-13',
    location: "St. Paul's Anglican Church, Ibadan",
    time: '10:00 am',
    years: '1941 – 2026',
  },
};

const BASE_THEME_PROP_KEYS = new Set([
  'eventName',
  'inviteeName',
  'seatNumber',
  'tag',
  'eventDate',
  'location',
  'time',
  'qrContent',
]);

/**
 * Sample photos for the public template pages, free to use under the Unsplash
 * licence (unsplash.com/license). Gala's ballroom is the site's own picture.
 * Kept apart from the sample text so a host's own preview never shows a stranger.
 * Celebration of Life shows flowers on purpose: no real person is shown as having died.
 */
const SAMPLE_PHOTOS: Record<string, { hero: string; detail?: string }> = {
  wedding: { hero: '/img/samples/wedding.webp', detail: '/img/samples/wedding-detail.webp' },
  whitewedding: { hero: '/img/samples/whitewedding.webp' },
  trad: { hero: '/img/samples/trad.webp' },
  introduction: { hero: '/img/samples/introduction.webp' },
  birthday: { hero: '/img/samples/birthday.webp', detail: '/img/samples/birthday-detail.webp' },
  owambe: { hero: '/img/samples/owambe.webp' },
  jubilee: { hero: '/img/samples/jubilee.webp' },
  kids: { hero: '/img/samples/kids.webp' },
  naming: { hero: '/img/samples/naming.webp' },
  graduation: { hero: '/img/samples/graduation.webp' },
  gala: { hero: '/img/collage/second.webp' },
  thanksgiving: { hero: '/img/samples/thanksgiving.webp' },
  remembrance: { hero: '/img/samples/remembrance.webp' },
};

export function getThemeSamplePhotos(themeId: string): Pick<ThemeProps, 'themeHeroImage' | 'themeSecondaryImage'> {
  const photos = SAMPLE_PHOTOS[themeId];
  return { themeHeroImage: photos?.hero ?? null, themeSecondaryImage: photos?.detail ?? null };
}

export function getThemeSampleProps(themeId: string): ThemeProps | null {
  return THEME_SAMPLE_PROPS[themeId] ?? null;
}

export function getThemeSampleData(themeId: string): Record<string, unknown> {
  const sample = getThemeSampleProps(themeId);
  if (!sample) return {};

  return Object.fromEntries(
    Object.entries(sample).filter(([key]) => !BASE_THEME_PROP_KEYS.has(key)),
  );
}
