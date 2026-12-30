import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  parchment: '#F6F2E9',
  paper: '#FFFDF8',
  navy: '#1B2A4A',
  gold: '#C8A04A',
  ink: '#1B2233',
  muted: '#5E6576',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.muted,
  };
  const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 19, lineHeight: 1.35, marginTop: 5, color: C.ink };
  return { label, value };
}

/** A mortarboard, drawn flat. */
function Cap({ C, size = 64 }: { C: typeof BASE; size?: number }) {
  return (
    <svg width={size} height={size * 0.75} viewBox="0 0 64 48" aria-hidden="true" style={{ display: 'block', margin: '0 auto' }}>
      <path d="M32 4 L62 16 L32 28 L2 16 Z" fill={C.parchment} />
      <path d="M14 22 V34 C 14 40, 50 40, 50 34 V22 L32 29 Z" fill={C.parchment} opacity="0.85" />
      <path d="M32 16 L54 20 V36" stroke={C.gold} strokeWidth="2" fill="none" />
      <circle cx="54" cy="38" r="3" fill={C.gold} />
    </svg>
  );
}

export default function GraduationTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  graduate, degree, school, classOf, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'graduation', colourway);
  const { label, value } = paint(C);
  const date = parseEventDate(eventDate);
  const year = text(classOf, String(date.year)).replace(/^class of\s*/i, '');
  const name = text(graduate, text(eventName));

  return (
    <div style={{ ...frame, background: C.parchment, color: C.ink, fontFamily: FONTS.josefin }}>
      {/* The school-colour band with the cap, its tassel hanging over the edge. */}
      <section style={{ position: 'relative', background: C.navy, color: C.parchment, padding: '30px 24px 54px', textAlign: 'center' }}>
        <Cap C={C} />
        <div style={{ ...label, color: C.gold, marginTop: 12 }}>The class of</div>
        <div style={{ fontFamily: FONTS.newsreader, fontSize: 76, lineHeight: 0.95, letterSpacing: '-0.02em', marginTop: 4 }}>{year}</div>
        <span aria-hidden="true" style={{ position: 'absolute', right: 26, bottom: -24, width: 2, height: 52, background: C.gold }} />
        <span aria-hidden="true" style={{ position: 'absolute', right: 20, bottom: -40, width: 14, height: 18, borderRadius: '2px 2px 7px 7px', background: `repeating-linear-gradient(90deg, ${C.gold} 0 2px, transparent 2px 3px)` }} />
      </section>

      <section style={{ padding: '0 24px 26px', textAlign: 'center' }}>
        {themeHeroImage && (
          <div style={{ margin: '-30px auto 0', width: 150, height: 150, borderRadius: '50%', border: `5px solid ${C.parchment}`, boxShadow: `0 0 0 1px ${C.gold}`, backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center', position: 'relative' }} />
        )}
        <div style={{ ...label, marginTop: themeHeroImage ? 18 : 48 }}>Please join us to celebrate</div>
        <div style={{ marginTop: 10, fontFamily: FONTS.newsreader, fontSize: name.length > 24 ? 32 : 40, lineHeight: 1.08, color: C.ink }}>{name}</div>

        {(text(degree) || text(school)) && (
          /* A diploma ribbon with the degree and school. */
          <div style={{ margin: '20px auto 0', maxWidth: 330, padding: '14px 18px', background: C.paper, borderTop: `2px solid ${C.gold}`, borderBottom: `2px solid ${C.gold}` }}>
            {text(degree) && <div style={{ fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 19, lineHeight: 1.3, color: C.navy }}>{text(degree)}</div>}
            {text(school) && <div style={{ ...label, marginTop: text(degree) ? 8 : 0, color: C.ink }}>{text(school)}</div>}
          </div>
        )}

        <div style={{ marginTop: 22, display: 'inline-flex', alignItems: 'center', gap: 12, fontFamily: FONTS.josefin, fontSize: 13, letterSpacing: '0.16em', textTransform: 'uppercase', color: C.navy }}>
          <span>{date.weekday}</span>
          <span style={{ width: 5, height: 5, borderRadius: '50%', background: C.gold }} />
          <span>{date.day} {date.month} {date.year}</span>
        </div>
      </section>

      <section data-theme-details="" style={{ margin: '0 16px', padding: '6px 22px 10px', background: C.paper, borderLeft: `3px solid ${C.navy}`, textAlign: 'left' }}>
        <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
        <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
        <Detail label="Dress code" value={text(dressCode)} labelStyle={label} valueStyle={{ ...value, fontSize: 16 }} />
      </section>

      {text(note) && (
        <section data-theme-details="" style={{ padding: '24px 30px 0', textAlign: 'center' }}>
          <p style={{ margin: 0, fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.6, color: C.ink }}>{text(note)}</p>
        </section>
      )}

      <section style={{ padding: '4px 16px 32px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.gold} surface={C.paper} label="Admit"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
