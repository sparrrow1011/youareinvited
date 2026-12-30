import type { CSSProperties } from 'react';
import type { ThemeProps } from '../types';
import { Detail, FONTS, GuestPass, frame, parseEventDate, text } from '../shared';
import { inviteColours } from '../colourways';

const BASE = {
  sky: '#EAF3F8',
  cloud: '#FFFFFF',
  sage: '#7F9C86',
  blue: '#5B88A8',
  blush: '#F3DCD4',
  ink: '#28343C',
  muted: '#6C7C86',
};

/** The design's shared styles in the chosen colours. */
function paint(C: typeof BASE) {
  const sky = [
    'radial-gradient(ellipse 60% 22% at 18% 16%, rgba(255,255,255,0.95), transparent 70%)',
    'radial-gradient(ellipse 50% 18% at 84% 28%, rgba(255,255,255,0.9), transparent 70%)',
    `radial-gradient(circle at 70% 8%, ${C.blush}, transparent 34%)`,
    `linear-gradient(180deg, ${C.sky} 0%, #F7FAFC 100%)`,
  ].join(', ');

  const label: CSSProperties = {
    fontFamily: FONTS.josefin, fontSize: 10, letterSpacing: '0.3em', textTransform: 'uppercase', color: C.sage,
  };
  const value: CSSProperties = { fontFamily: FONTS.newsreader, fontSize: 19, lineHeight: 1.35, marginTop: 4, color: C.ink };
  return { sky, label, value };
}

/** "Oluwatobi — God is great" lines, one per row. */
function meanings(raw: string): { name: string; meaning: string }[] {
  return raw
    .split('\n')
    .map((line) => line.split(/\s[–—-]\s|:\s/))
    .filter((parts) => parts[0]?.trim())
    .map(([name, ...rest]) => ({ name: name.trim(), meaning: rest.join(' - ').trim() }))
    .slice(0, 6);
}

export default function NamingTheme({
  eventName, inviteeName, seatNumber, tag, eventDate, location, time, themeHeroImage, qrContent,
  parents, babyNames, note, colourway,
}: ThemeProps) {
  const C = inviteColours(BASE, 'naming', colourway);
  const { sky, label, value } = paint(C);
  const date = parseEventDate(eventDate);
  const names = meanings(text(babyNames));

  return (
    <div style={{ ...frame, background: '#F7FAFC', color: C.ink, fontFamily: FONTS.josefin }}>
      <section style={{ padding: '40px 26px 36px', backgroundImage: sky, textAlign: 'center' }}>
        <div style={label}>With hearts full of gratitude</div>
        <div style={{ marginTop: 10, fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 17, color: C.muted }}>
          {text(parents) ? `${text(parents)} invite you to the` : 'You are invited to the'}
        </div>
        <div style={{ marginTop: 8, fontSize: 13, letterSpacing: '0.36em', textTransform: 'uppercase', color: C.blue }}>Naming ceremony of</div>

        {themeHeroImage ? (
          <div style={{ margin: '26px auto 0', width: 210, height: 210, borderRadius: '50%', padding: 8, background: C.cloud, boxShadow: '0 18px 40px rgba(91,136,168,0.18)' }}>
            <div style={{ width: '100%', height: '100%', borderRadius: '50%', backgroundImage: `url("${themeHeroImage}")`, backgroundSize: 'cover', backgroundPosition: 'center' }} />
          </div>
        ) : (
          <div aria-hidden="true" style={{ margin: '26px auto 0', width: 92, height: 92, borderRadius: '50%', background: C.cloud, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 18px 40px rgba(91,136,168,0.16)', fontFamily: FONTS.newsreader, fontSize: 40, color: C.sage }}>
            ✦
          </div>
        )}

        <div style={{ marginTop: 24, fontFamily: FONTS.newsreader, fontSize: 50, lineHeight: 1, letterSpacing: '-0.01em' }}>
          {text(eventName)}
        </div>
        <div style={{ marginTop: 18, display: 'inline-flex', gap: 10, padding: '9px 18px', borderRadius: 999, background: C.cloud, fontSize: 12, letterSpacing: '0.16em', textTransform: 'uppercase', color: C.blue }}>
          <span>{date.weekday}</span><span aria-hidden="true">·</span><span>{date.day} {date.month} {date.year}</span>
        </div>
      </section>

      <section data-theme-details="" style={{ padding: '30px 24px 34px' }}>
        {text(note) && (
          <p style={{ margin: 0, fontFamily: FONTS.newsreader, fontSize: 18, lineHeight: 1.6, textAlign: 'center' }}>
            {text(note)}
          </p>
        )}

        {names.length > 0 && (
          <div style={{ marginTop: 26, padding: '22px 20px', borderRadius: 24, background: C.cloud, boxShadow: '0 12px 30px rgba(40,52,60,0.05)' }}>
            <div style={{ ...label, textAlign: 'center' }}>The names</div>
            {names.map(({ name, meaning }) => (
              <div key={name} style={{ marginTop: 14, textAlign: 'center' }}>
                <div style={{ fontFamily: FONTS.newsreader, fontSize: 24 }}>{name}</div>
                {meaning && <div style={{ fontFamily: FONTS.newsreader, fontStyle: 'italic', fontSize: 15, color: C.muted }}>{meaning}</div>}
              </div>
            ))}
          </div>
        )}

        <div style={{ marginTop: 18 }}>
          <Detail label="Time" value={text(time)} labelStyle={label} valueStyle={value} />
          <Detail label="Venue" value={text(location)} labelStyle={label} valueStyle={value} />
        </div>

        <GuestPass
          inviteeName={inviteeName} seatNumber={seatNumber} tag={tag} qrContent={qrContent}
          ink={C.ink} muted={C.muted} line="#D5E3EC" surface={C.cloud} label="Welcome"
          font={FONTS.newsreader} labelFont={FONTS.josefin}
        />
      </section>
    </div>
  );
}
