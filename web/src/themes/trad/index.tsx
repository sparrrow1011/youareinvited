import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, colourSwatches, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  cream: '#F6EEDF',
  paper: '#FBF6EC',
  coral: '#B8432B',
  gold: '#C9963A',
  green: '#1E4A38',
  ink: '#2A1C14',
  muted: '#7A6450',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  /** Woven aso-oke stripes. */
  const asoOke = `repeating-linear-gradient(90deg,
    ${C.coral} 0 14px, ${C.gold} 14px 18px, ${C.green} 18px 30px, ${C.gold} 30px 34px,
    ${C.cream} 34px 38px, ${C.coral} 38px 46px)`;
  const weave = 'repeating-linear-gradient(0deg, rgba(0,0,0,0.12) 0 1px, transparent 1px 4px)';

  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.coral,
  };
  const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 20, lineHeight: 1.3, marginTop: 4, color: C.ink };
  return { asoOke, weave, label, value };
}

export default function TradTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  families, colours, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'trad', colourway);
  const { asoOke, weave, label, value } = paint(C);
  const date = parseEventDate(eventDate);
  const names = text(eventName);
  const [first, second] = names.includes('&') ? names.split('&').map((s) => s.trim()) : [names, ''];
  const coloursText = text(colours);
  const palette = colourSwatches(coloursText);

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
      <section data-theme-details="" style={{ background: C.paper, margin: '0 16px', padding: '26px 24px', borderTop: `3px solid ${C.coral}` }}>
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
