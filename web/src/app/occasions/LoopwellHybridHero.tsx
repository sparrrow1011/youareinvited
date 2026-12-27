'use client';

import Image from 'next/image';
import { useCallback, useRef, useState } from 'react';
import {
  motion,
  useMotionTemplate,
  useMotionValueEvent,
  useReducedMotion,
  useScroll,
  useTransform,
  type MotionValue,
} from 'framer-motion';
import { LOOPWELL_SLIDES, type LoopwellSlide } from './loopwell-slides';
import { LoopwellWidget } from './LoopwellWidget';

const TOTAL = LOOPWELL_SLIDES.length;
const HANDOFF = 0.88; // local progress where a slide starts handing off to the next
const JUMP_OFFSET = 0.14; // land just after the arrive fade when jumping

const PHASES = [
  { until: 0.25, label: 'Sealed' },
  { until: 0.45, label: 'Unsealing' },
  { until: 0.7, label: 'Going digital' },
  { until: 1.01, label: 'Live invite' },
] as const;

const SERIF = 'var(--font-noto-serif), Georgia, serif';
const CARD_WIDTH = 'min(380px, 78vw, 56vh)';

/** Colour stops that hold each slide's colour, then blend to the next between blendFrom..blendTo. */
function holdThenBlend(pick: (s: LoopwellSlide) => string, blendFrom: number, blendTo: number) {
  const input = [0];
  const output = [pick(LOOPWELL_SLIDES[0])];
  for (let i = 0; i < TOTAL - 1; i++) {
    input.push((i + blendFrom) / TOTAL, (i + blendTo) / TOTAL);
    output.push(pick(LOOPWELL_SLIDES[i]), pick(LOOPWELL_SLIDES[i + 1]));
  }
  input.push(1);
  output.push(pick(LOOPWELL_SLIDES[TOTAL - 1]));
  return { input, output };
}
const BG_STOPS = holdThenBlend((s) => s.bgHex, HANDOFF, 1);
// Ink snaps mid hand-off; lerping light→dark text passes through an unreadable mid-tone.
const INK_STOPS = holdThenBlend((s) => s.ink, 0.935, 0.945);

/** Digital payoff: elements stagger in across 0.70 → 0.88 of the slide. */
function useStagger(local: MotionValue<number>, i: number) {
  const a = 0.7 + i * 0.04;
  return {
    opacity: useTransform(local, [a, a + 0.06], [0, 1]),
    y: useTransform(local, [a, a + 0.08], [14, 0]),
  };
}

function MicroMoment({
  slide,
  local,
}: {
  slide: LoopwellSlide;
  local: MotionValue<number>;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const opacity = useTransform(local, [0.22, 0.28, 0.48, 0.54], [0, 1, 1, 0]);
  const ringScale = useTransform(local, [0.25, 0.48], [0.4, 1.6]);
  const ringOpacity = useTransform(local, [0.25, 0.32, 0.48], [0, 0.9, 0]);
  const innerScale = useTransform(local, [0.3, 0.5], [0.3, 1.3]);
  const glow = useTransform(local, [0.25, 0.36, 0.52], [0, 0.85, 0]);

  // Frame-exact scrub of the optional pre-rendered Blender clip.
  useMotionValueEvent(local, 'change', (v) => {
    const video = videoRef.current;
    if (!video || !slide.microLoop) return;
    const t = Math.min(1, Math.max(0, (v - 0.25) / 0.2));
    video.currentTime = t * slide.microLoop.durationSec;
  });

  return (
    <motion.div
      aria-hidden
      style={{
        opacity,
        left: `${slide.sealAnchor.x * 100}%`,
        top: `${slide.sealAnchor.y * 100}%`,
      }}
      className="absolute z-10 aspect-square w-[55%] -translate-x-1/2 -translate-y-1/2"
    >
      {slide.microLoop ? (
        <video
          ref={videoRef}
          muted
          playsInline
          preload="auto"
          className="h-full w-full object-contain"
        >
          {slide.microLoop.mov && (
            <source src={slide.microLoop.mov} type='video/mp4; codecs="hvc1"' />
          )}
          <source src={slide.microLoop.webm} type="video/webm" />
        </video>
      ) : (
        // Lightweight CSS stand-in: the seal "breaks" into a glow and two light rings.
        <>
          <motion.span
            style={{ opacity: glow }}
            className="absolute inset-[22%] rounded-full bg-[radial-gradient(circle,rgba(255,250,240,0.95)_0%,rgba(255,240,220,0.35)_45%,transparent_70%)] blur-[2px]"
          />
          <motion.span
            style={{ scale: ringScale, opacity: ringOpacity }}
            className="absolute inset-[18%] rounded-full border-2 border-white/90"
          />
          <motion.span
            style={{ scale: innerScale, opacity: ringOpacity }}
            className="absolute inset-[30%] rounded-full border border-white/70"
          />
        </>
      )}
    </motion.div>
  );
}

function SlideCard({
  slide,
  index,
  scrollYProgress,
}: {
  slide: LoopwellSlide;
  index: number;
  scrollYProgress: MotionValue<number>;
}) {
  const isFirst = index === 0;
  const isLast = index === TOTAL - 1;
  const local = useTransform(scrollYProgress, [index / TOTAL, (index + 1) / TOTAL], [0, 1]);

  // The first card is on screen at load; the last one stays put at the end of the track.
  const cardOpacity = useTransform(
    local,
    [0, 0.08, HANDOFF, 1],
    [isFirst ? 1 : 0, 1, 1, isLast ? 1 : 0],
  );
  const cardY = useTransform(local, [0, 0.25, HANDOFF, 1], [isFirst ? 0 : 28, 0, 0, isLast ? 0 : -24]);
  const parallax = useTransform(local, [0, 0.25], [isFirst ? 0 : 18, 0]);
  const pointerEvents = useTransform(local, (v) => (v > 0.6 && v < 0.97 ? 'auto' : 'none'));

  const sealedOpacity = useTransform(local, [0.35, 0.62], [1, 0.14]);
  const sealedScale = useTransform(local, [0.25, 0.68], [1, 1.04]);

  // The digital card grows out of the seal.
  const reveal = useTransform(local, [0.45, 0.7], [0, 150]);
  const clipPath = useMotionTemplate`circle(${reveal}% at ${slide.sealAnchor.x * 100}% ${
    slide.sealAnchor.y * 100
  }%)`;
  const digitalOpacity = useTransform(local, [0.45, 0.52], [0, 1]);

  const s0 = useStagger(local, 0);
  const s1 = useStagger(local, 1);
  const s2 = useStagger(local, 2);
  const s3 = useStagger(local, 3);

  return (
    <motion.div
      style={{ opacity: cardOpacity, y: cardY }}
      className="pointer-events-none absolute inset-0 flex items-center justify-center p-6"
    >
      <motion.div
        style={{ width: CARD_WIDTH, y: parallax }}
        className="relative aspect-[4/5]"
      >
        {/* 1. Sealed paper cut-out */}
        <motion.div
          style={{ opacity: sealedOpacity, scale: sealedScale }}
          className="absolute inset-0 drop-shadow-[0_28px_40px_rgba(30,10,20,0.28)]"
        >
          <Image
            src={slide.sealedImage}
            alt={`${slide.label} invitation, sealed with a ribbon`}
            fill
            sizes="(max-width: 640px) 78vw, 380px"
            priority={isFirst}
            className="object-contain"
          />
        </motion.div>

        {/* 2. Unseal micro-moment at the seal pivot */}
        <MicroMoment slide={slide} local={local} />

        {/* 3. Live digital invite */}
        <motion.div
          style={{ clipPath, opacity: digitalOpacity, pointerEvents }}
          className="absolute inset-x-[6%] bottom-0 top-[11%] flex flex-col justify-between rounded-[28px] border border-white/50 bg-white/[0.93] p-6 text-neutral-900 shadow-[0_30px_60px_-20px_rgba(30,10,20,0.45)] backdrop-blur-md sm:p-7"
        >
          <div>
            <motion.p
              style={{ ...s0, color: slide.accent }}
              className="text-[11px] font-semibold uppercase tracking-[0.22em]"
            >
              {slide.digital.eyebrow}
            </motion.p>
            <motion.h3
              style={{ ...s1, fontFamily: SERIF }}
              className="mt-3 text-[28px] leading-[1.08] tracking-[-0.01em] sm:text-[32px]"
            >
              {slide.digital.title}
            </motion.h3>
            <motion.p style={s2} className="mt-2 text-sm text-neutral-600">
              {slide.digital.metaLine}
            </motion.p>
          </div>

          <motion.div style={s3}>
            <LoopwellWidget slide={slide} />
          </motion.div>
        </motion.div>
      </motion.div>
    </motion.div>
  );
}

function JumpRail({
  active,
  ink,
  onJump,
}: {
  active: number;
  ink: MotionValue<string>;
  onJump: (i: number) => void;
}) {
  return (
    <motion.nav
      aria-label="Jump to occasion"
      style={{ color: ink }}
      className="absolute inset-x-0 bottom-6 z-20 flex justify-center md:inset-x-auto md:bottom-auto md:right-8 md:top-1/2 md:-translate-y-1/2"
    >
      <ol className="flex gap-2 md:flex-col md:items-end md:gap-3">
        {LOOPWELL_SLIDES.map((s, i) => {
          const isActive = i === active;
          return (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => onJump(i)}
                aria-current={isActive ? 'step' : undefined}
                aria-label={`${s.label} invitation`}
                className="group flex items-center gap-3 rounded-full p-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current"
              >
                <span
                  className={`hidden text-xs font-medium tracking-wide transition-opacity duration-300 md:inline ${
                    isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-70 group-focus-visible:opacity-70'
                  }`}
                >
                  {s.label}
                </span>
                <span
                  className={`block h-2 rounded-full bg-current transition-all duration-300 ${
                    isActive ? 'w-6 opacity-100' : 'w-2 opacity-40 group-hover:opacity-80'
                  }`}
                />
              </button>
            </li>
          );
        })}
      </ol>
    </motion.nav>
  );
}

function ReducedMotionHero() {
  const [digital, setDigital] = useState<Record<string, boolean>>({});

  return (
    <section aria-label="Invitations by occasion" className="bg-[#f6f3ee] py-16">
      <div className="px-6 md:px-12">
        <p className="text-xs font-semibold uppercase tracking-[0.22em] text-[#4a2f3a]/70">loopwell</p>
        <h1 style={{ fontFamily: SERIF }} className="mt-3 max-w-xl text-4xl leading-tight text-[#4a2f3a]">
          Sealed by hand. Opened online.
        </h1>
      </div>
      <ul className="mt-10 flex snap-x snap-mandatory gap-5 overflow-x-auto px-6 pb-6 md:px-12">
        {LOOPWELL_SLIDES.map((s) => {
          const showDigital = !!digital[s.id];
          return (
            <li
              key={s.id}
              className="flex w-[300px] shrink-0 snap-center flex-col gap-4 rounded-[32px] p-5"
              style={{ backgroundColor: s.bgHex, color: s.ink }}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">{s.label}</span>
                <div role="group" aria-label={`${s.label} view`} className="flex rounded-full bg-black/10 p-1 text-xs">
                  {(['Sealed', 'Digital'] as const).map((mode) => {
                    const on = (mode === 'Digital') === showDigital;
                    return (
                      <button
                        key={mode}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDigital((d) => ({ ...d, [s.id]: mode === 'Digital' }))}
                        className={`rounded-full px-3 py-1 ${on ? 'bg-white text-neutral-900' : ''}`}
                      >
                        {mode}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="relative aspect-[4/5] w-full">
                {showDigital ? (
                  <div className="absolute inset-0 flex flex-col justify-between rounded-[24px] bg-white p-5 text-neutral-900">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-[0.22em]" style={{ color: s.accent }}>
                        {s.digital.eyebrow}
                      </p>
                      <h3 style={{ fontFamily: SERIF }} className="mt-2 text-2xl leading-tight">
                        {s.digital.title}
                      </h3>
                      <p className="mt-1 text-sm text-neutral-600">{s.digital.metaLine}</p>
                    </div>
                    <LoopwellWidget slide={s} />
                  </div>
                ) : (
                  <Image
                    src={s.sealedImage}
                    alt={`${s.label} invitation, sealed with a ribbon`}
                    fill
                    sizes="300px"
                    className="object-contain drop-shadow-[0_20px_30px_rgba(30,10,20,0.25)]"
                  />
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function LoopwellHybridHero() {
  const reduceMotion = useReducedMotion();
  const containerRef = useRef<HTMLElement>(null);
  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  const backgroundColor = useTransform(scrollYProgress, BG_STOPS.input, BG_STOPS.output);
  const ink = useTransform(scrollYProgress, INK_STOPS.input, INK_STOPS.output);
  // Function form on purpose: a range-mapped opacity straight off scrollYProgress gets
  // hardware-accelerated by Framer onto a ScrollTimeline, which mis-maps here.
  const hintOpacity = useTransform(scrollYProgress, (v) => Math.max(0, 1 - v / 0.04));

  const [active, setActive] = useState(0);
  const [phase, setPhase] = useState<string>(PHASES[0].label);

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    const raw = Math.min(TOTAL - 1e-6, Math.max(0, v * TOTAL));
    const i = Math.floor(raw);
    const local = raw - i;
    setActive(i);
    setPhase((PHASES.find((p) => local < p.until) ?? PHASES[PHASES.length - 1]).label);
  });

  const jumpTo = useCallback((i: number) => {
    const el = containerRef.current;
    if (!el) return;
    const track = el.offsetHeight - window.innerHeight;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + JUMP_OFFSET) / TOTAL) * track, behavior: 'smooth' });
  }, []);

  if (reduceMotion) return <ReducedMotionHero />;

  const current = LOOPWELL_SLIDES[active];

  return (
    <section ref={containerRef} aria-label="Invitations by occasion" className="relative h-[390vh]">
      <motion.div
        style={{ backgroundColor }}
        className="sticky top-0 flex h-screen w-full items-center justify-center overflow-hidden"
      >
        {/* soft paper grain / vignette */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(255,255,255,0.18),transparent_60%)]"
        />

        <motion.header
          style={{ color: ink }}
          className="absolute inset-x-0 top-0 z-20 flex items-start justify-between px-6 pt-6 md:px-10 md:pt-8"
        >
          <div>
            <p style={{ fontFamily: SERIF }} className="text-2xl tracking-[-0.02em]">
              loopwell
            </p>
            <h1 className="mt-1 max-w-[16rem] text-sm opacity-80">
              Sealed by hand. Opened online.
            </h1>
          </div>
          <p aria-live="polite" className="text-right text-xs font-medium uppercase tracking-[0.2em]">
            <span className="opacity-60">{String(active + 1).padStart(2, '0')} / {String(TOTAL).padStart(2, '0')}</span>
            <span className="mt-1 block">{current.label}</span>
            <span className="mt-1 block opacity-60">{phase}</span>
          </p>
        </motion.header>

        {LOOPWELL_SLIDES.map((slide, index) => (
          <SlideCard key={slide.id} slide={slide} index={index} scrollYProgress={scrollYProgress} />
        ))}

        <motion.p
          aria-hidden
          style={{ color: ink, opacity: hintOpacity }}
          className="absolute bottom-16 left-1/2 z-20 -translate-x-1/2 text-xs uppercase tracking-[0.2em] md:bottom-8"
        >
          Scroll to open
        </motion.p>

        <JumpRail active={active} ink={ink} onJump={jumpTo} />
      </motion.div>
    </section>
  );
}
