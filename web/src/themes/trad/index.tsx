import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, frame, parseEventDate, text } from '../shared';

const C = {
  cream: '#F6EEDF',
  paper: '#FBF6EC',
  coral: '#B8432B',
  gold: '#C9963A',
  green: '#1E4A38',
  ink: '#2A1C14',
  muted: '#7A6450',
};

/** Woven aso-oke stripes. */
const asoOke = `repeating-linear-gradient(90deg,
  ${C.coral} 0 14px, ${C.gold} 14px 18px, ${C.green} 18px 30px, ${C.gold} 30px 34px,
  ${C.cream} 34px 38px, ${C.coral} 38px 46px)`;
const weave = 'repeating-linear-gradient(0deg, rgba(0,0,0,0.12) 0 1px, transparent 1px 4px)';

const COLOUR_NAMES: Record<string, string> = {
  wine: '#6E1F2B', burgundy: '#6E1F2B', maroon: '#5C1A1B', red: '#B3261E', coral: '#E3735E', peach: '#F2B48C',
  orange: '#D9692B', gold: '#C9963A', yellow: '#E8C547', mustard: '#C9A227', champagne: '#E9D8B4', cream: '#F3E9D2',
  ivory: '#F6F1E3', white: '#FFFFFF', silver: '#BFC3C7', grey: '#8D9196', gray: '#8D9196', black: '#1B1B1B',
  green: '#1E6B47', emerald: '#1E6B57', olive: '#6B6B2E', teal: '#1F6F6F', blue: '#1F4E9C', navy: '#1C2B4A',
  royal: '#2547A8', sky: '#7DB3E0', purple: '#5B2A86', lilac: '#B79AD6', lavender: '#B9A7DA', pink: '#E58FB0',
  rose: '#D98A93', fuchsia: '#C2185B', magenta: '#B0127A', brown: '#6B4426', coffee: '#4B3226', nude: '#D7B79C',
};

function swatches(colours: string): string[] {
  return colours
    .toLowerCase()
    .split(/[,&/]|\band\b/)
    .map((part) => part.trim().split(/\s+/).map((word) => COLOUR_NAMES[word]).find(Boolean))
    .filter((hex): hex is string => Boolean(hex))
    .slice(0, 5);
}

const label: CSSProperties = {
  fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.coral,
};
const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 20, lineHeight: 1.3, marginTop: 4, color: C.ink };

export default function TradTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  families, colours, dressCode, note,
}: ThemeProps) {
  const date = parseEventDate(eventDate);
  const names = text(eventName);
  const [first, second] = names.includes('&') ? names.split('&').map((s) => s.trim()) : [names, ''];
  const coloursText = text(colours);
  const palette = swatches(coloursText);

  return (
    <div style={{ ...frame, background: C.cream, color: C.ink, fontFamily: FONTS.josefin }}>
      <div style={{ height: 22, backgroundImage: `${weave}, ${asoOke}` }} />

      <section style={{ padding: '38px 28px 34px', textAlign: 'center' }}>
        {text(families) && <div style={label}>{text(families)}</div>}
        <div style={{ marginTop: 10, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 16, color: C.muted }}>
          joyfully invite you to the
        </div>
        <div style={{ marginTop: 6, fontFamily: FONTS.josefin, fontSize: 13, letterSpacing: '0.34em', textTransform: 'uppercase', color: C.green }}>
          Traditional Engagement of
        </div>

        {themeHeroImage && (
          <div style={{ margin: '26px auto 0', width: 220, height: 280, borderRadius: '110px 110px 12px 12px', overflow: 'hidden', border: `3px solid ${C.gold}`, backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
        )}

        <div style={{ marginTop: 26, fontFamily: FONTS.newsreader, fontSize: 54, lineHeight: 0.95, letterSpacing: '-0.01em' }}>
          {first}
          {second && (
            <>
              <div style={{ fontStyle: 'italic', fontSize: 40, color: C.gold, margin: '6px 0' }}>&amp;</div>
              {second}
            </>
          )}
        </div>

        <div style={{ margin: '28px auto 0', display: 'inline-grid', gridTemplateColumns: 'auto auto auto', alignItems: 'center', gap: 16, color: C.green }}>
          <div style={{ borderTop: `1px solid ${C.gold}`, borderBottom: `1px solid ${C.gold}`, padding: '6px 0', fontSize: 11, letterSpacing: '0.26em', textTransform: 'uppercase' }}>{date.weekday}</div>
          <div style={{ fontFamily: FONTS.newsreader, fontSize: 46, lineHeight: 1 }}>{date.dayPadded}</div>
          <div style={{ borderTop: `1px solid ${C.gold}`, borderBottom: `1px solid ${C.gold}`, padding: '6px 0', fontSize: 11, letterSpacing: '0.26em', textTransform: 'uppercase' }}>{date.month} {date.year}</div>
        </div>
      </section>

      {[note, time, location, coloursText, dressCode].some((v) => text(v)) && (
      <section style={{ background: C.paper, margin: '0 16px', padding: '26px 24px', borderTop: `3px solid ${C.coral}` }}>
        {text(note) && (
          <p style={{ margin: '0 0 18px', fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.55, textAlign: 'center', color: C.ink }}>
            {text(note)}
          </p>
        )}
        <div style={{ borderTop: `1px solid ${C.gold}55` }}>
          <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
          <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
          {coloursText && <div style={{ padding: '14px 0' }}>
            <div style={label}>Colours of the day</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 8 }}>
              {palette.map((hex) => (
                <span key={hex} aria-hidden="true" style={{ width: 26, height: 26, borderRadius: '50%', background: hex, border: '2px solid #fff', boxShadow: `0 0 0 1px ${C.gold}` }} />
              ))}
              <span style={{ ...value, marginTop: 0 }}>{coloursText}</span>
            </div>
          </div>}
          <Detail label="Dress code" value={text(dressCode)} labelStyle={label} valueStyle={value} />
        </div>
      </section>
      )}

      <div style={{ padding: '0 16px 30px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={`${C.gold}88`} surface={C.paper} label="You are welcome"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </div>
      <div style={{ height: 14, backgroundImage: `${weave}, ${asoOke}` }} />
    </div>
  );
}
