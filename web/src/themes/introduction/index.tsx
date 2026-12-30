import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, colourSwatches, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  cream: '#F5EBDD',
  paper: '#FBF4EA',
  clay: '#E7CDB4',
  terracotta: '#A4492A',
  gold: '#C08A2E',
  kola: '#7A3B1E',
  ink: '#3B2416',
  muted: '#7A5C44',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.terracotta,
  };
  const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 19, lineHeight: 1.35, marginTop: 4, color: C.ink };
  // Carved calabash band: a zigzag in gold over the main colour.
  const carving = `linear-gradient(135deg, transparent 0 10px, ${C.gold} 10px 12px, transparent 12px) 0 0 / 16px 16px,
    linear-gradient(225deg, transparent 0 10px, ${C.gold} 10px 12px, transparent 12px) 0 0 / 16px 16px, ${C.terracotta}`;
  return { label, value, carving };
}

/** Three kola nuts, each split down the middle. */
function Kola({ C, size = 18 }: { C: typeof BASE; size?: number }) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', justifyContent: 'center', gap: size * 0.7 }}>
      {[0, 1, 2].map((i) => (
        <span
          key={i}
          style={{
            position: 'relative', width: size * 1.35, height: size, borderRadius: '50%',
            background: `radial-gradient(circle at 35% 30%, ${C.gold}88, ${C.kola} 62%)`,
            transform: `rotate(${(i - 1) * 14}deg)`,
          }}
        >
          <span style={{ position: 'absolute', left: '50%', top: 2, bottom: 2, width: 1.5, marginLeft: -0.75, background: C.cream, opacity: 0.7 }} />
        </span>
      ))}
    </div>
  );
}

export default function IntroductionTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  groomFamily, brideFamily, introducing, colours, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'introduction', colourway);
  const { label, value, carving } = paint(C);
  const date = parseEventDate(eventDate);
  const first = text(groomFamily);
  const second = text(brideFamily);
  const families = first || second;
  const coloursText = text(colours);
  const palette = colourSwatches(coloursText);

  return (
    <div style={{ ...frame, background: C.cream, color: C.ink, fontFamily: FONTS.josefin }}>
      <div style={{ height: 18, background: carving }} />

      <section style={{ padding: '34px 26px 30px', textAlign: 'center' }}>
        <Kola C={C} />
        <div style={{ ...label, marginTop: 18 }}>An introduction</div>
        <div style={{ marginTop: 8, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 16, color: C.muted }}>
          {families ? 'with joy, the families of' : 'you are warmly invited to'}
        </div>

        <div style={{ marginTop: 14, fontFamily: FONTS.newsreader, fontSize: families ? 40 : 44, lineHeight: 1.02, letterSpacing: '-0.01em' }}>
          {families ? (
            <>
              {first}
              {first && second && (
                <div aria-hidden="true" style={{ margin: '10px auto', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12, color: C.gold }}>
                  <span style={{ width: 46, height: 1, background: C.gold }} />
                  <span style={{ fontStyle: 'italic', fontSize: 30 }}>&amp;</span>
                  <span style={{ width: 46, height: 1, background: C.gold }} />
                </div>
              )}
              {second}
            </>
          ) : (
            text(eventName)
          )}
        </div>

        {text(introducing) && (
          <p style={{ margin: '18px auto 0', maxWidth: 320, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 17, lineHeight: 1.5, color: C.ink }}>
            {text(introducing)}
          </p>
        )}

        {themeHeroImage && (
          <div style={{ margin: '26px auto 0', width: 230, height: 230, borderRadius: '50%', padding: 7, background: carving }}>
            <div style={{ width: '100%', height: '100%', borderRadius: '50%', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        )}

        {/* The date in a calabash bowl. */}
        <div style={{ margin: '28px auto 0', width: 168, position: 'relative' }}>
          <div style={{ height: 84, borderRadius: '0 0 84px 84px', background: C.terracotta, color: C.cream, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', boxShadow: `inset 0 -6px 0 ${C.kola}55` }}>
            <div style={{ fontFamily: FONTS.newsreader, fontSize: 40, lineHeight: 1 }}>{date.day}</div>
            <div style={{ fontSize: 10, letterSpacing: '0.26em', textTransform: 'uppercase', marginTop: 2 }}>{date.month}</div>
          </div>
          <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 6, background: C.gold, borderRadius: 3 }} />
          <div style={{ marginTop: 10, fontSize: 11, letterSpacing: '0.26em', textTransform: 'uppercase', color: C.muted }}>
            {date.weekday} · {date.year}
          </div>
        </div>
      </section>

      {[note, time, location, coloursText, dressCode].some((v) => text(v)) && (
        <section data-theme-details="" style={{ background: C.paper, margin: '0 16px', padding: '24px 22px', borderRadius: 18, boxShadow: `inset 0 0 0 1px ${C.clay}` }}>
          {text(note) && (
            <p style={{ margin: '0 0 16px', fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.55, textAlign: 'center', color: C.ink }}>
              {text(note)}
            </p>
          )}
          <div style={{ borderTop: `1px solid ${C.clay}` }}>
            <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
            <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
            {coloursText && (
              <div style={{ padding: '14px 0' }}>
                <div style={label}>Colours of the day</div>
                <div style={{ ...value, display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  {palette.map((hex) => (
                    <span key={hex} aria-hidden="true" style={{ width: 20, height: 20, borderRadius: '50%', background: hex, boxShadow: `0 0 0 2px ${C.paper}, 0 0 0 3px ${C.clay}` }} />
                  ))}
                  {coloursText}
                </div>
              </div>
            )}
            <Detail label="What to wear" value={text(dressCode)} labelStyle={label} valueStyle={value} />
          </div>
        </section>
      )}

      <section style={{ padding: '0 16px 30px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.clay} surface={C.paper} label="You are welcome"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
        <div style={{ marginTop: 22 }}><Kola C={C} size={12} /></div>
      </section>
      <div style={{ height: 12, background: carving }} />
    </div>
  );
}
