import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  ivory: '#FBFAF5',
  paper: '#FFFFFF',
  mist: '#EEF1E9',
  sage: '#6E8B6A',
  leaf: '#9DB394',
  ink: '#2B3A2F',
  muted: '#66705F',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.32em', textTransform: 'uppercase', color: C.sage,
  };
  const small: CSSProperties = { fontFamily: FONTS.josefin, fontSize: 12, letterSpacing: '0.08em', color: C.muted, marginTop: 4 };
  return { label, small };
}

/** A small sprig of leaves, drawn in the theme's greens. */
function Sprig({ C, flip = false }: { C: typeof BASE; flip?: boolean }) {
  return (
    <svg width="74" height="22" viewBox="0 0 74 22" aria-hidden="true" style={{ transform: flip ? 'scaleX(-1)' : undefined }}>
      <path d="M2 11 H72" stroke={C.sage} strokeWidth="1" />
      {[14, 28, 42, 56].map((x, i) => (
        <g key={x}>
          <ellipse cx={x} cy={6} rx="6" ry="2.6" transform={`rotate(-28 ${x} 6)`} fill={i % 2 ? C.leaf : C.sage} />
          <ellipse cx={x + 6} cy={16} rx="6" ry="2.6" transform={`rotate(28 ${x + 6} 16)`} fill={i % 2 ? C.sage : C.leaf} />
        </g>
      ))}
    </svg>
  );
}

function Stop({ C, n, kicker, title, when, extra, last = false }: {
  C: typeof BASE; n: number; kicker: string; title: string; when: string; extra?: string; last?: boolean;
}) {
  const { label, small } = paint(C);
  return (
    <li style={{ position: 'relative', display: 'grid', gridTemplateColumns: '34px 1fr', gap: 16, paddingBottom: last ? 0 : 26 }}>
      {!last && <span aria-hidden="true" style={{ position: 'absolute', left: 16, top: 34, bottom: 0, width: 1, background: C.leaf }} />}
      <span style={{ width: 34, height: 34, borderRadius: '50%', border: `1px solid ${C.sage}`, display: 'grid', placeItems: 'center', fontFamily: FONTS.newsreader, fontSize: 16, color: C.sage, background: C.paper }}>
        {n}
      </span>
      <div>
        <div style={label}>{kicker}</div>
        <div style={{ fontFamily: FONTS.newsreader, fontSize: 21, lineHeight: 1.25, marginTop: 4, color: C.ink }}>{title}</div>
        {when && <div style={small}>{when}</div>}
        {extra && <div style={{ ...small, fontStyle: 'italic', fontFamily: FONTS.newsreader, fontSize: 15, letterSpacing: 0 }}>{extra}</div>}
      </div>
    </li>
  );
}

export default function WhiteWeddingTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  minister, reception, receptionTime, dressCode, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'whitewedding', colourway);
  const { label, small } = paint(C);
  const date = parseEventDate(eventDate);
  const names = text(eventName);
  const [first, second] = names.includes('&') ? names.split('&').map((s) => s.trim()) : [names, ''];

  return (
    <div style={{ ...frame, background: C.ivory, color: C.ink, fontFamily: FONTS.josefin }}>
      <section style={{ padding: '34px 24px 30px', textAlign: 'center' }}>
        <div style={label}>Together with their families</div>

        {/* A church window arch around the couple's names. */}
        <div style={{ margin: '22px auto 0', maxWidth: 320, padding: '46px 22px 30px', borderRadius: '160px 160px 6px 6px', border: `1px solid ${C.sage}`, outline: `1px solid ${C.leaf}55`, outlineOffset: 6, background: C.paper }}>
          {themeHeroImage && (
            <div style={{ margin: '-24px auto 22px', width: 180, height: 220, borderRadius: '90px 90px 4px 4px', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          )}
          <div style={{ fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 16, color: C.muted }}>the marriage of</div>
          <div style={{ marginTop: 10, fontFamily: FONTS.newsreader, fontSize: second ? 42 : 38, lineHeight: 1.02, letterSpacing: '-0.01em' }}>
            {first}
            {second && (
              <>
                <div style={{ fontStyle: 'italic', fontSize: 26, color: C.sage, margin: '6px 0' }}>and</div>
                {second}
              </>
            )}
          </div>
          <div style={{ marginTop: 18, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <Sprig C={C} />
            <Sprig C={C} flip />
          </div>
          <div style={{ marginTop: 14, fontSize: 12, letterSpacing: '0.3em', textTransform: 'uppercase' }}>{date.weekday}</div>
          <div style={{ fontFamily: FONTS.newsreader, fontSize: 26, marginTop: 4 }}>{date.day} {date.month} {date.year}</div>
        </div>
      </section>

      <section data-theme-details="" style={{ margin: '0 16px', padding: '26px 22px', background: C.mist, borderRadius: 6 }}>
        <div style={{ ...label, textAlign: 'center', marginBottom: 20 }}>Order of the day</div>
        <ol style={{ listStyle: 'none', margin: 0, padding: 0 }}>
          <Stop
            C={C} n={1} kicker="The ceremony" title={text(location, 'The church')} when={text(time)}
            extra={text(minister) ? `Officiated by ${text(minister)}` : ''} last={!text(reception)}
          />
          {text(reception) && <Stop C={C} n={2} kicker="The reception" title={text(reception)} when={text(receptionTime)} last />}
        </ol>
      </section>

      {(text(note) || text(dressCode)) && (
        <section data-theme-details="" style={{ padding: '26px 28px 0', textAlign: 'center' }}>
          {text(note) && (
            <p style={{ margin: 0, fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.6, color: C.ink }}>{text(note)}</p>
          )}
          {text(dressCode) && (
            <div style={{ marginTop: text(note) ? 20 : 0 }}>
              <div style={label}>Dress code</div>
              <div style={{ ...small, fontSize: 14, letterSpacing: 0, color: C.ink }}>{text(dressCode)}</div>
            </div>
          )}
        </section>
      )}

      <section style={{ padding: '4px 16px 32px' }}>
        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line={C.leaf} surface={C.paper} label="Reserved for"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
