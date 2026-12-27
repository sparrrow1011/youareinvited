/**
 * Art-panel loop for the sign-in / sign-up screens: three paper invitations fan out,
 * the centre card folds into a phone as the digital invite a guest receives, opens
 * back out, and the fan rotates so each card takes a turn. Pure CSS (auth.css, `.au-fan`).
 * Decorative only.
 */

// 9×9 QR-style mark: three finder squares plus a fixed scatter of modules.
const QR_DOTS = [
  [4, 0], [4, 2], [3, 3], [5, 3], [4, 4], [0, 4], [2, 4], [6, 4], [8, 4],
  [3, 5], [5, 6], [4, 7], [6, 7], [8, 6], [7, 8], [4, 8], [6, 5], [8, 8],
];

function Finder({ x, y }: { x: number; y: number }) {
  return (
    <>
      <rect x={x + 0.5} y={y + 0.5} width="2" height="2" fill="none" stroke="currentColor" strokeWidth="1" />
      <rect x={x + 1.1} y={y + 1.1} width="0.8" height="0.8" />
    </>
  );
}

function Qr() {
  return (
    <svg className="au-ph-qr" viewBox="0 0 9 9">
      <Finder x={0} y={0} />
      <Finder x={6} y={0} />
      <Finder x={0} y={6} />
      {QR_DOTS.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="1" height="1" />
      ))}
    </svg>
  );
}

// Slot = where the card starts: c (centre, on the phone first), r (right), l (left).
const CARDS = [
  { slot: 'c', src: '/loopwell-invites/01-wedding.webp', name: 'Funmi Adebayo', meta: 'Table 4 · Admits 2' },
  { slot: 'r', src: '/loopwell-invites/06-christening.webp', name: 'Bisi Lawal', meta: 'Pew 3 · Admits 3' },
  { slot: 'l', src: '/loopwell-invites/02-birthday.webp', name: 'Chidi Okeke', meta: 'Table 9 · Admits 1' },
] as const;

export default function InviteMorph() {
  return (
    <div className="au-fan" aria-hidden="true">
      <div className="au-stage">
        <div className="au-ph">
          <span className="au-ph-notch" />
        </div>
        {CARDS.map((card) => (
          <img key={card.src} src={card.src} alt="" className={`au-card au-card-${card.slot}`} decoding="async" />
        ))}
        {CARDS.map((card) => (
          <div key={card.name} className={`au-ph-info au-i-${card.slot}`}>
            <p className="au-ph-to">You&rsquo;re invited</p>
            <p className="au-ph-name">{card.name}</p>
            <p className="au-ph-meta">{card.meta}</p>
            <Qr />
          </div>
        ))}
      </div>
    </div>
  );
}
