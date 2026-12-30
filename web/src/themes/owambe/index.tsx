import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  night: '#24062F',
  plum: '#4A0E4E',
  magenta: '#E0218A',
  gold: '#F4C430',
  goldDeep: '#C8961B',
  cream: '#FFF6E5',
  ink: '#24062F',
  muted: '#7B5A80',
};

/** Gold confetti and sequins. */
/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const confetti = [
    `radial-gradient(circle at 12% 18%, ${C.gold} 0 3px, transparent 4px)`,
    `radial-gradient(circle at 82% 9%, ${C.magenta} 0 4px, transparent 5px)`,
    `radial-gradient(circle at 68% 31%, ${C.gold} 0 2px, transparent 3px)`,
    `radial-gradient(circle at 28% 42%, #fff 0 2px, transparent 3px)`,
    `radial-gradient(circle at 90% 47%, ${C.gold} 0 3px, transparent 4px)`,
    `radial-gradient(circle at 6% 63%, ${C.magenta} 0 3px, transparent 4px)`,
    'radial-gradient(circle at 50% 0%, rgba(224,33,138,0.45), transparent 55%)',
    `linear-gradient(170deg, ${C.plum} 0%, ${C.night} 70%)`,
  ].join(', ');

  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 11, fontWeight: 700, letterSpacing: '0.28em', textTransform: 'uppercase', color: C.magenta,
  };
  const value: CSSProperties = { fontFamily: FONTS.noto, fontSize: 19, lineHeight: 1.3, marginTop: 4, color: C.ink };
  return { confetti, label, value };
}

export default function OwambeTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  celebrating, dressCode, music, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'owambe', colourway);
  const { confetti, label, value } = paint(C);
  const date = parseEventDate(eventDate);
  const name = text(eventName);

  return (
    <div style={{ ...frame, background: C.night, color: C.cream, fontFamily: FONTS.josefin }}>
      <section style={{ position: 'relative', padding: '34px 26px 40px', backgroundImage: confetti, textAlign: 'center' }}>
        <div style={{ display: 'inline-block', padding: '7px 16px', border: `1.5px solid ${C.gold}`, borderRadius: 999, fontSize: 11, fontWeight: 700, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.gold }}>
          It&apos;s an owambe
        </div>

        <div style={{ marginTop: 26, fontFamily: FONTS.noto, fontWeight: 800, fontSize: 60, lineHeight: 0.9, letterSpacing: '-0.03em', textTransform: 'uppercase', color: C.cream, textShadow: `4px 4px 0 ${C.magenta}` }}>
          {name}
        </div>
        {text(celebrating) && (
          <div style={{ marginTop: 16, fontFamily: FONTS.noto, fontStyle: 'italic', fontSize: 22, color: C.gold }}>
            {text(celebrating)}
          </div>
        )}

        {themeHeroImage && (
          <div style={{ position: 'relative', margin: '28px auto 0', width: 250, height: 250 }}>
            <div style={{ position: 'absolute', inset: -10, borderRadius: '50%', background: `conic-gradient(${C.gold}, ${C.magenta}, ${C.gold}, ${C.magenta}, ${C.gold})` }} />
            <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `4px solid ${C.night}`, backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        )}

        <div style={{ marginTop: 30, display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 12 }}>
          <div style={{ textAlign: 'right', fontSize: 13, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase' }}>{date.weekday}</div>
          <div style={{ width: 86, height: 86, borderRadius: '50%', background: C.gold, color: C.night, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
            <div style={{ fontFamily: FONTS.noto, fontWeight: 800, fontSize: 36, lineHeight: 1 }}>{date.day}</div>
            <div style={{ fontSize: 10, fontWeight: 700, letterSpacing: '0.16em', textTransform: 'uppercase' }}>{date.month.slice(0, 3)}</div>
          </div>
          <div style={{ textAlign: 'left', fontSize: 13, fontWeight: 700, letterSpacing: '0.2em', textTransform: 'uppercase' }}>{date.month} {date.year}</div>
        </div>
      </section>

      <section data-theme-details="" style={{ background: C.cream, color: C.ink, padding: '30px 24px 32px', borderTopLeftRadius: 28, borderTopRightRadius: 28 }}>
        {text(note) && (
          <p style={{ margin: '0 0 20px', fontFamily: FONTS.noto, fontSize: 18, lineHeight: 1.55, textAlign: 'center' }}>
            {text(note)}
          </p>
        )}
        {(text(time) || text(music)) && <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', columnGap: 16, borderTop: `2px dashed ${C.goldDeep}66` }}>
          <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
          <Detail label="Music" value={text(music)} labelStyle={label} valueStyle={value} />
        </div>}
        {(text(location) || text(dressCode)) && <div style={{ borderTop: `2px dashed ${C.goldDeep}66` }}>
          <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
          <Detail label="Dress code" value={text(dressCode)} labelStyle={label} valueStyle={value} />
        </div>}

        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.goldDeep} surface="#fff" label="Special guest"
          font={FONTS.noto} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
