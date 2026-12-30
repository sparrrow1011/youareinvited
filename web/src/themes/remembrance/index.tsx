import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  stone: '#F2F0EC',
  paper: '#FBFAF8',
  charcoal: '#2E2F33',
  lilac: '#8C7FA6',
  lilacSoft: '#DCD6E6',
  ink: '#2E2F33',
  muted: '#76757C',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.32em', textTransform: 'uppercase', color: C.lilac,
  };
  return { label };
}

/** "Service of songs | Friday 6pm | Family house" style lines, one per row. */
function programme(raw: string): { title: string; when: string; where: string }[] {
  return raw
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter((parts) => parts[0])
    .map(([title, when = '', where = '']) => ({ title, when, where }));
}

export default function RemembranceTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  years, programme: programmeText, tribute, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'remembrance', colourway);
  const { label } = paint(C);
  const date = parseEventDate(eventDate);
  // Without a written programme, list the one service we know from the event itself.
  const when = [`${date.weekday} ${date.day} ${date.month}`, text(time)].filter(Boolean).join(', ');
  const fallbackProgramme = `Service | ${when} | ${text(location)}`;
  const events = programme(text(programmeText, fallbackProgramme));

  return (
    <div style={{ ...frame, background: C.stone, color: C.ink, fontFamily: FONTS.josefin }}>
      <section style={{ padding: '44px 28px 36px', textAlign: 'center' }}>
        <div style={label}>Celebrating the life of</div>

        <div style={{ margin: '28px auto 0', width: 200, height: 250, borderRadius: '50%', padding: 6, border: `1px solid ${C.lilacSoft}`, background: C.paper }}>
          {themeHeroImage ? (
            <div style={{ width: '100%', height: '100%', borderRadius: '50%', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center', filter: 'saturate(0.85)' }} />
          ) : (
            <div aria-hidden="true" style={{ width: '100%', height: '100%', borderRadius: '50%', background: `radial-gradient(circle at 50% 35%, ${C.lilacSoft}, ${C.stone} 70%)` }} />
          )}
        </div>

        <div style={{ marginTop: 26, fontFamily: FONTS.newsreader, fontSize: 44, lineHeight: 1.05, color: C.charcoal }}>
          {text(eventName)}
        </div>
        {text(years) && (
          <div style={{ marginTop: 12, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 20, color: C.muted }}>
            {text(years)}
          </div>
        )}
        <div aria-hidden="true" style={{ margin: '24px auto 0', width: 40, height: 1, background: C.lilac }} />
        {text(tribute) && (
          <p style={{ margin: '22px 0 0', fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.65, color: C.ink }}>
            {text(tribute)}
          </p>
        )}
      </section>

      <section data-theme-details="" style={{ background: C.paper, margin: '0 16px', padding: '24px 22px' }}>
        <div style={{ ...label, textAlign: 'center' }}>Order of events</div>
        {events.map((item, index) => (
          <div key={`${item.title}-${index}`} style={{ display: 'grid', gridTemplateColumns: '14px 1fr', gap: 14, padding: '16px 0', borderTop: index ? `1px solid ${C.lilacSoft}` : 'none' }}>
            <span aria-hidden="true" style={{ marginTop: 8, width: 8, height: 8, borderRadius: '50%', border: `1px solid ${C.lilac}` }} />
            <div>
              <div style={{ fontFamily: FONTS.newsreader, fontSize: 20 }}>{item.title}</div>
              {item.when && <div style={{ marginTop: 3, fontSize: 13, letterSpacing: '0.08em', color: C.muted }}>{item.when}</div>}
              {item.where && <div style={{ marginTop: 2, fontSize: 13, letterSpacing: '0.08em', color: C.muted }}>{item.where}</div>}
            </div>
          </div>
        ))}
      </section>

      <div style={{ padding: '0 16px 36px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.lilacSoft} surface={C.paper} label="With gratitude for your presence"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
        <p style={{ margin: '22px 0 0', textAlign: 'center', fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 15, color: C.muted }}>
          Forever in our hearts
        </p>
      </div>
    </div>
  );
}
