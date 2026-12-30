import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, colourSwatches, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  deep: '#0F2A22',
  panel: '#163A2F',
  gold: '#C9A55A',
  pale: '#E6CF95',
  ivory: '#F7F1E3',
  soft: '#BFC8BE',
};

/** "70" → "th", "21" → "st". Empty when the age isn't a number. */
export function ordinal(age: string): string {
  const n = Number.parseInt(age, 10);
  if (!Number.isFinite(n)) return '';
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return 'th';
  return ({ 1: 'st', 2: 'nd', 3: 'rd' } as Record<number, string>)[n % 10] || 'th';
}

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.34em', textTransform: 'uppercase', color: C.gold,
  };
  const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 19, lineHeight: 1.35, marginTop: 5, color: C.ivory };
  return { label, value };
}

/** One laurel branch; mirrored for the other side of the age. */
function Laurel({ C, flip = false }: { C: typeof BASE; flip?: boolean }) {
  const leaves = [0, 1, 2, 3, 4, 5];
  return (
    <svg width="46" height="120" viewBox="0 0 46 120" aria-hidden="true" style={{ transform: flip ? 'scaleX(-1)' : undefined, flex: 'none' }}>
      <path d="M38 116 C 12 96, 6 52, 22 6" stroke={C.gold} strokeWidth="1.2" fill="none" />
      {leaves.map((i) => {
        const y = 104 - i * 18;
        const x = 30 - Math.sin((i / 5) * Math.PI * 0.9) * 16 - i * 0.6;
        return (
          <g key={i}>
            <ellipse cx={x - 7} cy={y} rx="8" ry="3.2" transform={`rotate(-40 ${x - 7} ${y})`} fill={C.gold} />
            <ellipse cx={x + 6} cy={y - 6} rx="8" ry="3.2" transform={`rotate(30 ${x + 6} ${y - 6})`} fill={i % 2 ? C.pale : C.gold} />
          </g>
        );
      })}
    </svg>
  );
}

function Diamond({ C }: { C: typeof BASE }) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, margin: '20px 0' }}>
      <span style={{ width: 60, height: 1, background: C.gold }} />
      <span style={{ width: 7, height: 7, transform: 'rotate(45deg)', background: C.gold }} />
      <span style={{ width: 60, height: 1, background: C.gold }} />
    </div>
  );
}

export default function JubileeTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  age, honoree, milestone, colours, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'jubilee', colourway);
  const { label, value } = paint(C);
  const date = parseEventDate(eventDate);
  const years = text(age).replace(/\D/g, '');
  const suffix = ordinal(years);
  const name = text(honoree, text(eventName));
  const coloursText = text(colours);
  const palette = colourSwatches(coloursText);

  return (
    <div style={{ ...frame, background: C.deep, color: C.ivory, fontFamily: FONTS.josefin }}>
      {/* A fine double gold frame around the whole invitation. */}
      <div style={{ margin: 12, border: `1px solid ${C.gold}`, outline: `1px solid ${C.gold}66`, outlineOffset: -7, padding: '34px 22px 30px', textAlign: 'center' }}>
        <div style={label}>You are invited to celebrate</div>

        {years ? (
          <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Laurel C={C} />
            <div style={{ fontFamily: FONTS.newsreader, fontSize: 112, lineHeight: 0.9, color: C.gold, letterSpacing: '-0.03em', display: 'flex', alignItems: 'flex-start' }}>
              {years}
              <span style={{ fontSize: 30, marginTop: 10, marginLeft: 2, fontStyle: 'italic', letterSpacing: 0 }}>{suffix}</span>
            </div>
            <Laurel C={C} flip />
          </div>
        ) : (
          <Diamond C={C} />
        )}
        <div style={{ marginTop: years ? 8 : 0, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 20, color: C.pale }}>
          {text(milestone, 'Birthday')}
        </div>

        {themeHeroImage && (
          <div style={{ margin: '24px auto 0', width: 176, height: 220, borderRadius: '50%', padding: 5, border: `1px solid ${C.gold}` }}>
            <div style={{ width: '100%', height: '100%', borderRadius: '50%', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        )}

        <div style={{ marginTop: 22, fontFamily: FONTS.newsreader, fontSize: name.length > 26 ? 30 : 36, lineHeight: 1.1, color: C.ivory }}>{name}</div>

        <Diamond C={C} />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', alignItems: 'center', gap: 14 }}>
          <div style={{ ...label, color: C.soft, textAlign: 'right' }}>{date.weekday}</div>
          <div style={{ fontFamily: FONTS.newsreader, fontSize: 30, lineHeight: 1, color: C.gold, padding: '8px 14px', borderLeft: `1px solid ${C.gold}66`, borderRight: `1px solid ${C.gold}66` }}>
            {date.day}
            <div style={{ ...label, fontSize: 9, marginTop: 6 }}>{date.month}</div>
          </div>
          <div style={{ ...label, color: C.soft, textAlign: 'left' }}>{date.year}</div>
        </div>
      </div>

      <section data-theme-details="" style={{ margin: '0 12px', padding: '6px 22px 10px', background: C.panel, textAlign: 'center' }}>
        <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
        <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
        {coloursText && (
          <div style={{ padding: '14px 0' }}>
            <div style={label}>Colours of the day</div>
            {palette.length > 0 && (
              <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 10 }}>
                {palette.map((hex) => (
                  <span key={hex} style={{ width: 22, height: 22, borderRadius: '50%', background: hex, boxShadow: `0 0 0 1px ${C.gold}` }} />
                ))}
              </div>
            )}
            <div style={{ ...value, fontSize: 16 }}>{coloursText}</div>
          </div>
        )}
        <Detail label="Dress code" value={text(dressCode)} labelStyle={label} valueStyle={{ ...value, fontSize: 16 }} />
      </section>

      {text(note) && (
        <section data-theme-details="" style={{ padding: '24px 30px 0', textAlign: 'center' }}>
          <p style={{ margin: 0, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 18, lineHeight: 1.6, color: C.pale }}>{text(note)}</p>
        </section>
      )}

      <section style={{ padding: '4px 16px 32px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.deep} muted={C.panel} line={C.gold} surface={C.ivory} label="An honoured guest"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
