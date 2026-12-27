'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  eventService,
  type ChecklistStep,
  type ChecklistTab,
  type Event,
  type EventChecklist,
  type InvitationStats,
} from '@/lib/api';

interface EventHomeSectionProps {
  event: Event;
  /** Changes whenever guests change, so the checklist reloads. */
  stats: InvitationStats | null;
  onGoTo: (tab: ChecklistTab) => void;
}

const ACTION_LABELS: Record<string, string> = {
  details: 'Add details',
  design: 'Design card',
  guests: 'Add guests',
  send: 'Send invitations',
  reminders: 'Set up reminders',
  team: 'Invite team',
  gate: 'Set up gate',
  plan: 'See plans',
};

const countdownLabel = (days: number) => {
  if (days < 0) return 'Event has passed';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days to go`;
};

/** The event's home: a checklist from new event to ready, the next step, and key numbers. */
export default function EventHomeSection({ event, stats, onGoTo }: EventHomeSectionProps) {
  const [checklist, setChecklist] = useState<EventChecklist | null>(null);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(() => {
    eventService
      .checklist(event.id)
      .then((data) => {
        setChecklist(data);
        setError('');
      })
      .catch(() => setError('Could not load the checklist.'));
  }, [event.id]);

  // Reload when the event or its guests change elsewhere on the page.
  useEffect(load, [load, event, stats]);

  const setSkipped = async (step: ChecklistStep, skipped: boolean) => {
    setBusyKey(step.key);
    try {
      setChecklist(await eventService.skipChecklistStep(event.id, step.key, skipped));
    } catch {
      setError('Could not update the checklist.');
    } finally {
      setBusyKey(null);
    }
  };

  if (!checklist) {
    return (
      <div className="rounded-3xl border border-white/40 bg-white/70 p-6 shadow-sm">
        {error ? (
          <p className="text-sm text-tertiary">{error}</p>
        ) : (
          <div className="space-y-3">
            {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-surface-container" />)}
          </div>
        )}
      </div>
    );
  }

  const { progress, next_step: next } = checklist;
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const allDone = !next;
  const numbers = [
    { label: 'Guests', value: checklist.guests },
    { label: 'Invites sent', value: checklist.sent },
    { label: 'Replied', value: checklist.replied },
    { label: 'Arrived', value: stats?.checked_in ?? 0 },
  ];

  return (
    <div className="grid gap-6 lg:grid-cols-[1.15fr_0.85fr]">
      <div className="flex flex-col gap-6">
        {/* Next step */}
        <div className="rounded-3xl bg-on-surface p-6 text-white shadow-xl sm:p-8">
          <div className="flex items-center justify-between gap-4">
            <p className="text-xs font-semibold uppercase tracking-widest text-white/60">
              {allDone ? 'All set' : 'Next step'}
            </p>
            <p className="text-xs font-semibold text-white/60">{countdownLabel(checklist.days_to_go)}</p>
          </div>
          <h2 className="mt-3 font-headline text-2xl sm:text-3xl">
            {allDone ? 'Your event is ready.' : next.title}
          </h2>
          <p className="mt-2 text-sm text-white/70">
            {allDone ? 'Every step is done. Watch replies and arrivals here.' : next.detail}
          </p>
          {!allDone && (
            <button
              type="button"
              onClick={() => onGoTo(next.tab)}
              className="mt-5 inline-flex h-11 items-center gap-2 rounded-full bg-white px-5 text-sm font-semibold text-on-surface transition hover:bg-white/90"
            >
              {ACTION_LABELS[next.key] ?? 'Do it now'}
              <span className="material-symbols-outlined text-[18px]" aria-hidden="true">arrow_forward</span>
            </button>
          )}
        </div>

        {/* Key numbers */}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {numbers.map(({ label, value }) => (
            <div key={label} className="rounded-2xl border border-white/40 bg-white/70 px-4 py-4 shadow-sm">
              <p className="text-xs text-on-surface-variant">{label}</p>
              <p className="mt-1 font-headline text-2xl font-bold text-on-surface">{value}</p>
            </div>
          ))}
        </div>
        {checklist.failed_messages > 0 && (
          <button
            type="button"
            onClick={() => onGoTo('guests')}
            className="flex items-center gap-3 rounded-2xl bg-secondary-container/40 px-4 py-3 text-left text-sm text-on-secondary-container"
          >
            <span className="material-symbols-outlined text-[20px]" aria-hidden="true">error</span>
            {checklist.failed_messages} {checklist.failed_messages === 1 ? 'message' : 'messages'} failed to send in the last two weeks.
            <span className="ml-auto font-semibold">View guests</span>
          </button>
        )}
      </div>

      {/* Checklist */}
      <div className="rounded-3xl border border-white/40 bg-white/70 p-5 shadow-sm sm:p-6">
        <div className="flex items-baseline justify-between gap-4">
          <h2 className="font-headline text-xl text-on-surface">Checklist</h2>
          <p className="text-sm font-semibold text-brand">{progress.done} of {progress.total} done</p>
        </div>
        <div
          className="mt-3 h-1.5 w-full rounded-full bg-surface-container"
          role="progressbar"
          aria-label="Checklist progress"
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${percent}%` }} />
        </div>

        <ol className="mt-5 space-y-1">
          {checklist.steps.map((step) => {
            const isNext = next?.key === step.key;
            return (
              <li
                key={step.key}
                className={`flex items-start gap-3 rounded-2xl px-3 py-3 ${isNext ? 'bg-brand-container/25' : ''} ${step.skipped ? 'opacity-60' : ''}`}
              >
                <span
                  className={`material-symbols-outlined mt-0.5 text-[20px] ${step.done ? 'text-brand' : 'text-outline-variant'}`}
                  style={step.done ? { fontVariationSettings: "'FILL' 1" } : undefined}
                  aria-hidden="true"
                >
                  {step.done ? 'check_circle' : step.skipped ? 'remove_circle_outline' : 'radio_button_unchecked'}
                </span>
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onGoTo(step.tab)}
                    className={`text-left text-sm font-semibold hover:text-brand ${step.done ? 'text-on-surface-variant' : 'text-on-surface'}`}
                  >
                    {step.title}
                    {step.optional && <span className="ml-1.5 text-xs font-normal text-on-surface-variant">Optional</span>}
                  </button>
                  <p className="mt-0.5 text-xs text-on-surface-variant">
                    {step.skipped ? 'Skipped.' : step.done ? step.detail || 'Done.' : step.detail}
                  </p>
                </div>
                {step.optional && !step.done && (
                  <button
                    type="button"
                    disabled={busyKey === step.key}
                    onClick={() => setSkipped(step, !step.skipped)}
                    className="shrink-0 rounded-full px-3 py-1 text-xs font-semibold text-on-surface-variant hover:bg-surface-container disabled:opacity-50"
                  >
                    {step.skipped ? 'Undo' : 'Skip'}
                  </button>
                )}
              </li>
            );
          })}
        </ol>
        {error && <p className="mt-3 text-xs text-tertiary">{error}</p>}
      </div>
    </div>
  );
}
