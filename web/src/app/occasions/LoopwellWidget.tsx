'use client';

import { useState } from 'react';
import type { LoopwellSlide } from './loopwell-slides';

const chip = 'rounded-full border border-neutral-200 px-3 py-1 text-xs text-neutral-700';

function Preview({ slide }: { slide: LoopwellSlide }) {
  const [attending, setAttending] = useState<boolean | null>(null);

  switch (slide.digital.widgetType) {
    case 'rsvp':
      return (
        <div className="flex items-center justify-between gap-2">
          <div role="group" aria-label="RSVP" className="flex gap-1.5">
            {[
              { label: 'Attending', value: true },
              { label: 'Regrets', value: false },
            ].map((o) => (
              <button
                key={o.label}
                type="button"
                aria-pressed={attending === o.value}
                onClick={() => setAttending(o.value)}
                className={`${chip} transition-colors ${
                  attending === o.value ? 'border-transparent text-white' : 'hover:border-neutral-400'
                }`}
                style={attending === o.value ? { backgroundColor: slide.accent } : undefined}
              >
                {o.label}
              </button>
            ))}
          </div>
          <span className="whitespace-nowrap text-xs text-neutral-500">T7 · Seat 3</span>
        </div>
      );

    case 'countdown':
      return (
        <div className="flex items-end justify-between">
          <div className="flex gap-3" aria-label="Countdown: 64 days, 8 hours, 21 minutes">
            {[
              ['64', 'days'],
              ['08', 'hrs'],
              ['21', 'min'],
            ].map(([n, u]) => (
              <div key={u} className="text-center">
                <div className="text-xl font-semibold tabular-nums" style={{ color: slide.accent }}>
                  {n}
                </div>
                <div className="text-[10px] uppercase tracking-wider text-neutral-500">{u}</div>
              </div>
            ))}
          </div>
          <span className="text-xs text-neutral-500">32 songs queued</span>
        </div>
      );

    case 'registry':
      return (
        <div>
          <div className="flex justify-between text-xs text-neutral-600">
            <span>18 of 32 gifts claimed</span>
            <span>Meals: 5 / 7</span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full w-[56%] rounded-full" style={{ backgroundColor: slide.accent }} />
          </div>
        </div>
      );

    case 'calendar':
      return (
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 flex-col items-center justify-center rounded-xl text-white" style={{ backgroundColor: slide.accent }}>
            <span className="text-[9px] font-semibold uppercase tracking-wider">Sep</span>
            <span className="text-lg font-semibold leading-none">19</span>
          </div>
          <div className="text-xs leading-relaxed text-neutral-600">
            <div className="font-medium text-neutral-800">Rooftop Terrace</div>
            12 Canal St · 6:00 PM
          </div>
        </div>
      );

    case 'guestbook':
      return (
        <div className="flex items-center justify-between">
          <div className="flex -space-x-2" aria-label="14 messages recorded">
            {['#e7c27d', '#c9a55a', '#a67c1e', '#7a5a12'].map((c) => (
              <span key={c} className="h-7 w-7 rounded-full border-2 border-white" style={{ backgroundColor: c }} />
            ))}
            <span className="flex h-7 w-7 items-center justify-center rounded-full border-2 border-white bg-neutral-100 text-[10px] text-neutral-600">
              +10
            </span>
          </div>
          <span className="flex items-center gap-1.5 text-xs text-neutral-600">
            <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> 30s message
          </span>
        </div>
      );

    case 'details':
      return (
        <dl className="grid grid-cols-2 gap-3 text-xs">
          <div>
            <dt className="text-neutral-500">Service</dt>
            <dd className="font-medium text-neutral-800">11:00 AM</dd>
          </div>
          <div>
            <dt className="text-neutral-500">Dress code</dt>
            <dd className="font-medium text-neutral-800">Soft pastels</dd>
          </div>
        </dl>
      );
  }
}

export function LoopwellWidget({ slide }: { slide: LoopwellSlide }) {
  return (
    <div className="space-y-4">
      <div className="border-t border-neutral-200 pt-4">
        <Preview slide={slide} />
      </div>
      <button
        type="button"
        className="w-full rounded-full px-5 py-3 text-sm font-medium text-white transition hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
        style={{ backgroundColor: slide.accent, outlineColor: slide.accent }}
      >
        {slide.digital.widgetLabel}
      </button>
    </div>
  );
}
