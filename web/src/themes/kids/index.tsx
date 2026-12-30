import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  cream: '#FFF7E8',
  paper: '#FFFFFF',
  red: '#F2542D',
  sun: '#FFC53D',
  sky: '#3FA7D6',
  grass: '#59A96A',
  ink: '#1F2A44',
  muted: '#55607A',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.manrope, fontSize: 11, fontWeight: 800, letterSpacing: '0.16em', textTransform: 'uppercase', color: C.muted,
  };
  const value: CSSProperties = { fontFamily: FONTS.manrope, fontSize: 17, fontWeight: 700, lineHeight: 1.3, marginTop: 4, color: C.ink };
  return { label, value };
}

/** Party bunting strung across the top. */
function Bunting({ C }: { C: typeof BASE }) {
  const colours = [C.red, C.sun, C.sky, C.grass];
  const flags = Array.from({ length: 11 }, (_, i) => i);
  return (
    <svg width="100%" height="46" viewBox="0 0 430 46" preserveAspectRatio="none" aria-hidden="true" style={{ display: 'block' }}>
      <path d="M0 6 Q215 30 430 6" stroke={C.ink} strokeWidth="1.2" fill="none" opacity="0.5" />
      {flags.map((i) => {
        const x = 12 + i * 37.5;
        const t = x / 430;
        const y = 6 + 4 * 24 * t * (1 - t); // follows the string's curve
        return <path key={i} d={`M${x} ${y} L${x + 26} ${y} L${x + 13} ${y + 24} Z`} fill={colours[i % 4]} />;
      })}
    </svg>
  );
}

/** One balloon on a string. */
function Balloon({ colour, ink, size = 44, tilt = 0, style }: { colour: string; ink: string; size?: number; tilt?: number; style?: CSSProperties }) {
  return (
    <svg width={size} height={size * 2} viewBox="0 0 44 88" aria-hidden="true" style={{ transform: `rotate(${tilt}deg)`, ...style }}>
      <path d="M22 54 C 22 64, 16 70, 22 88" stroke={ink} strokeWidth="1" fill="none" opacity="0.5" />
      <ellipse cx="22" cy="26" rx="19" ry="24" fill={colour} />
      <path d="M19 50 L25 50 L22 55 Z" fill={colour} />
      <ellipse cx="15" cy="17" rx="4" ry="7" fill="#fff" opacity="0.35" transform="rotate(-20 15 17)" />
    </svg>
  );
}

/** A little coloured card for one party detail. */
function Chip({ C, colour, label, value, tilt }: { C: typeof BASE; colour: string; label: string; value: string; tilt: number }) {
  const s = paint(C);
  if (!value) return null;
  return (
    <div style={{ background: C.paper, borderRadius: 18, padding: '14px 16px', boxShadow: `0 0 0 2px ${colour}, 4px 5px 0 ${colour}`, transform: `rotate(${tilt}deg)`, textAlign: 'left' }}>
      <div style={{ ...s.label, color: colour }}>{label}</div>
      <div style={s.value}>{value}</div>
    </div>
  );
}

export default function KidsTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  age, partyTheme, pickup, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'kids', colourway);
  const { label } = paint(C);
  const date = parseEventDate(eventDate);
  const years = text(age).replace(/\D/g, '').slice(0, 2);
  const name = text(eventName);

  return (
    <div style={{ ...frame, background: C.cream, color: C.ink, fontFamily: FONTS.manrope }}>
      <Bunting C={C} />

      <section style={{ position: 'relative', padding: '18px 22px 26px', textAlign: 'center' }}>
        <Balloon colour={C.sky} ink={C.ink} tilt={-12} style={{ position: 'absolute', left: 10, top: 10 }} />
        <Balloon colour={C.red} ink={C.ink} size={36} tilt={8} style={{ position: 'absolute', left: 46, top: 40 }} />
        <Balloon colour={C.grass} ink={C.ink} tilt={12} style={{ position: 'absolute', right: 10, top: 14 }} />
        <Balloon colour={C.sun} ink={C.ink} size={34} tilt={-6} style={{ position: 'absolute', right: 48, top: 46 }} />

        <div style={{ ...label, color: C.red, marginTop: 16 }}>Come and party!</div>

        {themeHeroImage && (
          <div style={{ margin: '18px auto 0', width: 150, height: 150, borderRadius: '50%', border: `6px solid ${C.paper}`, boxShadow: `0 0 0 3px ${C.sun}`, backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
        )}

        <div style={{ marginTop: 16, fontFamily: FONTS.manrope, fontWeight: 800, fontSize: name.length > 18 ? 34 : 42, lineHeight: 1.02, letterSpacing: '-0.02em', color: C.ink, padding: '0 34px' }}>
          {name}
        </div>

        {years && (
          <div style={{ margin: '18px auto 0', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
            <span style={{ fontWeight: 800, fontSize: 18, color: C.muted }}>is turning</span>
            {/* The age in a big sunny star-ish badge. */}
            <span style={{ position: 'relative', width: 96, height: 96, display: 'grid', placeItems: 'center' }}>
              <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true" style={{ position: 'absolute', inset: 0 }}>
                <path
                  fill={C.sun}
                  d={Array.from({ length: 24 }, (_, i) => {
                    const a = (i / 24) * Math.PI * 2;
                    const r = i % 2 ? 40 : 47;
                    return `${i ? 'L' : 'M'}${(48 + Math.cos(a) * r).toFixed(1)} ${(48 + Math.sin(a) * r).toFixed(1)}`;
                  }).join(' ') + ' Z'}
                />
              </svg>
              <span style={{ position: 'relative', fontWeight: 800, fontSize: 52, lineHeight: 1, color: C.ink }}>{years}</span>
            </span>
          </div>
        )}

        {text(partyTheme) && (
          <div style={{ marginTop: 16, display: 'inline-block', padding: '8px 16px', borderRadius: 999, background: C.sky, color: C.ink, fontWeight: 800, fontSize: 14 }}>
            {text(partyTheme)} party
          </div>
        )}
      </section>

      <section data-theme-details="" style={{ padding: '0 22px 8px', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
        <Chip C={C} colour={C.red} label="When" value={`${date.weekday.slice(0, 3)} ${date.day} ${date.month}`} tilt={-1.5} />
        <Chip C={C} colour={C.grass} label="Time" value={text(time)} tilt={1.5} />
        <div style={{ gridColumn: '1 / -1' }}>
          <Chip C={C} colour={C.sky} label="Where" value={text(location)} tilt={-0.6} />
        </div>
        {text(pickup) && <Chip C={C} colour={C.sun} label="Pick-up" value={text(pickup)} tilt={1} />}
        {text(dressCode) && (
          <div style={{ gridColumn: text(pickup) ? undefined : '1 / -1' }}>
            <Chip C={C} colour={C.red} label="Dress up" value={text(dressCode)} tilt={-1} />
          </div>
        )}
      </section>

      {text(note) && (
        <section data-theme-details="" style={{ padding: '18px 30px 0', textAlign: 'center' }}>
          <p style={{ margin: 0, fontWeight: 600, fontSize: 16, lineHeight: 1.55, color: C.ink }}>{text(note)}</p>
        </section>
      )}

      <section style={{ padding: '4px 16px 32px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.sky} surface={C.paper} label="Party guest"
          font={FONTS.manrope} labelFont={FONTS.manrope}
        />
      </section>
    </div>
  );
}
