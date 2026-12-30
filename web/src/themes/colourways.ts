/**
 * Colour options for each theme (B6). The host picks one in the Design tab;
 * it is saved as theme_data.colourway and recolours the invitation, the whole
 * guest page and the opening moment. The first option is the theme as designed.
 *
 * The WhatsApp and print card colours live in backend/invitations/cards.py
 * (COLOURWAYS) and use the same ids.
 *
 * Kept free of React components so light pages (aso-ebi, gifts) can use it.
 */
import type { CSSProperties } from 'react';

/** Guest page colours (guest.css --t-* variables). s1–s4 colour the theme's ornaments. */
export type PageColours = Partial<Record<
  'bg' | 'surface' | 'line' | 'ink' | 'muted' | 'accent' | 'btn' | 'onBtn' | 'pass' | 'passInk' | 'passAccent'
  | 'dock' | 'dockInk' | 'dockOn' | 'dockOnInk' | 's1' | 's2' | 's3' | 's4',
  string
>>;

export interface Colourway {
  id: string;
  name: string;
  /** Two colours shown on the picker button. */
  swatch: [string, string];
  /** Swaps for the invitation design's own palette (its `C` keys). */
  invite: Record<string, string>;
  page: PageColours;
}

const VAR: Record<keyof PageColours, string> = {
  bg: '--t-bg', surface: '--t-surface', line: '--t-line', ink: '--t-ink', muted: '--t-muted', accent: '--t-accent',
  btn: '--t-btn', onBtn: '--t-on-btn', pass: '--t-pass', passInk: '--t-pass-ink', passAccent: '--t-pass-accent',
  dock: '--t-dock', dockInk: '--t-dock-ink', dockOn: '--t-dock-on', dockOnInk: '--t-dock-on-ink',
  s1: '--t-s1', s2: '--t-s2', s3: '--t-s3', s4: '--t-s4',
};

const classic = (name: string, swatch: [string, string]): Colourway => ({ id: 'classic', name, swatch, invite: {}, page: {} });

export const COLOURWAYS: Record<string, Colourway[]> = {
  wedding: [
    classic('Ivory and gold', ['#171512', '#d7b98a']),
    {
      id: 'sage', name: 'Sage and ivory', swatch: ['#1C2620', '#B9CBB0'],
      invite: {
        dark: '#1C2620', darkSoft: '#25302A', gold: '#5E7A62', goldSoft: '#6F8B70', paper: '#F3F2EA', card: '#FBFBF6',
        sand: '#DDE3D6', hero1: '#33402F', hero2: '#1E2A22', hero3: '#0F1611', fb1: '#c5cfbd', fb2: '#f3f2ea', fb3: '#9fb09a',
      },
      page: {
        bg: '#F4F3EC', surface: '#FBFBF6', line: 'rgb(28 38 32/.14)', ink: '#1C2620', muted: '#4E5B50', accent: '#5E7A62',
        btn: '#1C2620', onBtn: '#F4F3EC', pass: '#1C2620', passInk: '#F4F3EC', passAccent: '#B9CBB0',
        dock: 'rgb(28 38 32/.95)', dockOn: '#B9CBB0', dockOnInk: '#1C2620',
      },
    },
    {
      id: 'blush', name: 'Blush and rose gold', swatch: ['#2A1A1C', '#E3B3A6'],
      invite: {
        dark: '#2A1A1C', darkSoft: '#3A2427', gold: '#A86E64', goldSoft: '#B5796E', paper: '#F8EEEA', card: '#FFF8F5',
        sand: '#EBD9D3', hero1: '#4A3234', hero2: '#2A1B1D', hero3: '#160D0E', fb1: '#e2c6bf', fb2: '#f8eeea', fb3: '#c79c92',
      },
      page: {
        bg: '#F8EEEA', surface: '#FFF8F5', line: 'rgb(42 26 28/.14)', ink: '#2A1A1C', muted: '#6A4E4E', accent: '#A86E64',
        btn: '#2A1A1C', onBtn: '#F8EEEA', pass: '#2A1A1C', passInk: '#F8EEEA', passAccent: '#E3B3A6',
        dock: 'rgb(42 26 28/.95)', dockOn: '#E3B3A6', dockOnInk: '#2A1A1C',
      },
    },
  ],
  birthday: [
    classic('Black and gold', ['#14110F', '#E6BF68']),
    {
      id: 'emerald', name: 'Emerald and gold', swatch: ['#0D261C', '#E6BF68'],
      invite: { dark: '#0A1F17', black: '#0D261C', panel: '#0B2219', hero1: '#123326', hero2: '#0A1F17', hero3: '#1B3A2C', fb1: '#123326' },
      page: {
        ink: '#0D261C', muted: '#3F5249', line: 'rgb(13 38 28/.12)', btn: '#0D261C', pass: '#0D261C',
        dock: 'rgb(13 38 28/.95)', dockOnInk: '#0D261C',
      },
    },
    {
      id: 'wine', name: 'Wine and gold', swatch: ['#240D12', '#E6BF68'],
      invite: { dark: '#1C0A0E', black: '#240D12', panel: '#200B10', hero1: '#33141B', hero2: '#1C0A0E', hero3: '#3A1820', fb1: '#33141B' },
      page: {
        ink: '#240D12', muted: '#5A3A40', line: 'rgb(36 13 18/.12)', btn: '#240D12', pass: '#240D12',
        dock: 'rgb(36 13 18/.95)', dockOnInk: '#240D12',
      },
    },
  ],
  trad: [
    classic('Wine and coral', ['#6E1F2B', '#e3b55e']),
    {
      id: 'emerald', name: 'Emerald and gold', swatch: ['#0F3326', '#E3B55E'],
      invite: { coral: '#1E6B47', green: '#0F3326', ink: '#14261C', muted: '#4F6A5B' },
      page: {
        ink: '#0F2A1F', muted: '#1E5A3C', accent: '#1E6B47', btn: '#0F3326', pass: '#0F3326', passAccent: '#E3B55E',
        line: 'rgb(15 51 38/.16)', dock: 'rgb(15 42 31/.95)', dockOnInk: '#0F2A1F',
        s1: '#0F3326', s2: '#C9963A', s3: '#1E6B47', s4: '#7FA88E',
      },
    },
    {
      id: 'royal', name: 'Royal blue and silver', swatch: ['#13285A', '#C9D0DB'],
      invite: { coral: '#1F3F8A', gold: '#9AA4B2', green: '#13285A', cream: '#EEF1F6', paper: '#F7F9FC', ink: '#141B2D', muted: '#5A6478' },
      page: {
        bg: '#F3F5FA', surface: '#FBFCFE', ink: '#141B2D', muted: '#2C3F73', accent: '#1F3F8A', btn: '#13285A',
        onBtn: '#F3F5FA', pass: '#13285A', passInk: '#F3F5FA', passAccent: '#C9D0DB', line: 'rgb(19 40 90/.16)',
        dock: 'rgb(19 40 90/.95)', dockOn: '#C9D0DB', dockOnInk: '#13285A',
        s1: '#13285A', s2: '#9AA4B2', s3: '#1F3F8A', s4: '#C9D0DB',
      },
    },
  ],
  whitewedding: [
    classic('Ivory and sage', ['#2B3A2F', '#9DB394']),
    {
      id: 'blue', name: 'White and dusty blue', swatch: ['#23303B', '#A7BCCB'],
      invite: { sage: '#5F7E99', leaf: '#A7BCCB', mist: '#EAF0F4', ink: '#23303B', muted: '#5E6A75', ivory: '#FAFBFC' },
      page: {
        bg: '#FAFBFC', ink: '#23303B', muted: '#5E6A75', accent: '#5F7E99', btn: '#23303B', passAccent: '#5F7E99',
        line: 'rgb(35 48 59/.12)', dock: 'rgb(35 48 59/.92)', dockOn: '#D6E2EA', dockOnInk: '#23303B',
      },
    },
    {
      id: 'blush', name: 'Blush and champagne', swatch: ['#3A2A27', '#D9B8A8'],
      invite: { sage: '#B07B70', leaf: '#D9B8A8', mist: '#F7EEEA', ink: '#3A2A27', muted: '#7A6460', ivory: '#FCF8F6' },
      page: {
        bg: '#FCF8F6', ink: '#3A2A27', muted: '#7A6460', accent: '#B07B70', btn: '#3A2A27', passAccent: '#B07B70',
        line: 'rgb(58 42 39/.12)', dock: 'rgb(58 42 39/.92)', dockOn: '#F0DDD5', dockOnInk: '#3A2A27',
      },
    },
  ],
  jubilee: [
    classic('Emerald and gold', ['#0F2A22', '#C9A55A']),
    {
      id: 'purple', name: 'Royal purple and gold', swatch: ['#2A1636', '#C9A55A'],
      invite: { deep: '#2A1636', panel: '#3A2149', soft: '#CFC2D6' },
      page: {
        bg: '#F8F4EC', ink: '#22142B', muted: '#5E4E66', btn: '#2A1636', pass: '#2A1636',
        line: 'rgb(42 22 54/.14)', dock: 'rgb(42 22 54/.95)', dockOnInk: '#2A1636',
      },
    },
    {
      id: 'burgundy', name: 'Burgundy and gold', swatch: ['#3A0F18', '#C9A55A'],
      invite: { deep: '#3A0F18', panel: '#4C1824', soft: '#D9C2C2' },
      page: {
        bg: '#F9F3EC', ink: '#2E0E14', muted: '#6A4A4C', btn: '#3A0F18', pass: '#3A0F18',
        line: 'rgb(58 15 24/.14)', dock: 'rgb(58 15 24/.95)', dockOnInk: '#3A0F18',
      },
    },
  ],
  kids: [
    classic('Rainbow', ['#F2542D', '#3FA7D6']),
    {
      id: 'pastel', name: 'Pastel', swatch: ['#F49CB8', '#8FD3C1'],
      invite: { cream: '#FFF6F8', red: '#E9799E', sun: '#F7D774', sky: '#8CC7EE', grass: '#7FCDB5', ink: '#3A2E4A', muted: '#6E6380' },
      page: {
        bg: '#FFF6F8', ink: '#3A2E4A', muted: '#6E6380', accent: '#C8557D', btn: '#3A2E4A', pass: '#8CC7EE', passInk: '#3A2E4A', passAccent: '#3A2E4A',
        line: 'rgb(58 46 74/.12)', dock: 'rgb(58 46 74/.94)', dockOn: '#F7D774', dockOnInk: '#3A2E4A',
        s1: '#E9799E', s2: '#F7D774', s3: '#8CC7EE', s4: '#7FCDB5',
      },
    },
    {
      id: 'ocean', name: 'Ocean', swatch: ['#13406B', '#2EC4B6'],
      invite: { cream: '#F1F8FB', red: '#FF7F5C', sun: '#FFD166', sky: '#2E86DE', grass: '#2EC4B6', ink: '#13304F', muted: '#4D6680' },
      page: {
        bg: '#F1F8FB', ink: '#13304F', muted: '#4D6680', accent: '#1F6FC0', btn: '#13304F', pass: '#2E86DE', passAccent: '#FFD166',
        line: 'rgb(19 48 79/.12)', dock: 'rgb(19 48 79/.95)', dockOn: '#FFD166', dockOnInk: '#13304F',
        s1: '#FF7F5C', s2: '#FFD166', s3: '#2E86DE', s4: '#2EC4B6',
      },
    },
  ],
  graduation: [
    classic('Navy and gold', ['#1B2A4A', '#C8A04A']),
    {
      id: 'maroon', name: 'Maroon and gold', swatch: ['#5A1A24', '#C8A04A'],
      invite: { navy: '#5A1A24', ink: '#2A1519', muted: '#6E5A5C' },
      page: {
        ink: '#2A1519', muted: '#6E5A5C', accent: '#8A2E3B', btn: '#5A1A24', pass: '#5A1A24',
        line: 'rgb(90 26 36/.14)', dock: 'rgb(90 26 36/.95)', dockOnInk: '#5A1A24',
      },
    },
    {
      id: 'green', name: 'Green and silver', swatch: ['#1D4A3A', '#B9C2C7'],
      invite: { navy: '#1D4A3A', gold: '#9AA6AD', ink: '#17251F', muted: '#56645D', parchment: '#F2F4F1', paper: '#FFFFFF' },
      page: {
        bg: '#F2F4F1', surface: '#FFFFFF', ink: '#17251F', muted: '#56645D', accent: '#2F6B55', btn: '#1D4A3A', pass: '#1D4A3A', passAccent: '#C9D1D5',
        line: 'rgb(29 74 58/.14)', dock: 'rgb(29 74 58/.95)', dockOn: '#C9D1D5', dockOnInk: '#1D4A3A',
      },
    },
  ],
  gala: [
    classic('Black and champagne', ['#0E0E10', '#D4B676']),
    {
      id: 'midnight', name: 'Midnight blue and silver', swatch: ['#0D1630', '#C4CAD4'],
      invite: { black: '#0D1630', panel: '#16213F', gold: '#C4CAD4', deep: '#4E5A73', ivory: '#F1F3F7', muted: '#A7AFC0' },
      page: {
        bg: '#0D1630', surface: '#16213F', line: 'rgb(241 243 247/.14)', ink: '#F1F3F7', muted: '#A7AFC0', accent: '#C4CAD4',
        btn: '#C4CAD4', onBtn: '#0D1630', pass: '#F1F3F7', passInk: '#0D1630', passAccent: '#4E5A73',
        dock: 'rgb(22 33 63/.96)', dockOn: '#C4CAD4', dockOnInk: '#0D1630',
      },
    },
    {
      id: 'oxblood', name: 'Oxblood and gold', swatch: ['#2B0B10', '#D4B676'],
      invite: { black: '#2B0B10', panel: '#3A1218', muted: '#C9B3AE' },
      page: {
        bg: '#2B0B10', surface: '#3A1218', muted: '#C9B3AE', dock: 'rgb(58 18 24/.96)',
      },
    },
  ],
  introduction: [
    classic('Terracotta and gold', ['#A4492A', '#E9B85C']),
    {
      id: 'green', name: 'Forest green and gold', swatch: ['#2F5D3A', '#E9B85C'],
      invite: { terracotta: '#2F5D3A', kola: '#6B4A1E', ink: '#1F2A1E', muted: '#56664F', clay: '#DCE3D2' },
      page: {
        ink: '#1F2A1E', muted: '#56664F', accent: '#2F5D3A', pass: '#2F5D3A', line: 'rgb(31 42 30/.14)',
        btn: '#1F2A1E', dock: 'rgb(31 42 30/.95)', dockOnInk: '#1F2A1E', s1: '#2F5D3A',
      },
    },
    {
      id: 'indigo', name: 'Indigo and gold', swatch: ['#27346B', '#E9B85C'],
      invite: { terracotta: '#27346B', ink: '#161C33', muted: '#555D7A', cream: '#EEF0F6', paper: '#F7F8FB', clay: '#D6DAE8' },
      page: {
        bg: '#F1F2F8', surface: '#FBFBFE', ink: '#161C33', muted: '#555D7A', accent: '#27346B', pass: '#27346B',
        line: 'rgb(22 28 51/.14)', btn: '#161C33', onBtn: '#F1F2F8', dock: 'rgb(22 28 51/.95)', dockOnInk: '#161C33', s1: '#27346B',
      },
    },
  ],
  owambe: [
    classic('Purple and gold', ['#24062F', '#F4C430']),
    {
      id: 'emerald', name: 'Emerald and gold', swatch: ['#062A1E', '#F4C430'],
      invite: { night: '#062A1E', plum: '#0E4A33', magenta: '#E8743B', ink: '#062A1E', muted: '#4F7A66' },
      page: {
        bg: '#062A1E', surface: '#0E3A2A', muted: '#BFD8CB', onBtn: '#062A1E', passInk: '#062A1E', passAccent: '#D9622B',
        dockInk: 'rgb(6 42 30/.7)', dockOn: '#E8743B', dockOnInk: '#fff', s1: '#E8743B', s2: '#F4C430',
      },
    },
    {
      id: 'royal', name: 'Royal blue and gold', swatch: ['#0A1440', '#F4C430'],
      invite: { night: '#0A1440', plum: '#18287A', magenta: '#2EC4D6', ink: '#0A1440', muted: '#5B6A9E' },
      page: {
        bg: '#0A1440', surface: '#16215A', muted: '#C3CCEB', onBtn: '#0A1440', passInk: '#0A1440', passAccent: '#1A9FB0',
        dockInk: 'rgb(10 20 64/.7)', dockOn: '#2EC4D6', dockOnInk: '#0A1440', s1: '#2EC4D6', s2: '#F4C430',
      },
    },
  ],
  naming: [
    classic('Sky and sage', ['#5B88A8', '#7F9C86']),
    {
      id: 'pink', name: 'Soft pink', swatch: ['#C27A8A', '#F6D7DC'],
      invite: { sky: '#FBEDEF', blue: '#C27A8A', sage: '#B8956A', blush: '#F6D7DC' },
      page: { bg: '#FBF3F4', accent: '#B06A7A', passAccent: '#B06A7A', dockOn: '#F6D7DC' },
    },
    {
      id: 'butter', name: 'Butter and sage', swatch: ['#A8843A', '#F3E3C0'],
      invite: { sky: '#FBF4DF', blue: '#A8843A', blush: '#F3E3C0' },
      page: { bg: '#FBF7EA', accent: '#A8843A', passAccent: '#A8843A', dockOn: '#F3E3C0' },
    },
  ],
  thanksgiving: [
    classic('Navy and gold', ['#17284A', '#E6D3A3']),
    {
      id: 'emerald', name: 'Emerald and gold', swatch: ['#14412F', '#E6D3A3'],
      invite: { navy: '#14412F', navyDeep: '#0B2A1E' },
      page: {
        ink: '#14412F', muted: '#3D5A4D', btn: '#14412F', pass: '#14412F', line: 'rgb(20 65 47/.14)',
        dock: 'rgb(20 65 47/.95)', dockOnInk: '#14412F',
      },
    },
    {
      id: 'burgundy', name: 'Burgundy and gold', swatch: ['#5A1A2B', '#E6D3A3'],
      invite: { navy: '#5A1A2B', navyDeep: '#3D0F1C' },
      page: {
        ink: '#5A1A2B', muted: '#6A4450', btn: '#5A1A2B', pass: '#5A1A2B', line: 'rgb(90 26 43/.14)',
        dock: 'rgb(90 26 43/.95)', dockOnInk: '#5A1A2B',
      },
    },
  ],
  remembrance: [
    classic('Lilac and grey', ['#2E2F33', '#8C7FA6']),
    {
      id: 'navy', name: 'White and navy', swatch: ['#2E2F33', '#3E5577'],
      invite: { lilac: '#3E5577', lilacSoft: '#D5DDE8' },
      page: { accent: '#3E5577', passAccent: '#3E5577', dockOn: '#D5DDE8' },
    },
    {
      id: 'gold', name: 'Cream and gold', swatch: ['#2E2F33', '#9A7B3F'],
      invite: { stone: '#F3EEE3', lilac: '#9A7B3F', lilacSoft: '#E8DDC6' },
      page: { bg: '#FBF9F4', accent: '#8A6D33', pass: '#F3EEE3', passAccent: '#8A6D33', dockOn: '#E8DDC6' },
    },
  ],
};

/** Every theme that dresses the guest pages (the plain look is 'bidden'). */
export const LOOKS = new Set(Object.keys(COLOURWAYS));

export function colourwaysFor(theme?: string | null): Colourway[] {
  return (theme && COLOURWAYS[theme]) || [];
}

/** The host's pick, else the theme as designed. Null for themes without options. */
export function colourwayFor(theme?: string | null, id?: unknown): Colourway | null {
  const options = colourwaysFor(theme);
  return options.find((option) => option.id === id) || options[0] || null;
}

/** Inline CSS variables that recolour the guest page for the host's pick. */
export function pageColourVars(theme?: string | null, id?: unknown): CSSProperties | undefined {
  const page = colourwayFor(theme, id)?.page;
  if (!page || Object.keys(page).length === 0) return undefined;
  const vars: Record<string, string> = {};
  (Object.keys(page) as (keyof PageColours)[]).forEach((key) => {
    const value = page[key];
    if (value) vars[VAR[key]] = value;
  });
  return vars as CSSProperties;
}

/** A theme design's palette with the host's pick swapped in. */
export function inviteColours<T extends Record<string, string>>(base: T, theme: string, id: unknown): T {
  const swaps = colourwayFor(theme, id)?.invite || {};
  const next = { ...base };
  (Object.keys(swaps) as (keyof T & string)[]).forEach((key) => {
    if (key in base) next[key] = swaps[key] as T[keyof T & string];
  });
  return next;
}
