'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { FiArrowLeft, FiArrowRight, FiArrowUpRight, FiMessageCircle } from 'react-icons/fi';
import PublicSiteFooter from '@/components/PublicSiteFooter';
import NameTagRain from './NameTagRain';
import { ArrivePhone, InvitationPress, SendRig } from './illustrations';
import './experience.css';

gsap.registerPlugin(ScrollTrigger);
const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

/* Timeline times (tl seconds) where each act is fully settled. */
const SCENE_TIMES = [0, 1.65, 3.45];
const TOTAL = 4.5;
const SCENE_LABELS = ['Create', 'Send', 'Arrive'];
const RSVP_TOTAL = 142;

const CURTAIN_EDGE =
  'M0 40Q90 0 180 40T360 40T540 40T720 40T900 40T1080 40T1260 40T1440 40T1620 40T1800 40T1980 40T2160 40T2340 40T2520 40T2700 40T2880 40V80H0Z';

function Chars({ text, cls }: { text: string; cls: string }) {
  return (
    <span className="inline-block overflow-hidden pb-[0.08em] align-bottom">
      {text.split('').map((c, i) => (
        <span key={i} className={`${cls} inline-block will-change-transform`}>
          {c}
        </span>
      ))}
    </span>
  );
}

function ActCopy({
  step,
  title,
  body,
  cta,
  href,
  prefix,
  dark,
}: {
  step: string;
  title: string;
  body: string;
  cta: string;
  href: string;
  prefix: string;
  dark?: boolean;
}) {
  return (
    <div className="absolute left-6 right-6 top-[96px] z-[4] max-w-[460px] md:left-[8vw] md:right-auto md:top-1/2 md:-translate-y-1/2">
      <div className={`${prefix}-text`}>
        <div className={`${prefix}-copy`}>
          <p className={`mb-4 text-[11px] font-bold uppercase tracking-[0.32em] ${dark ? 'text-[#bfe8df]' : 'text-[#006b5f]'}`}>Step {step}</p>
        </div>
        <h2 className={`xp-title ${dark ? 'text-[#fbf6ee]' : 'text-[#10141f]'}`}>
          <Chars text={title} cls={`${prefix}-char`} />
        </h2>
        <div className={`${prefix}-copy`}>
          <p className={`mt-5 max-w-[380px] text-[15px] leading-relaxed ${dark ? 'text-[#e3f3ef]/85' : 'text-[#2f3336]'}`}>{body}</p>
          <Link
            href={href}
            className={`mt-7 inline-flex items-center gap-2 rounded-full px-6 py-3 text-[12px] font-bold uppercase tracking-[0.16em] transition-transform duration-300 hover:-translate-y-0.5 ${
              dark ? 'bg-[#fbf6ee] text-[#003d36]' : 'bg-[#006b5f] text-[#fbf6ee]'
            }`}
          >
            {cta}
            <FiArrowUpRight />
          </Link>
        </div>
      </div>
    </div>
  );
}

const TEMPLATES = [
  { name: 'Wedding', line: 'Amara & Tobi', date: '14 · 06', bg: '#fbf6ee', ink: '#10141f', accent: '#c9a86a' },
  { name: 'Birthday', line: 'Kemi turns 30', date: '02 · 08', bg: '#ffdbd0', ink: '#8e3517', accent: '#a04223' },
  { name: 'Corporate gala', line: 'Annual Awards Night', date: '21 · 11', bg: '#10141f', ink: '#f5ede4', accent: '#c9a86a' },
  { name: 'Naming ceremony', line: 'Welcome, Baby Ife', date: '09 · 03', bg: '#dff1ec', ink: '#00594f', accent: '#006b5f' },
];

export default function ExperienceClient() {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<HTMLElement | null>(null);
  const rainActive = useRef(true);
  const tlRef = useRef<gsap.core.Timeline | null>(null);
  const [scene, setScene] = useState(0);
  const [past, setPast] = useState(false);
  const sceneRef = useRef(0);

  useIsoLayoutEffect(() => {
    const ctx = gsap.context(() => {
      /* ── Intro ── */
      gsap
        .timeline({ defaults: { ease: 'power4.out' } })
        .from('.xp-nav', { y: -40, opacity: 0, duration: 1 })
        .from('.c-char', { yPercent: 115, duration: 1.1, stagger: 0.06 }, 0.15)
        .from('.c-copy > *', { y: 28, opacity: 0, duration: 0.9, stagger: 0.1 }, 0.45)
        .from('.c-intro', { y: 120, opacity: 0, duration: 1.4, ease: 'power3.out' }, 0.1)
        .from('.c-ghost-intro', { yPercent: 40, opacity: 0, duration: 1.6, ease: 'power3.out' }, 0.25)
        .from('.xp-chrome', { opacity: 0, duration: 0.8, stagger: 0.08 }, 0.8);

      /* ── Scroll story ── */
      gsap.set('.s-send', { yPercent: 100, y: 180 });
      gsap.set('.s-arrive', { autoAlpha: 0 });
      gsap.set('.curtain', { yPercent: 130 });

      const counter = { v: 0 };
      const countEl = rootRef.current?.querySelector('.xp-count');

      const tl = gsap.timeline({
        defaults: { ease: 'none' },
        scrollTrigger: {
          trigger: stageRef.current,
          start: 'top top',
          end: () => `+=${window.innerHeight * 4.2}`,
          pin: true,
          scrub: 0.9,
          invalidateOnRefresh: true,
        },
        onUpdate: () => {
          const t = tl.time();
          rainActive.current = t < 1.45;
          const s = t < 1.3 ? 0 : t < 3.15 ? 1 : 2;
          if (s !== sceneRef.current) {
            sceneRef.current = s;
            setScene(s);
          }
        },
      });
      tlRef.current = tl;

      // Act 1 — CREATE
      tl.to('.c-ghost', { xPercent: -14, duration: 1.6 }, 0)
        .to('.c-press', { y: -40, rotation: -2, duration: 1 }, 0)

        // Transition → SEND: envelope-flap panel rises
        .to('.c-text', { y: -140, opacity: 0, duration: 0.5, ease: 'power2.in' }, 1)
        .to('.c-press', { y: -440, rotation: 6, duration: 0.65, ease: 'power2.in' }, 1)
        .to('.s-send', { yPercent: 0, y: 0, duration: 0.65, ease: 'power2.inOut' }, 1)
        .fromTo('.send-flap', { scaleY: 1 }, { scaleY: 0, duration: 0.3, ease: 'power1.out' }, 1.35)
        .from('.r-rig', { y: 260, duration: 0.65, ease: 'power2.out' }, 1)
        .from('.r-char', { yPercent: 115, duration: 0.35, stagger: 0.05, ease: 'power3.out' }, 1.3)
        .from('.r-copy > *', { y: 30, opacity: 0, duration: 0.3, stagger: 0.06, ease: 'power2.out' }, 1.4)
        .fromTo('.r-ghost', { xPercent: 12 }, { xPercent: -12, duration: 2, ease: 'none' }, 1)

        // Act 2 — envelope tips, seal breaks, card flies into the phone
        .fromTo('.xp-env', { rotation: 0 }, { rotation: -16, svgOrigin: '540 210', duration: 0.25, ease: 'power2.inOut' }, 1.65)
        .to('.xp-seal-l', { x: -16, y: 10, rotation: -30, opacity: 0, transformOrigin: '50% 50%', duration: 0.2 }, 1.72)
        .to('.xp-seal-r', { x: 16, y: 10, rotation: 30, opacity: 0, transformOrigin: '50% 50%', duration: 0.2 }, 1.72)
        .fromTo('.xp-arc-reveal', { attr: { 'stroke-dashoffset': 1 } }, { attr: { 'stroke-dashoffset': 0 }, duration: 0.25 }, 1.8)
        .set('.xp-fly', { opacity: 1 }, 1.82)
        .fromTo('.xp-fly', { x: 260, rotation: -12, scale: 0.55 }, { x: 0, rotation: 0, scale: 1.05, duration: 0.3, ease: 'power1.inOut' }, 1.82)
        .fromTo('.xp-fly', { y: -315 }, { y: 0, duration: 0.3, ease: 'power2.in' }, 1.82)
        .to('.xp-fly', { opacity: 0, scale: 1.25, duration: 0.08 }, 2.1)
        .to('.xp-screen-empty', { opacity: 0, duration: 0.08 }, 2.1)
        .to('.xp-screen-invite', { opacity: 1, duration: 0.1 }, 2.1)
        .to('.xp-tick-1', { opacity: 1, duration: 0.05 }, 2.15)
        .to('.xp-tick-2', { opacity: 1, duration: 0.05 }, 2.3)
        .to('.xp-tick', { attr: { stroke: '#19a38f' }, duration: 0.05 }, 2.42)
        .fromTo('.xp-toast', { opacity: 0, y: -40 }, { opacity: 1, y: 0, duration: 0.15, ease: 'back.out(2)' }, 2.48)
        .fromTo('.xp-ring', { attr: { 'stroke-dashoffset': 1 } }, { attr: { 'stroke-dashoffset': 0.12 }, duration: 0.75 }, 2.1)
        .fromTo(
          counter,
          { v: 0 },
          {
            v: RSVP_TOTAL,
            duration: 0.75,
            onUpdate: () => {
              if (countEl) countEl.textContent = String(Math.round(counter.v));
            },
          },
          2.1,
        )

        // Transition → ARRIVE: velvet curtain sweeps up
        .to('.r-text', { y: -120, opacity: 0, duration: 0.35, ease: 'power2.in' }, 2.85)
        .to('.r-rig', { y: -220, opacity: 0, duration: 0.4, ease: 'power2.in' }, 2.9)
        .to('.curtain', { yPercent: 0, duration: 0.3, ease: 'power2.in' }, 2.85)
        .set('.s-send', { autoAlpha: 0 }, 3.15)
        .set('.s-arrive', { autoAlpha: 1 }, 3.15)
        .to('.curtain', { yPercent: -130, duration: 0.4, ease: 'power2.out' }, 3.15)
        .from('.a-phone', { y: 360, rotation: -10, duration: 0.45, ease: 'power3.out' }, 3.12)
        .from('.a-char', { yPercent: 115, duration: 0.35, stagger: 0.05, ease: 'power3.out' }, 3.25)
        .from('.a-copy > *', { y: 30, opacity: 0, duration: 0.3, stagger: 0.06, ease: 'power2.out' }, 3.35)
        .fromTo('.a-ghost', { xPercent: 10 }, { xPercent: -8, duration: 1.4, ease: 'none' }, 3.1)

        // Act 3 — check-in cards, scan confirms, doors open
        .from(
          '.arrive-card',
          {
            opacity: 0,
            y: (i: number) => [180, 260, -160][i] ?? 200,
            x: (i: number) => [220, 300, -260][i] ?? 0,
            rotation: (i: number) => [16, -14, -18][i] ?? 0,
            scale: 0.7,
            duration: 0.5,
            stagger: 0.14,
            ease: 'power3.out',
          },
          3.5,
        )
        .fromTo('.xp-qr-flash', { opacity: 0 }, { opacity: 0.45, duration: 0.06, yoyo: true, repeat: 1 }, 3.7)
        .fromTo('.a-phone', { scale: 1 }, { scale: 1.04, duration: 0.06, yoyo: true, repeat: 1 }, 3.7)
        .fromTo('.xp-check', { strokeDashoffset: 1 }, { strokeDashoffset: 0, duration: 0.15 }, 3.78)
        .fromTo('.door-l', { xPercent: 0 }, { xPercent: -70, duration: 0.8, ease: 'power1.inOut' }, 3.6)
        .fromTo('.door-r', { xPercent: 0 }, { xPercent: 70, duration: 0.8, ease: 'power1.inOut' }, 3.6)
        .fromTo('.door-glow', { opacity: 0.25 }, { opacity: 1, duration: 0.8 }, 3.6)
        .to('.a-phone', { y: -16, rotation: 3, duration: 0.8 }, 3.6)
        .to({}, { duration: TOTAL - 4.4 }, 4.4);

      /* Nav goes back to dark-on-ivory once the story ends */
      ScrollTrigger.create({
        trigger: '#templates',
        start: 'top 72px',
        end: 'max',
        onToggle: (self) => setPast(self.isActive),
      });

      /* ── Below-the-fold reveals ── */
      gsap.utils.toArray<HTMLElement>('.xp-reveal').forEach((el) => {
        gsap.from(el, { y: 60, opacity: 0, duration: 1, ease: 'power3.out', scrollTrigger: { trigger: el, start: 'top 85%' } });
      });
      gsap.from('.xp-template', {
        y: 80,
        opacity: 0,
        duration: 1,
        stagger: 0.12,
        ease: 'power3.out',
        scrollTrigger: { trigger: '.xp-templates', start: 'top 80%' },
      });
    }, rootRef);

    return () => ctx.revert();
  }, []);

  const goTo = (i: number) => {
    const st = tlRef.current?.scrollTrigger;
    if (!st) return;
    const idx = Math.max(0, Math.min(SCENE_TIMES.length - 1, i));
    const top = st.start + (st.end - st.start) * (SCENE_TIMES[idx] / TOTAL) + (idx > 0 ? 4 : 0);
    window.scrollTo({ top, behavior: 'smooth' });
  };

  // Only Act 2 (teal) uses light text.
  const dark = scene === 1 && !past;

  return (
    <div ref={rootRef} className="xp-root">
      {/* ── NAV ── */}
      <header
        className={`xp-nav fixed inset-x-0 top-0 z-50 flex items-center justify-between px-6 py-5 md:px-10 ${dark ? 'text-[#fbf6ee]' : 'text-[#10141f]'} ${
          past ? 'bg-[#f5ede4]/80 backdrop-blur-md' : ''
        }`}
      >
        <Link href="/" className="xp-serif text-[22px] italic sm:text-2xl">
          bidden
        </Link>
        <nav className="hidden items-center gap-8 text-[13px] font-semibold tracking-wide lg:flex">
          {[
            ['Features', '/features'],
            ['How it works', '/how-it-works'],
            ['Templates', '/templates'],
            ['Pricing', '/pricing'],
            ['FAQ', '/faq'],
          ].map(([l, h]) => (
            <Link key={l} href={h} className="opacity-80 transition-opacity hover:opacity-100">
              {l}
            </Link>
          ))}
        </nav>
        <div className="flex items-center gap-5 text-[13px] font-semibold">
          <Link href="/login" className="hidden opacity-80 hover:opacity-100 sm:inline">
            Log in
          </Link>
          <Link
            href="/signup"
            className={`rounded-full px-5 py-2.5 text-[12px] font-bold uppercase tracking-[0.14em] ${dark ? 'bg-[#fbf6ee] text-[#003d36]' : 'bg-[#006b5f] text-[#fbf6ee]'}`}
          >
            Get started
          </Link>
        </div>
      </header>

      {/* ── PINNED STAGE ── */}
      <div ref={stageRef} className="relative h-[100svh] w-full overflow-hidden">
        {/* ACT 1 — CREATE */}
        <section ref={createRef} className="s-create absolute inset-0 z-[1] bg-[radial-gradient(ellipse_at_60%_40%,#fbf6ee_0%,#f5ede4_45%,#ecdccb_100%)]">
          <div className="c-ghost-intro absolute inset-x-0 bottom-[14vh] z-[1] md:bottom-[10vh]">
            <div className="c-ghost xp-ghost pl-[16vw] text-[#a04223]/80">Celebrate</div>
          </div>
          <ActCopy
            prefix="c"
            step="01"
            title="CREATE"
            body="Design an invitation as beautiful as the event itself. Add your guest list once, and every guest receives a card with their own name, seat and QR pass."
            cta="Start designing"
            href="/signup"
          />
          <div className="absolute bottom-[2vh] left-1/2 z-[2] h-[52vh] -translate-x-1/2 md:bottom-[6vh] md:left-[58%] md:h-[78vh]">
            <div className="c-intro h-full">
              <div className="c-press h-full">
                <InvitationPress className="h-full w-auto drop-shadow-[0_30px_40px_rgba(60,35,20,0.25)]" />
              </div>
            </div>
          </div>
          <NameTagRain activeRef={rainActive} rootRef={createRef} />
        </section>

        {/* ACT 2 — SEND */}
        <section className="s-send absolute inset-0 z-[2] bg-[linear-gradient(180deg,#00796b_0%,#006b5f_50%,#004b43_100%)] will-change-transform">
          {/* envelope flap edge */}
          <svg className="send-flap absolute bottom-[calc(100%-1px)] left-0 h-[170px] w-full origin-bottom" viewBox="0 0 1440 170" preserveAspectRatio="none" aria-hidden>
            <path d="M0 170 720 10 1440 170Z" fill="#00796b" />
            <path d="M0 170 720 10 1440 170" stroke="#c9a86a" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="none" />
          </svg>
          <div className="absolute inset-0 overflow-hidden">
            <div className="absolute inset-x-0 bottom-[16vh] z-[1] md:bottom-[12vh]">
              <div className="r-ghost xp-ghost pl-[8vw] text-[#003d36]/45">Delivered</div>
            </div>
            <ActCopy
              prefix="r"
              step="02"
              title="SEND"
              body="Share by WhatsApp, email or link in seconds. Watch replies arrive in real time as guests open, read and RSVP."
              cta="See how sharing works"
              href="/how-it-works"
              dark
            />
            <div className="absolute bottom-0 left-1/2 z-[2] h-[58vh] -translate-x-1/2 md:left-[60%] md:h-[90vh]">
              <div className="r-rig h-full">
                <SendRig className="h-full w-auto drop-shadow-[0_30px_40px_rgba(0,25,22,0.35)]" />
              </div>
            </div>
          </div>
        </section>

        {/* ACT 3 — ARRIVE */}
        <section className="s-arrive absolute inset-0 z-[3] overflow-hidden bg-[radial-gradient(ellipse_at_62%_45%,#fff3ea_0%,#ffe2d6_40%,#efc6b4_100%)]">
          {/* venue doors behind the phone */}
          <div className="absolute bottom-0 left-1/2 z-[0] h-[78vh] w-[min(70vw,560px)] -translate-x-1/2 md:left-[60%]">
            <div className="door-glow absolute inset-x-[18%] bottom-0 top-[8%] rounded-t-full bg-[radial-gradient(ellipse_at_50%_70%,#fff4d6_0%,#ffd59a_45%,rgba(255,200,140,0)_75%)] blur-md" />
            <div className="absolute inset-0 overflow-hidden rounded-t-full">
              <div className="door-l absolute inset-y-0 left-0 w-1/2 border-r border-[#c9a86a]/50 bg-[linear-gradient(90deg,#e9d2c2,#f6e7dc)]">
                <div className="absolute inset-x-[18%] bottom-[10%] top-[22%] rounded-t-full border border-[#c9a86a]/40" />
                <span className="absolute right-3 top-1/2 h-14 w-1.5 rounded-full bg-[#c9a86a]" />
              </div>
              <div className="door-r absolute inset-y-0 right-0 w-1/2 border-l border-[#c9a86a]/50 bg-[linear-gradient(270deg,#e9d2c2,#f6e7dc)]">
                <div className="absolute inset-x-[18%] bottom-[10%] top-[22%] rounded-t-full border border-[#c9a86a]/40" />
                <span className="absolute left-3 top-1/2 h-14 w-1.5 rounded-full bg-[#c9a86a]" />
              </div>
            </div>
          </div>
          <div className="absolute inset-x-0 bottom-[18vh] z-[1] md:bottom-[12vh]">
            <div className="a-ghost xp-ghost pl-[12vw] text-[#a04223]/[0.16]">Welcome</div>
          </div>
          <ActCopy
            prefix="a"
            step="03"
            title="ARRIVE"
            body="Guests show their QR pass at the door. One scan confirms who they are, where they sit, and tells you the moment they walk in."
            cta="Explore guest check-in"
            href="/guest-experience"
          />
          <div className="absolute bottom-[6vh] left-1/2 z-[2] h-[46vh] -translate-x-1/2 md:bottom-[8vh] md:left-[60%] md:h-[66vh]">
            <div className="a-phone h-full">
              <div className="xp-float h-full">
                <ArrivePhone className="h-full w-auto drop-shadow-[0_30px_50px_rgba(90,40,20,0.35)]" />
              </div>
            </div>
          </div>

          {/* check-in cards */}
          <div className="arrive-card absolute right-[6vw] top-[20vh] z-[4] hidden md:block">
            <div className="xp-float w-[190px] rounded-2xl bg-white p-4 shadow-[0_24px_50px_-20px_rgba(90,40,20,0.45)]" style={{ animationDelay: '-1s' }}>
              <p className="text-[9px] font-bold uppercase tracking-[0.25em] text-[#006b5f]">Guest</p>
              <div className="mt-3 flex items-center gap-3">
                <span className="grid h-10 w-10 place-items-center rounded-full bg-[#ffdbd0] font-bold text-[#8e3517]">AO</span>
                <div>
                  <p className="text-[13px] font-bold">Amara Okafor</p>
                  <p className="text-[11px] text-[#5c5f63]">Seat 14 · Table B</p>
                </div>
              </div>
              <span className="mt-3 inline-block rounded-full bg-[#006b5f] px-2.5 py-0.5 text-[10px] font-bold tracking-wider text-white">VIP</span>
            </div>
          </div>
          <div className="arrive-card absolute right-[3vw] top-[52vh] z-[4] hidden lg:block">
            <div className="xp-float w-[190px] rounded-2xl bg-white p-4 shadow-[0_24px_50px_-20px_rgba(90,40,20,0.45)]" style={{ animationDelay: '-2.5s' }}>
              <p className="text-[9px] font-bold uppercase tracking-[0.25em] text-[#006b5f]">Checked in</p>
              <div className="mt-3 flex items-center gap-3">
                <svg viewBox="0 0 40 40" className="h-10 w-10" aria-hidden>
                  <circle cx="20" cy="20" r="19" fill="#dff1ec" />
                  <path className="xp-check" d="M12 20.5 17.5 26 28 14.5" stroke="#006b5f" strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray="1" strokeDashoffset="1" />
                </svg>
                <div>
                  <p className="text-[13px] font-bold">Welcome in</p>
                  <p className="text-[11px] text-[#5c5f63]">8:42 PM · Main hall</p>
                </div>
              </div>
            </div>
          </div>
          <div className="arrive-card absolute left-[34vw] top-[62vh] z-[4] hidden md:block">
            <div className="xp-float w-[200px] rounded-2xl bg-white p-4 shadow-[0_24px_50px_-20px_rgba(90,40,20,0.45)]" style={{ animationDelay: '-4s' }}>
              <div className="flex items-center justify-between">
                <p className="text-[9px] font-bold uppercase tracking-[0.25em] text-[#006b5f]">Live attendance</p>
                <span className="xp-live h-2 w-2 rounded-full bg-[#19a38f]" />
              </div>
              <p className="xp-serif mt-2 text-[26px] font-bold leading-none text-[#10141f]">
                128<span className="text-[14px] font-normal text-[#5c5f63]"> / 142</span>
              </p>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[#eceef1]">
                <div className="h-full w-[90%] rounded-full bg-[#006b5f]" />
              </div>
              <p className="mt-2 text-[11px] text-[#5c5f63]">guests have arrived</p>
            </div>
          </div>
        </section>

        {/* Velvet curtain transition */}
        <div className="curtain pointer-events-none absolute inset-0 z-[6] bg-[repeating-linear-gradient(90deg,#7a2e17_0px,#a04223_38px,#8c3519_70px,#6a2612_96px)]">
          <div className="absolute bottom-[calc(100%-1px)] left-0 h-[80px] w-full overflow-hidden">
            <svg className="xp-wave absolute bottom-0 left-0 h-full w-[200%]" viewBox="0 0 2880 80" preserveAspectRatio="none" aria-hidden>
              <path d={CURTAIN_EDGE} fill="#c9a86a" opacity=".55" />
            </svg>
            <svg className="xp-wave xp-wave--slow absolute bottom-0 left-0 h-[80%] w-[200%]" viewBox="0 0 2880 80" preserveAspectRatio="none" aria-hidden>
              <path d={CURTAIN_EDGE} fill="#8c3519" />
            </svg>
          </div>
          <div className="absolute left-0 top-[calc(100%-1px)] h-[80px] w-full -scale-y-100 overflow-hidden">
            <svg className="xp-wave absolute bottom-0 left-0 h-full w-[200%]" viewBox="0 0 2880 80" preserveAspectRatio="none" aria-hidden>
              <path d={CURTAIN_EDGE} fill="#7a2e17" />
            </svg>
          </div>
          <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(255,220,180,0.18),transparent_35%,rgba(0,0,0,0.25))]" />
          {/* gold foil flecks */}
          {[
            [12, 22],
            [28, 64],
            [46, 30],
            [63, 72],
            [78, 18],
            [88, 52],
            [36, 86],
            [70, 44],
          ].map(([x, y], i) => (
            <span key={i} className="absolute h-1.5 w-1.5 rotate-45 rounded-[1px] bg-[#f3e2b4]/80" style={{ left: `${x}%`, top: `${y}%` }} />
          ))}
        </div>

        {/* Stage chrome */}
        <button
          aria-label="Previous step"
          onClick={() => goTo(scene - 1)}
          className={`xp-chrome absolute left-4 top-1/2 z-[20] hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border backdrop-blur-sm transition-colors md:grid ${
            dark ? 'border-[#fbf6ee]/40 text-[#fbf6ee] hover:bg-[#fbf6ee]/15' : 'border-[#10141f]/25 text-[#10141f] hover:bg-[#10141f]/5'
          }`}
        >
          <FiArrowLeft />
        </button>
        <button
          aria-label="Next step"
          onClick={() => goTo(scene + 1)}
          className={`xp-chrome absolute right-4 top-1/2 z-[20] hidden h-11 w-11 -translate-y-1/2 place-items-center rounded-full border backdrop-blur-sm transition-colors md:grid ${
            dark ? 'border-[#fbf6ee]/40 text-[#fbf6ee] hover:bg-[#fbf6ee]/15' : 'border-[#10141f]/25 text-[#10141f] hover:bg-[#10141f]/5'
          }`}
        >
          <FiArrowRight />
        </button>
        <div className="xp-chrome absolute bottom-6 left-1/2 z-[20] flex -translate-x-1/2 items-center gap-2">
          {SCENE_LABELS.map((l, i) => (
            <button
              key={l}
              aria-label={`Go to ${l}`}
              onClick={() => goTo(i)}
              className={`h-1.5 rounded-full transition-all duration-500 ${i === scene ? 'w-7 opacity-100' : 'w-1.5 opacity-35'} ${dark ? 'bg-[#fbf6ee]' : 'bg-[#10141f]'}`}
            />
          ))}
        </div>
      </div>

      {/* ── FIND YOUR STYLE ── */}
      <section id="templates" className="relative bg-[#f5ede4] px-6 pb-28 pt-28 md:px-[8vw]">
        <div className="xp-reveal flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
            <p className="mb-4 text-[11px] font-bold uppercase tracking-[0.32em] text-[#006b5f]">Templates</p>
            <h2 className="xp-title whitespace-normal text-[#10141f]">
              Find your <span className="italic text-[#a04223]">style</span>
            </h2>
          </div>
          <p className="max-w-[340px] text-[15px] leading-relaxed text-[#2f3336]">
            Start from a design made for the occasion, then make it yours: colours, photos, wording and RSVP questions.
          </p>
        </div>
        <div className="xp-templates mt-16 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {TEMPLATES.map((t) => (
            <Link key={t.name} href="/templates" className="xp-template xp-lift group block rounded-3xl bg-white p-5">
              <div className="grid aspect-[4/5] place-items-center rounded-2xl bg-[#ecdccb]/60 p-6">
                <div
                  className="flex h-full w-[78%] flex-col items-center justify-center rounded-md p-4 text-center shadow-[0_20px_40px_-20px_rgba(16,20,31,0.45)] transition-transform duration-700 group-hover:-rotate-3 group-hover:scale-[1.04]"
                  style={{ background: t.bg, color: t.ink, outline: `1px solid ${t.accent}`, outlineOffset: '-8px' }}
                >
                  <p className="text-[8px] font-bold uppercase tracking-[0.3em]" style={{ color: t.accent }}>
                    You&apos;re invited
                  </p>
                  <p className="xp-serif mt-3 text-[20px] italic leading-tight">{t.line}</p>
                  <span className="my-3 h-px w-10" style={{ background: t.accent }} />
                  <p className="text-[11px] font-semibold tracking-[0.2em]">{t.date}</p>
                </div>
              </div>
              <div className="mt-5 flex items-center justify-between">
                <h3 className="xp-serif text-[18px] font-bold text-[#10141f]">{t.name}</h3>
                <FiArrowUpRight className="text-[#006b5f] transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
              </div>
            </Link>
          ))}
        </div>
      </section>

      {/* ── MARQUEE ── */}
      <div className="overflow-hidden bg-[#10141f] py-6 text-[#f5ede4]">
        <div className="xp-marquee flex w-[200%]">
          {[0, 1].map((k) => (
            <div key={k} className="xp-serif flex w-1/2 shrink-0 justify-around text-[clamp(28px,4vw,56px)] font-bold uppercase tracking-tight">
              {['Create', '✺', 'Send', '✺', 'Arrive', '✺', 'Celebrate', '✺'].map((w, i) => (
                <span key={i} className={w === '✺' ? 'text-[#c9a86a]' : ''}>
                  {w}
                </span>
              ))}
            </div>
          ))}
        </div>
      </div>

      <PublicSiteFooter />

      <Link href="/support" aria-label="Get help" className="xp-chrome fixed bottom-6 right-6 z-50 grid h-12 w-12 place-items-center rounded-full bg-[#006b5f] text-[20px] text-[#fbf6ee] shadow-lg transition-transform hover:scale-110">
        <FiMessageCircle />
      </Link>
    </div>
  );
}
