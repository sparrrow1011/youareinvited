import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  ivory: '#FAF6EE',
  navy: '#17284A',
  navyDeep: '#0F1C36',
  gold: '#B8913E',
  goldSoft: '#E6D3A3',
  ink: '#1C2232',
  muted: '#6A6F7C',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.32em', textTransform: 'uppercase', color: C.gold,
  };
  const value: CSSProperties = { fontFamily: FONTS.noto, fontSize: 18, lineHeight: 1.4, marginTop: 4, color: C.ink };
  return { label, value };
}

function Rule({ C }: { C: typeof BASE }) {
  return (
    <div aria-hidden="true" style={{ display: 'flex', alignItems: 'center', gap: 12, margin: '22px auto', width: 180 }}>
      <span style={{ flex: 1, height: 1, background: C.gold }} />
      <span style={{ width: 7, height: 7, transform: 'rotate(45deg)', border: `1px solid ${C.gold}` }} />
      <span style={{ flex: 1, height: 1, background: C.gold }} />
    </div>
  );
}

export default function ThanksgivingTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  reason, scripture, scriptureRef, reception, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'thanksgiving', colourway);
  const { label, value } = paint(C);
  const date = parseEventDate(eventDate);

  return (
    <div style={{ ...frame, background: C.ivory, color: C.ink, fontFamily: FONTS.josefin }}>
      <section style={{ background: `linear-gradient(180deg, ${C.navy}, ${C.navyDeep})`, color: C.ivory, padding: '38px 28px 46px', textAlign: 'center' }}>
        <div style={{ ...label, color: C.goldSoft }}>Order of service</div>
        <div style={{ marginTop: 18, fontFamily: FONTS.noto, fontSize: 15, letterSpacing: '0.36em', textTransform: 'uppercase', color: C.goldSoft }}>
          Thanksgiving service
        </div>
        <Rule C={C} />
        <div style={{ fontFamily: FONTS.noto, fontSize: 44, lineHeight: 1.05 }}>
          {text(eventName)}
        </div>
        {text(reason) && (
          <div style={{ marginTop: 14, fontFamily: FONTS.noto, fontStyle: 'italic', fontSize: 18, lineHeight: 1.45, color: C.goldSoft }}>
            {text(reason)}
          </div>
        )}

        {themeHeroImage && (
          <div style={{ margin: '28px auto 0', width: 230, height: 290, border: `1px solid ${C.gold}`, padding: 8 }}>
            <div style={{ width: '100%', height: '100%', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        )}
      </section>

      <section style={{ margin: '-22px 18px 0', position: 'relative', background: '#fff', border: `1px solid ${C.goldSoft}`, padding: '26px 22px', textAlign: 'center' }}>
        <div style={label}>{date.weekday}</div>
        <div style={{ fontFamily: FONTS.noto, fontSize: 30, marginTop: 6 }}>{date.day} {date.month} {date.year}</div>
        {text(time) && (
          <div style={{ fontFamily: FONTS.josefin, fontSize: 13, letterSpacing: '0.2em', textTransform: 'uppercase', color: C.muted, marginTop: 6 }}>
            {text(time)}
          </div>
        )}
      </section>

      <section data-theme-details="" style={{ padding: '26px 26px 34px' }}>
        <blockquote style={{ margin: 0, padding: '0 6px', textAlign: 'center' }}>
          <p style={{ margin: 0, fontFamily: FONTS.noto, fontStyle: 'italic', fontSize: 19, lineHeight: 1.55, color: C.navy }}>
            “{text(scripture, 'O give thanks unto the Lord, for he is good: for his mercy endureth for ever.')}”
          </p>
          <footer style={{ ...label, marginTop: 10 }}>{text(scriptureRef, text(scripture) ? '' : 'Psalm 136:1')}</footer>
        </blockquote>
        <Rule C={C} />
        {text(note) && (
          <p style={{ margin: 0, fontFamily: FONTS.noto, fontSize: 17, lineHeight: 1.6, textAlign: 'center', color: C.ink }}>
            {text(note)}
          </p>
        )}

        <div style={{ marginTop: 18, borderTop: `1px solid ${C.goldSoft}` }}>
          <Detail label="Church" value={text(location)} labelStyle={label} valueStyle={value} />
          <Detail label="Reception" value={text(reception)} labelStyle={label} valueStyle={value} />
        </div>

        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.goldSoft} surface="#fff" label="Reserved for"
          font={FONTS.noto} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
