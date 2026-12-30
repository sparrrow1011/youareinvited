import type { CSSProperties, ReactNode } from 'react';

/** Self-hosted fonts loaded in app/layout.tsx. */
export const FONTS = {
  newsreader: "var(--font-newsreader), 'Newsreader', Georgia, serif",
  noto: "var(--font-noto-serif), 'Noto Serif', Georgia, serif",
  josefin: "var(--font-josefin), 'Josefin Sans', 'Helvetica Neue', Arial, sans-serif",
  manrope: "var(--font-manrope), 'Manrope', 'Helvetica Neue', Arial, sans-serif",
};

export function parseEventDate(isoDate: string) {
  const [year, month, day] = (isoDate || '2026-01-01').split('-').map(Number);
  const date = new Date(year, (month || 1) - 1, day || 1);
  return {
    day: String(date.getDate()),
    dayPadded: String(date.getDate()).padStart(2, '0'),
    weekday: date.toLocaleDateString('en-GB', { weekday: 'long' }),
    month: date.toLocaleDateString('en-GB', { month: 'long' }),
    year: String(date.getFullYear()),
    long: date.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  };
}

/** A theme_data value as text, or the fallback when it is empty. */
export function text(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback;
}

export const frame: CSSProperties = {
  width: '100%',
  maxWidth: 430,
  margin: '0 auto',
  overflow: 'hidden',
};

interface PassProps {
  inviteeName?: string;
  seatNumber?: string;
  tag?: string;
  qrContent?: unknown;
  /** Colours for this theme */
  ink: string;
  muted: string;
  line: string;
  surface: string;
  label?: string;
  font: string;
  labelFont: string;
}

/** The guest's name, seat and entry QR, styled to the theme. */
export function GuestPass({ inviteeName, seatNumber, tag, qrContent, ink, muted, line, surface, label = 'Admit', font, labelFont }: PassProps) {
  return (
    <div data-theme-pass="" style={{ margin: '28px 0 0', border: `1px solid ${line}`, background: surface, padding: '24px 20px', textAlign: 'center', color: ink }}>
      <div style={{ fontFamily: labelFont, fontSize: 10, letterSpacing: '0.32em', textTransform: 'uppercase', color: muted }}>{label}</div>
      <div style={{ fontFamily: font, fontSize: 30, lineHeight: 1.1, marginTop: 8 }}>{inviteeName || 'Our honoured guest'}</div>
      {(seatNumber || tag) && (
        <div style={{ marginTop: 10, display: 'flex', justifyContent: 'center', gap: 14, fontFamily: labelFont, fontSize: 11, letterSpacing: '0.18em', textTransform: 'uppercase', color: muted }}>
          {seatNumber && <span>Table {seatNumber}</span>}
          {tag && <span>{tag}</span>}
        </div>
      )}
      <div style={{ marginTop: 18, display: 'flex', justifyContent: 'center' }}>
        {qrContent ? (
          qrContent as ReactNode
        ) : (
          <div style={{ width: 132, height: 132, border: `1px dashed ${line}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontFamily: labelFont, fontSize: 10, letterSpacing: '0.24em', textTransform: 'uppercase', color: muted }}>
            Entry QR
          </div>
        )}
      </div>
      <div style={{ marginTop: 12, fontFamily: labelFont, fontSize: 10, letterSpacing: '0.18em', textTransform: 'uppercase', color: muted }}>Show this at the gate</div>
    </div>
  );
}

/** One "label / value" line in a details list. */
export function Detail({ label, value, labelStyle, valueStyle }: { label: string; value: string; labelStyle: CSSProperties; valueStyle: CSSProperties }) {
  if (!value) return null;
  return (
    <div style={{ padding: '14px 0' }}>
      <div style={labelStyle}>{label}</div>
      <div style={valueStyle}>{value}</div>
    </div>
  );
}

const COLOUR_NAMES: Record<string, string> = {
  wine: '#6E1F2B', burgundy: '#6E1F2B', maroon: '#5C1A1B', red: '#B3261E', coral: '#E3735E', peach: '#F2B48C',
  orange: '#D9692B', gold: '#C9963A', yellow: '#E8C547', mustard: '#C9A227', champagne: '#E9D8B4', cream: '#F3E9D2',
  ivory: '#F6F1E3', white: '#FFFFFF', silver: '#BFC3C7', grey: '#8D9196', gray: '#8D9196', black: '#1B1B1B',
  green: '#1E6B47', emerald: '#1E6B57', olive: '#6B6B2E', teal: '#1F6F6F', blue: '#1F4E9C', navy: '#1C2B4A',
  royal: '#2547A8', sky: '#7DB3E0', purple: '#5B2A86', lilac: '#B79AD6', lavender: '#B9A7DA', pink: '#E58FB0',
  rose: '#D98A93', fuchsia: '#C2185B', magenta: '#B0127A', brown: '#6B4426', coffee: '#4B3226', nude: '#D7B79C',
  terracotta: '#A4492A', rust: '#A4492A', indigo: '#27346B', forest: '#2F5D3A', ochre: '#C08A2E', mint: '#9FD8C3',
};

/** Colour names ("Wine & Gold") to up to five hex swatches. */
export function colourSwatches(colours: string): string[] {
  return colours
    .toLowerCase()
    .split(/[,&/]|\band\b/)
    .map((part) => part.trim().split(/\s+/).map((word) => COLOUR_NAMES[word]).find(Boolean))
    .filter((hex): hex is string => Boolean(hex))
    .slice(0, 5);
}
