'use client';

import { useState } from 'react';
import {
  eventService,
  resolveMediaUrl,
  type ChecklistStep,
  type ChecklistTab,
  type Event,
  type EventChecklist,
} from '@/lib/api';
import { Arrow } from '@/components/bidden/Editorial';

interface EventHomeSectionProps {
  event: Event;
  /** Loaded by the event page, which also uses it to tick the tabs. */
  checklist: EventChecklist | null;
  checklistError: string;
  onChecklistChange: (checklist: EventChecklist) => void;
  /** Guests who said they're coming and who said they can't; null while loading. */
  replies: { coming: number; notComing: number } | null;
  arrived: number;
  onGoTo: (tab: ChecklistTab) => void;
  onEditDesign: () => void;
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

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The event overview: replies, the next step, the checklist and what guests see. */
export default function EventHomeSection({
  event, checklist, checklistError, onChecklistChange, replies, arrived, onGoTo, onEditDesign,
}: EventHomeSectionProps) {
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const setSkipped = async (step: ChecklistStep, skipped: boolean) => {
    setBusyKey(step.key);
    try {
      onChecklistChange(await eventService.skipChecklistStep(event.id, step.key, skipped));
      setError('');
    } catch {
      setError('Could not update the checklist.');
    } finally {
      setBusyKey(null);
    }
  };

  if (!checklist) {
    return (
      <div className="ba-card p-6">
        {checklistError ? (
          <p className="text-sm text-[var(--rust)]">{checklistError}</p>
        ) : (
          <div className="space-y-3" aria-hidden="true">
            {[0, 1, 2].map((i) => <div key={i} className="h-12 animate-pulse rounded-2xl bg-surface-container" />)}
          </div>
        )}
      </div>
    );
  }

  const { progress, next_step: next } = checklist;
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const noReply = replies ? Math.max(checklist.guests - replies.coming - replies.notComing, 0) : null;
  const image = resolveMediaUrl(event.background_image) || resolveMediaUrl(event.theme_hero_image);
  const dateLabel = (() => {
    const parsed = new Date(`${event.date}T00:00:00`);
    return Number.isNaN(parsed.getTime())
      ? event.date
      : new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(parsed);
  })();

  return (
    <div className="ba-ov">
      <div className="ba-ov-main">
        {/* Replies */}
        <section className="ba-card ba-ov-replies" aria-labelledby="ov-replies">
          <h2 id="ov-replies" className="sr-only">Replies</h2>
          <div className="ba-ov-nums">
            <div className="is-yes">
              <p className="ba-kicker">Coming</p>
              <b>{replies ? replies.coming : '–'}</b>
            </div>
            <div>
              <p className="ba-kicker">Not coming</p>
              <b>{replies ? replies.notComing : '–'}</b>
            </div>
            <div>
              <p className="ba-kicker">No reply yet</p>
              <b>{noReply ?? '–'}</b>
            </div>
          </div>
          <p className="ba-ov-foot">
            {checklist.guests === 0
              ? 'Add guests to start collecting replies.'
              : `${checklist.sent} of ${plural(checklist.guests, 'guest', 'guests')} sent their invitation · ${arrived} arrived`}
          </p>
          {checklist.failed_messages > 0 && (
            <button type="button" onClick={() => onGoTo('guests')} className="ba-ov-warn">
              <span className="material-symbols-outlined" aria-hidden="true">error</span>
              <span>{plural(checklist.failed_messages, 'message', 'messages')} failed to send in the last two weeks.</span>
              <span className="ba-ov-warn-go">View guests</span>
            </button>
          )}
        </section>

        {/* Next step */}
        <section className="ba-ov-next" aria-labelledby="ov-next">
          <div className="min-w-0">
            <p className="ba-ov-next-kicker">{next ? 'Next step' : 'All set'}</p>
            <h2 id="ov-next" className="ba-ov-next-title">{next ? next.title : 'Your event is ready.'}</h2>
            <p className="ba-ov-next-detail">{next ? next.detail : 'Every step is done. Watch replies and arrivals here.'}</p>
          </div>
          {next && (
            <button type="button" onClick={() => onGoTo(next.tab)} className="fx-pill ba-pill-light">
              {ACTION_LABELS[next.key] ?? 'Do it now'}
              <Arrow />
            </button>
          )}
        </section>

        {/* Checklist */}
        <section className="ba-card ba-ov-list" aria-labelledby="ov-checklist">
          <div className="flex items-baseline justify-between gap-4">
            <div>
              <p className="ba-kicker">Before the day</p>
              <h2 id="ov-checklist" className="ba-ov-h">{progress.done} of {progress.total} done</h2>
            </div>
            <span className="ba-ov-pct">{percent}%</span>
          </div>
          <div
            className="ba-bar mt-4"
            role="progressbar"
            aria-label="Checklist progress"
            aria-valuenow={percent}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <i style={{ width: `${percent}%` }} />
          </div>

          <ol>
            {checklist.steps.map((step) => {
              const isNext = next?.key === step.key;
              return (
                <li key={step.key} className={`ba-ov-step${step.done ? ' is-done' : ''}${step.skipped ? ' is-skipped' : ''}${isNext ? ' is-next' : ''}`}>
                  <span className="ba-ov-box" aria-hidden="true">
                    {step.done && <span className="material-symbols-outlined">check</span>}
                    {step.skipped && <span className="material-symbols-outlined">remove</span>}
                  </span>
                  <div className="min-w-0 flex-1">
                    <button type="button" onClick={() => onGoTo(step.tab)} className="ba-ov-step-title">
                      {step.title}
                      {step.optional && <span className="ba-ov-opt">Optional</span>}
                      <span className="sr-only">{step.done ? ' (done)' : step.skipped ? ' (skipped)' : ''}</span>
                    </button>
                    <p className="ba-ov-step-detail">
                      {step.skipped ? 'Skipped.' : step.done ? step.detail || 'Done.' : step.detail}
                    </p>
                  </div>
                  {step.optional && !step.done && (
                    <button
                      type="button"
                      disabled={busyKey === step.key}
                      onClick={() => setSkipped(step, !step.skipped)}
                      className="ba-ov-skip"
                    >
                      {step.skipped ? 'Undo' : 'Skip'}
                    </button>
                  )}
                </li>
              );
            })}
          </ol>
          {error && <p className="mt-3 text-xs text-[var(--rust)]">{error}</p>}
        </section>
      </div>

      {/* What guests see */}
      <aside className="ba-ov-side" aria-label="What guests see">
        <div className="ba-ov-phone">
          <div className="ba-ov-screen">
            {image ? (
              <img src={image} alt={`${event.name} invitation`} />
            ) : (
              <span className="ba-ov-blank">No card yet</span>
            )}
            <p className="ba-ov-invited">You&rsquo;re invited</p>
            <p className="ba-ov-name">{event.name}</p>
            <p className="ba-ov-when">{dateLabel}</p>
            {event.venue_name && <p className="ba-ov-when">{event.venue_name}</p>}
            {event.hashtag && <p className="ba-ov-tag">{event.hashtag}</p>}
          </div>
        </div>
        <p className="ba-ov-caption">What guests see</p>
        <button type="button" onClick={onEditDesign} className="ba-ghost mx-auto">
          <span className="material-symbols-outlined" aria-hidden="true">brush</span>
          {image ? 'Edit design' : 'Design the card'}
        </button>
      </aside>
    </div>
  );
}
