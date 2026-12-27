'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';

type Piece = {
  kind: 'tag' | 'card';
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vr: number;
  s: number;
  floor: number;
  label: string;
};

const NAMES = ['Amara O.', 'Daniel K.', 'Ife & Tunde', 'Table 4', 'Chioma', 'Mr & Mrs Bello', 'Seat 12', 'Kemi A.', 'Table 9', 'Zainab', '+1 Guest', 'Femi'];

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function draw(ctx: CanvasRenderingContext2D, p: Piece, font: string) {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.scale(p.s, p.s);
  ctx.shadowColor = 'rgba(60,35,20,0.18)';
  ctx.shadowBlur = 6;
  ctx.shadowOffsetY = 3;
  if (p.kind === 'tag') {
    ctx.font = `600 9px ${font}`;
    const w = Math.max(44, ctx.measureText(p.label).width + 16);
    roundRect(ctx, -w / 2, -9, w, 18, 3);
    ctx.fillStyle = '#fbf6ee';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#c9a86a';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#10141f';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(p.label, 0, 0.5);
  } else {
    roundRect(ctx, -15, -20, 30, 40, 2.5);
    ctx.fillStyle = '#fdf9f3';
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.strokeStyle = '#c9a86a';
    ctx.lineWidth = 0.8;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(16,20,31,0.35)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(-8, -8);
    ctx.lineTo(8, -8);
    ctx.moveTo(-6, -3);
    ctx.lineTo(6, -3);
    ctx.stroke();
    ctx.fillStyle = '#006b5f';
    ctx.beginPath();
    ctx.arc(0, 9, 4.5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/**
 * Guest name tags drop into the press hopper ([data-tag-mouth]); finished,
 * wax-sealed invitations slide out of the slot ([data-card-chute]).
 */
export default function NameTagRain({ activeRef, rootRef }: { activeRef: MutableRefObject<boolean>; rootRef: MutableRefObject<HTMLElement | null> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const root = rootRef.current;
    if (!canvas || !root) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const manrope = getComputedStyle(document.body).getPropertyValue('--font-manrope').trim();
    const font = manrope ? `${manrope}, system-ui, sans-serif` : 'system-ui, sans-serif';

    let w = 0;
    let h = 0;
    const resize = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    const pieces: Piece[] = [];
    let lastTag = 0;
    let lastCard = 0;
    let nameIdx = 0;
    let raf = 0;
    let prev = performance.now();

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min((now - prev) / 16.67, 3);
      prev = now;
      ctx.clearRect(0, 0, w, h);
      if (!activeRef.current) {
        pieces.length = 0;
        return;
      }
      const mouth = root.querySelector('[data-tag-mouth]')?.getBoundingClientRect();
      const chute = root.querySelector('[data-card-chute]')?.getBoundingClientRect();
      const box = canvas.getBoundingClientRect();
      if (!mouth || !chute) return;
      const scale = mouth.width / 132;

      if (now - lastTag > 260) {
        lastTag = now;
        pieces.push({
          kind: 'tag',
          label: NAMES[nameIdx++ % NAMES.length],
          x: mouth.left - box.left + mouth.width / 2 + (Math.random() - 0.5) * mouth.width * 0.5,
          y: -24,
          vx: (Math.random() - 0.5) * 0.5,
          vy: 1 + Math.random() * 1.5,
          rot: (Math.random() - 0.5) * 1.2,
          vr: (Math.random() - 0.5) * 0.06,
          s: scale * (1 + Math.random() * 0.25),
          floor: mouth.top - box.top + 34 * scale,
        });
      }
      if (now - lastCard > 700) {
        lastCard = now;
        pieces.push({
          kind: 'card',
          label: '',
          x: chute.left - box.left + chute.width / 2 + (Math.random() - 0.5) * 20 * scale,
          y: chute.top - box.top + 8 * scale,
          vx: (Math.random() - 0.5) * 1.2,
          vy: 0.6,
          rot: (Math.random() - 0.5) * 0.4,
          vr: (Math.random() - 0.5) * 0.05,
          s: scale * 1.1,
          floor: h + 60,
        });
      }

      for (let i = pieces.length - 1; i >= 0; i--) {
        const p = pieces[i];
        // paper falls gently with a little flutter
        p.vy = Math.min(p.vy + 0.12 * dt, p.kind === 'tag' ? 7 : 5);
        p.x += (p.vx + Math.sin(now / 300 + i) * 0.25) * dt;
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
        if (p.y > p.floor) {
          pieces.splice(i, 1);
          continue;
        }
        draw(ctx, p, font);
      }
    };
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
    };
  }, [activeRef, rootRef]);

  return <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 z-[3] h-full w-full" />;
}
