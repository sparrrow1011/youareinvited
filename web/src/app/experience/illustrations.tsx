import type { SVGProps } from 'react';

/* Deterministic PRNG so server and client render identical markup. */
function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}
const f = (n: number) => n.toFixed(2);

const BRASS = (
  <>
    <stop offset="0" stopColor="#6e5226" />
    <stop offset=".2" stopColor="#c9a86a" />
    <stop offset=".42" stopColor="#f3e2b4" />
    <stop offset=".62" stopColor="#b08a4a" />
    <stop offset="1" stopColor="#5a431e" />
  </>
);

/* ─────────────────────────── INVITATION PRESS (Act 1) ─────────────────────────── */
const hopperTags = (() => {
  const rnd = seeded(11);
  const out: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 46; i++) {
    const y = 78 + rnd() * 108;
    const inset = (y - 26) * (18 / 166);
    const l = 92 + inset;
    const r = 208 - inset;
    out.push({ x: l + rnd() * (r - l), y, r: rnd() * 180 - 90 });
  }
  return out.sort((a, b) => a.y - b.y);
})();

export function InvitationPress(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 300 540" fill="none" aria-hidden {...props}>
      <defs>
        <linearGradient id="ip-brass" x1="0" x2="1">{BRASS}</linearGradient>
        <linearGradient id="ip-brass-v" x1="0" y1="0" x2="0" y2="1">{BRASS}</linearGradient>
        <linearGradient id="ip-teal" x1="0" x2="1">
          <stop offset="0" stopColor="#00352f" />
          <stop offset=".22" stopColor="#0a7d6f" />
          <stop offset=".4" stopColor="#1a9483" />
          <stop offset=".65" stopColor="#006b5f" />
          <stop offset="1" stopColor="#002f2a" />
        </linearGradient>
        <linearGradient id="ip-vshade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".18" />
          <stop offset=".5" stopColor="#fff" stopOpacity="0" />
          <stop offset="1" stopColor="#000" stopOpacity=".3" />
        </linearGradient>
        <linearGradient id="ip-ink" x1="0" x2="1">
          <stop offset="0" stopColor="#0b0e16" />
          <stop offset=".45" stopColor="#2d3240" />
          <stop offset="1" stopColor="#0b0e16" />
        </linearGradient>
        <linearGradient id="ip-glass" x1="0" x2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".5" />
          <stop offset=".18" stopColor="#fff" stopOpacity=".06" />
          <stop offset=".8" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#fff" stopOpacity=".42" />
        </linearGradient>
        <radialGradient id="ip-shadow">
          <stop offset="0" stopColor="#3a2418" stopOpacity=".4" />
          <stop offset="1" stopColor="#3a2418" stopOpacity="0" />
        </radialGradient>
        <clipPath id="ip-hopper">
          <path d="M76 26H224L206 192H94Z" />
        </clipPath>
        <clipPath id="ip-roller">
          <rect x="98" y="256" width="104" height="54" rx="27" />
        </clipPath>
      </defs>

      <ellipse cx="150" cy="520" rx="140" ry="16" fill="url(#ip-shadow)" />

      {/* glass hopper full of name tags */}
      <g clipPath="url(#ip-hopper)">
        <rect x="60" y="20" width="180" height="180" fill="#fff6ec" opacity=".35" />
        {hopperTags.map((t, i) => (
          <g key={i} transform={`translate(${f(t.x)} ${f(t.y)}) rotate(${f(t.r)})`}>
            <rect x="-17" y="-7" width="34" height="14" rx="2" fill="#fbf6ee" stroke="#c9a86a" strokeWidth=".9" />
            <path d="M-11 0H9" stroke="#10141f" strokeOpacity=".35" strokeWidth="1.6" strokeLinecap="round" />
          </g>
        ))}
      </g>
      <path d="M76 26H224L206 192H94Z" fill="url(#ip-glass)" stroke="#fff" strokeOpacity=".8" strokeWidth="2" />
      <path d="M90 36 101 180" stroke="#fff" strokeOpacity=".55" strokeWidth="5" strokeLinecap="round" />
      <rect x="72" y="22" width="156" height="7" rx="3.5" fill="url(#ip-brass)" />
      <rect data-tag-mouth x="84" y="24" width="132" height="4" fill="transparent" />

      {/* brass collar */}
      <rect x="88" y="190" width="124" height="30" rx="6" fill="url(#ip-brass)" />
      <rect x="88" y="190" width="124" height="6" rx="3" fill="#000" opacity=".2" />

      {/* teal enamel body */}
      <rect x="62" y="218" width="176" height="236" rx="28" fill="url(#ip-teal)" />
      <rect x="62" y="218" width="176" height="236" rx="28" fill="url(#ip-vshade)" />
      <rect x="70" y="226" width="160" height="220" rx="22" stroke="#c9a86a" strokeOpacity=".7" strokeWidth="1.5" />
      <path d="M88 240V430" stroke="#fff" strokeOpacity=".22" strokeWidth="6" strokeLinecap="round" />

      {/* roller window */}
      <rect x="90" y="246" width="120" height="74" rx="12" fill="#06201c" />
      <rect x="98" y="256" width="104" height="54" rx="27" fill="url(#ip-brass-v)" />
      <g clipPath="url(#ip-roller)">
        <g className="xp-roller">
          {Array.from({ length: 12 }).map((_, i) => (
            <path key={i} d={`M98 ${248 + i * 8}H202`} stroke="#5a431e" strokeOpacity=".35" strokeWidth="1.4" />
          ))}
        </g>
      </g>
      <rect x="90" y="246" width="120" height="74" rx="12" stroke="url(#ip-brass)" strokeWidth="3" />

      {/* gauge */}
      <circle cx="150" cy="370" r="34" fill="url(#ip-brass)" />
      <circle cx="150" cy="370" r="27" fill="#fbf6ee" />
      {Array.from({ length: 9 }).map((_, i) => {
        const a = Math.PI * (0.8 + (i / 8) * 1.4);
        return (
          <line
            key={i}
            x1={f(150 + Math.cos(a) * 20)}
            y1={f(370 + Math.sin(a) * 20)}
            x2={f(150 + Math.cos(a) * 25)}
            y2={f(370 + Math.sin(a) * 25)}
            stroke="#10141f"
            strokeOpacity=".5"
            strokeWidth="1.4"
          />
        );
      })}
      <g className="xp-needle">
        <path d="M150 370 165 356" stroke="#a04223" strokeWidth="2.4" strokeLinecap="round" />
      </g>
      <circle cx="150" cy="370" r="3.5" fill="#10141f" />
      <circle cx="212" cy="238" r="4" fill="#e07a52" />
      <circle cx="212" cy="238" r="9" fill="#e07a52" opacity=".25" />

      {/* base + card slot */}
      <rect x="50" y="448" width="200" height="56" rx="14" fill="url(#ip-ink)" />
      <rect x="54" y="450" width="192" height="6" rx="3" fill="#fff" opacity=".14" />
      <rect x="96" y="424" width="108" height="12" rx="6" fill="#06201c" />
      <rect x="96" y="424" width="108" height="12" rx="6" stroke="url(#ip-brass)" strokeWidth="2" />
      <rect data-card-chute x="112" y="432" width="76" height="3" fill="transparent" />
    </svg>
  );
}

/* ─────────────────────────── SEND RIG (Act 2) ─────────────────────────── */
export function SendRig(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 700 760" fill="none" aria-hidden {...props}>
      <defs>
        <linearGradient id="sr-gold" x1="0" x2="1">{BRASS}</linearGradient>
        <linearGradient id="sr-paper" x1="0" x2="1">
          <stop offset="0" stopColor="#efe5d6" />
          <stop offset=".5" stopColor="#fdf9f3" />
          <stop offset="1" stopColor="#e6dac8" />
        </linearGradient>
        <radialGradient id="sr-shadow">
          <stop offset="0" stopColor="#001a17" stopOpacity=".55" />
          <stop offset="1" stopColor="#001a17" stopOpacity="0" />
        </radialGradient>
        <clipPath id="sr-screen">
          <rect x="203" y="398" width="154" height="314" rx="20" />
        </clipPath>
        <mask id="sr-arc-mask">
          <path className="xp-arc-reveal" d="M540 214Q330 140 282 470" stroke="#fff" strokeWidth="10" pathLength={1} strokeDasharray="1 1" strokeDashoffset="1" />
        </mask>
      </defs>

      {/* RSVP ring */}
      <circle cx="280" cy="548" r="200" stroke="#fff" strokeOpacity=".1" strokeWidth="6" />
      <circle
        className="xp-ring"
        cx="280"
        cy="548"
        r="200"
        stroke="url(#sr-gold)"
        strokeWidth="6"
        strokeLinecap="round"
        pathLength={1}
        strokeDasharray="1 1"
        strokeDashoffset="1"
        transform="rotate(-90 280 548)"
      />

      <ellipse cx="280" cy="735" rx="150" ry="16" fill="url(#sr-shadow)" />

      {/* notification pings (ambient) */}
      <g className="xp-pings">
        {[
          { x: 168, y: 360, t: 'Opened' },
          { x: 300, y: 330, t: 'RSVP ✓' },
          { x: 236, y: 300, t: 'Seen' },
        ].map((p) => (
          <g key={p.t} transform={`translate(${p.x} ${p.y})`}>
            <g>
              <rect width="74" height="24" rx="12" fill="#fff" fillOpacity=".14" stroke="#fff" strokeOpacity=".3" />
              <text x="37" y="16" textAnchor="middle" fontSize="10" fontWeight="700" fill="#e9f6f3" fontFamily="var(--font-manrope)">
                {p.t}
              </text>
            </g>
          </g>
        ))}
      </g>

      {/* phone */}
      <rect x="195" y="390" width="170" height="330" rx="28" fill="#10141f" />
      <rect x="197" y="392" width="166" height="326" rx="26" stroke="#fff" strokeOpacity=".18" />
      <rect x="203" y="398" width="154" height="314" rx="20" fill="#fbf6ee" />
      <g clipPath="url(#sr-screen)">
        {/* waiting state */}
        <g className="xp-screen-empty">
          <rect x="203" y="398" width="154" height="314" fill="#eef3f1" />
          <rect x="222" y="470" width="96" height="30" rx="12" fill="#fff" />
          <path d="M232 482H300M232 490H280" stroke="#10141f" strokeOpacity=".2" strokeWidth="3" strokeLinecap="round" />
        </g>
        {/* invitation */}
        <g className="xp-screen-invite" opacity="0">
          <rect x="203" y="398" width="154" height="314" fill="#fbf6ee" />
          <circle cx="214" cy="414" r="18" fill="#ffdbd0" />
          <circle cx="232" cy="406" r="8" fill="#e07a52" opacity=".7" />
          <circle cx="350" cy="700" r="22" fill="#ffdbd0" />
          <circle cx="334" cy="712" r="9" fill="#e07a52" opacity=".6" />
          <text x="280" y="452" textAnchor="middle" fontSize="7.5" fontWeight="800" letterSpacing="2.2" fill="#006b5f" fontFamily="var(--font-manrope)">
            YOU&apos;RE INVITED
          </text>
          <text x="280" y="484" textAnchor="middle" fontSize="21" fontStyle="italic" fill="#10141f" fontFamily="var(--font-noto-serif)">
            Amara &amp; Tobi
          </text>
          <path d="M250 498H310" stroke="url(#sr-gold)" strokeWidth="1.5" />
          <text x="280" y="516" textAnchor="middle" fontSize="8" fill="#2f3336" fontFamily="var(--font-manrope)">
            Sat · 14 June · 6 PM
          </text>
          <text x="280" y="530" textAnchor="middle" fontSize="8" fill="#5c5f63" fontFamily="var(--font-manrope)">
            The Glasshouse, Lagos
          </text>
          <rect x="230" y="550" width="100" height="26" rx="13" fill="#006b5f" />
          <text x="280" y="567" textAnchor="middle" fontSize="9" fontWeight="800" letterSpacing="1.5" fill="#fbf6ee" fontFamily="var(--font-manrope)">
            RSVP
          </text>
        </g>
        {/* delivery bubble + ticks */}
        <rect x="216" y="620" width="128" height="38" rx="12" fill="#dff1ec" />
        <text x="228" y="644" fontSize="9" fontWeight="600" fill="#10141f" fontFamily="var(--font-manrope)">
          Invitation sent
        </text>
        <g strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path className="xp-tick xp-tick-1" d="M310 641 314 645 321 636" stroke="#8a9a97" opacity="0" />
          <path className="xp-tick xp-tick-2" d="M317 641 321 645 328 636" stroke="#8a9a97" opacity="0" />
        </g>
        {/* toast */}
        <g className="xp-toast" opacity="0">
          <rect x="211" y="410" width="138" height="32" rx="11" fill="#10141f" fillOpacity=".94" />
          <circle cx="226" cy="426" r="7" fill="#e07a52" />
          <text x="238" y="429" fontSize="8.5" fontWeight="700" fill="#fbf6ee" fontFamily="var(--font-manrope)">
            Amara accepted · +1
          </text>
        </g>
      </g>
      <rect x="255" y="404" width="50" height="10" rx="5" fill="#10141f" />

      {/* attending counter */}
      <g transform="translate(14 596)">
        <rect width="156" height="70" rx="20" fill="#fbf6ee" />
        <text className="xp-count" x="18" y="40" fontSize="28" fontWeight="700" fill="#006b5f" fontFamily="var(--font-noto-serif)">
          0
        </text>
        <text x="18" y="57" fontSize="9" fontWeight="700" letterSpacing="1.4" fill="#5c5f63" fontFamily="var(--font-manrope)">
          ATTENDING
        </text>
        {['#e07a52', '#c9a86a', '#006b5f', '#b91156'].map((c, i) => (
          <circle key={c} cx={98 + i * 14} cy="34" r="11" fill={c} stroke="#fbf6ee" strokeWidth="2.5" />
        ))}
      </g>

      {/* dotted flight path */}
      <path d="M540 214Q330 140 282 470" stroke="#f3e2b4" strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" mask="url(#sr-arc-mask)" />

      {/* flying card (lands on the phone screen) */}
      <g transform="translate(280 525)">
        <g className="xp-fly" opacity="0">
          <rect x="-58" y="-78" width="116" height="156" rx="6" fill="url(#sr-paper)" stroke="#c9a86a" strokeWidth="1.5" />
          <rect x="-50" y="-70" width="100" height="140" rx="3" stroke="#c9a86a" strokeOpacity=".6" />
          <text x="0" y="-22" textAnchor="middle" fontSize="7" fontWeight="800" letterSpacing="2" fill="#006b5f" fontFamily="var(--font-manrope)">
            YOU&apos;RE INVITED
          </text>
          <text x="0" y="4" textAnchor="middle" fontSize="17" fontStyle="italic" fill="#10141f" fontFamily="var(--font-noto-serif)">
            Amara
          </text>
          <circle cx="0" cy="40" r="10" fill="#006b5f" />
        </g>
      </g>

      {/* envelope — tipped by GSAP around (540,210) */}
      <g className="xp-env">
        <ellipse cx="540" cy="292" rx="96" ry="10" fill="#001a17" opacity=".3" />
        <rect x="450" y="150" width="180" height="120" rx="6" fill="url(#sr-paper)" />
        <path d="M450 270 540 205 630 270" stroke="#d8cbb6" strokeWidth="1.5" />
        <path d="M450 152 540 216 630 152" fill="#f4ecdf" stroke="#d8cbb6" strokeWidth="1.5" />
        <path className="xp-seal-l" d="M540 196A16 16 0 0 0 540 228Z" fill="#a04223" />
        <path className="xp-seal-r" d="M540 196A16 16 0 0 1 540 228Z" fill="#8c3519" />
        <text x="540" y="216" textAnchor="middle" fontSize="13" fontStyle="italic" fill="#f3d2c2" fontFamily="var(--font-noto-serif)" className="xp-seal-l">
          Y
        </text>
      </g>
    </svg>
  );
}

/* ─────────────────────────── ARRIVE PHONE (Act 3) ─────────────────────────── */
const QR = (() => {
  const n = 25;
  const rnd = seeded(97);
  const cells: [number, number][] = [];
  const inFinder = (x: number, y: number) =>
    (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (!inFinder(x, y) && rnd() > 0.52) cells.push([x, y]);
  return { n, cells };
})();

function Finder({ x, y, s }: { x: number; y: number; s: number }) {
  return (
    <g>
      <rect x={x} y={y} width={s * 7} height={s * 7} rx={s * 1.4} fill="#10141f" />
      <rect x={x + s} y={y + s} width={s * 5} height={s * 5} rx={s} fill="#fff" />
      <rect x={x + s * 2} y={y + s * 2} width={s * 3} height={s * 3} rx={s * 0.6} fill="#10141f" />
    </g>
  );
}

export function ArrivePhone(props: SVGProps<SVGSVGElement>) {
  const s = 8;
  const ox = 110;
  const oy = 200;
  return (
    <svg viewBox="0 0 420 600" fill="none" aria-hidden {...props}>
      <defs>
        <clipPath id="ap-qr">
          <rect x="100" y="190" width="220" height="220" rx="14" />
        </clipPath>
        <linearGradient id="ap-scan" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#19a38f" stopOpacity="0" />
          <stop offset=".85" stopColor="#19a38f" stopOpacity=".35" />
          <stop offset="1" stopColor="#19a38f" />
        </linearGradient>
      </defs>
      <rect x="60" y="20" width="300" height="560" rx="46" fill="#10141f" />
      <rect x="63" y="23" width="294" height="554" rx="43" stroke="#fff" strokeOpacity=".16" />
      <rect x="72" y="32" width="276" height="536" rx="36" fill="#fbf6ee" />
      <rect x="175" y="44" width="70" height="18" rx="9" fill="#10141f" />

      <text x="210" y="98" textAnchor="middle" fontSize="11" fontWeight="800" letterSpacing="3" fill="#006b5f" fontFamily="var(--font-manrope)">
        YOUR PASS
      </text>
      <text x="210" y="134" textAnchor="middle" fontSize="27" fontStyle="italic" fill="#10141f" fontFamily="var(--font-noto-serif)">
        Amara Okafor
      </text>
      <text x="210" y="160" textAnchor="middle" fontSize="12.5" fontWeight="600" fill="#5c5f63" fontFamily="var(--font-manrope)">
        Seat 14 · Table B
      </text>

      <rect x="100" y="190" width="220" height="220" rx="14" fill="#fff" stroke="#e6e8ec" strokeWidth="2" />
      {QR.cells.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={ox + x * s} y={oy + y * s} width={s - 0.6} height={s - 0.6} rx="1.6" fill="#10141f" />
      ))}
      <Finder x={ox} y={oy} s={s} />
      <Finder x={ox + (QR.n - 7) * s} y={oy} s={s} />
      <Finder x={ox} y={oy + (QR.n - 7) * s} s={s} />
      <g clipPath="url(#ap-qr)">
        <rect className="xp-qr-flash" x="100" y="190" width="220" height="220" fill="#19a38f" opacity="0" />
        <g className="xp-scan">
          <rect x="100" y="150" width="220" height="44" fill="url(#ap-scan)" />
        </g>
      </g>

      <rect x="146" y="430" width="52" height="24" rx="12" fill="#006b5f" />
      <text x="172" y="446" textAnchor="middle" fontSize="10" fontWeight="800" letterSpacing="1.2" fill="#fbf6ee" fontFamily="var(--font-manrope)">
        VIP
      </text>
      <text x="208" y="447" fontSize="11" fontWeight="600" fill="#5c5f63" fontFamily="var(--font-manrope)">
        Doors 6:00 PM
      </text>
      <rect x="106" y="486" width="208" height="44" rx="22" fill="#10141f" />
      <text x="210" y="513" textAnchor="middle" fontSize="11" fontWeight="800" letterSpacing="1.5" fill="#fbf6ee" fontFamily="var(--font-manrope)">
        ADD TO WALLET
      </text>
    </svg>
  );
}
