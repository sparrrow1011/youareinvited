import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  black: '#0E0E10',
  panel: '#17171A',
  gold: '#D4B676',
  deep: '#8A6F33',
  ivory: '#F4EFE4',
  muted: '#B9B2A3',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.38em', textTransform: 'uppercase', color: C.gold,
  };
  return { label };
}

/** "Cocktails | 7:00 pm" lines into the evening's running order. */
function running(raw: string): { title: string; when: string }[] {
  return raw
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter((parts) => parts[0])
    .map(([title, when = '']) => ({ title, when }))
    .slice(0, 6);
}

/** An art deco sunburst fan. */
function Fan({ C }: { C: typeof BASE }) {
  const rays = Array.from({ length: 13 }, (_, i) => i);
  return (
    <svg width="220" height="110" viewBox="0 0 220 110" aria-hidden="true" style={{ display: 'block', margin: '0 auto' }}>
      {rays.map((i) => {
        const a = Math.PI + (i / 12) * Math.PI;
        const r = i % 2 ? 84 : 104;
        return <line key={i} x1="110" y1="108" x2={(110 + Math.cos(a) * r).toFixed(2)} y2={(108 + Math.sin(a) * r).toFixed(2)} stroke={C.gold} strokeWidth={i % 2 ? 0.8 : 1.4} />;
      })}
      <path d="M50 108 A60 60 0 0 1 170 108" stroke={C.gold} strokeWidth="1" fill="none" />
      <path d="M78 108 A32 32 0 0 1 142 108 Z" fill={C.gold} />
    </svg>
  );
}

/** Stepped deco corners for a panel. */
function corners(C: typeof BASE): CSSProperties {
  const step = (x: string, y: string) =>
    `linear-gradient(${C.gold}, ${C.gold}) ${x} ${y} / 18px 1px no-repeat, linear-gradient(${C.gold}, ${C.gold}) ${x} ${y} / 1px 18px no-repeat`;
  return { background: [step('8px', '8px'), step('calc(100% - 8px)', '8px'), step('8px', 'calc(100% - 8px)'), step('calc(100% - 8px)', 'calc(100% - 8px)')].join(', ') };
}

export default function GalaTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  presentedBy, programme, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'gala', colourway);
  const { label } = paint(C);
  const date = parseEventDate(eventDate);
  const name = text(eventName);
  const order = running(text(programme));

  return (
    <div style={{ ...frame, background: C.black, color: C.ivory, fontFamily: FONTS.josefin }}>
      <section style={{ margin: 12, padding: '34px 22px 30px', textAlign: 'center', border: `1px solid ${C.gold}66`, ...corners(C) }}>
        <Fan C={C} />
        {themeHeroImage && (
          // The picture keeps its own shape, so a wide logo is never cropped, and
          // the ivory mat keeps a dark logo with a clear background readable.
          <div data-theme-photo="" style={{ width: 'fit-content', maxWidth: '100%', boxSizing: 'border-box', margin: '0 auto', padding: 4, border: `1px solid ${C.gold}` }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={themeHeroImage} alt="" style={{ display: 'block', maxWidth: '100%', maxHeight: 240, width: 'auto', height: 'auto', boxSizing: 'border-box', padding: 8, background: C.ivory }} />
          </div>
        )}
        {text(presentedBy) && (
          <div style={{ marginTop: 18, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 16, lineHeight: 1.4, color: C.muted }}>
            {text(presentedBy)}
            <div>requests the pleasure of your company at</div>
          </div>
        )}
        <div style={{ marginTop: text(presentedBy) ? 14 : 20, fontFamily: FONTS.josefin, fontWeight: 300, fontSize: name.length > 22 ? 28 : 34, lineHeight: 1.15, letterSpacing: '0.16em', textTransform: 'uppercase', color: C.ivory }}>
          {name}
        </div>
        <div aria-hidden="true" style={{ margin: '20px auto', width: 120, height: 7, borderTop: `1px solid ${C.gold}`, borderBottom: `1px solid ${C.gold}` }} />
        <div style={{ fontFamily: FONTS.newsreader, fontSize: 22, color: C.gold }}>
          {date.weekday}, {date.day} {date.month} {date.year}
        </div>
        {text(time) && <div style={{ ...label, color: C.muted, marginTop: 8 }}>{text(time)}</div>}
        {text(dressCode) && (
          <div style={{ marginTop: 18, display: 'inline-block', padding: '7px 16px', border: `1px solid ${C.gold}`, ...label, letterSpacing: '0.3em' }}>
            {text(dressCode)}
          </div>
        )}
      </section>

      <section data-theme-details="" style={{ margin: '0 12px', padding: '22px 22px', background: C.panel, textAlign: 'center' }}>
        {text(location) && (
          <>
            <div style={label}>The venue</div>
            <div style={{ fontFamily: FONTS.newsreader, fontSize: 20, lineHeight: 1.35, marginTop: 6 }}>{text(location)}</div>
          </>
        )}
        {order.length > 0 && (
          <div style={{ marginTop: text(location) ? 22 : 0 }}>
            <div style={label}>The evening</div>
            <ol style={{ listStyle: 'none', margin: '10px auto 0', padding: 0, maxWidth: 300 }}>
              {order.map((item) => (
                <li key={item.title + item.when} style={{ display: 'flex', alignItems: 'baseline', gap: 8, padding: '6px 0', fontFamily: FONTS.newsreader, fontSize: 17 }}>
                  <span>{item.title}</span>
                  <span aria-hidden="true" style={{ flex: 1, borderBottom: `1px dotted ${C.gold}88`, transform: 'translateY(-4px)' }} />
                  <span style={{ color: C.gold }}>{item.when}</span>
                </li>
              ))}
            </ol>
          </div>
        )}
      </section>

      {text(note) && (
        <section data-theme-details="" style={{ padding: '24px 30px 0', textAlign: 'center' }}>
          <p style={{ margin: 0, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 17, lineHeight: 1.6, color: C.muted }}>{text(note)}</p>
        </section>
      )}

      <section style={{ padding: '4px 16px 32px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.black} muted={C.deep} line={C.gold} surface={C.ivory} label="Admit"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
