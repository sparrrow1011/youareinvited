'use client';

import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import {
  reminderService,
  type Event,
  type EventReminders,
  type Reminder,
  type ReminderInput,
  type SendChannel,
} from '@/lib/api';

interface EventRemindersSectionProps {
  event: Event;
  onUpgrade: () => void;
}

const CHANNEL_LABELS: Record<SendChannel, string> = {
  whatsapp_sms: 'WhatsApp, then SMS',
  whatsapp: 'WhatsApp only',
  sms: 'SMS only',
};

const errorMessage = (error: unknown, fallback: string): string => {
  if (isAxiosError(error)) {
    const data = error.response?.data as Record<string, unknown> | undefined;
    if (data) {
      if (typeof data.detail === 'string') return data.detail;
      const first = Object.values(data).flat()[0];
      if (typeof first === 'string') return first;
    }
  }
  return fallback;
};

/** "Sat 21 Nov, 10:00" in Lagos time, which is when reminders go out. */
const formatLagos = (iso: string): string =>
  new Date(iso).toLocaleString('en-GB', {
    timeZone: 'Africa/Lagos',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const whenLabel = (reminder: Pick<Reminder, 'days_before' | 'send_time'>): string => {
  const days =
    reminder.days_before === 0 ? 'On the day'
      : reminder.days_before === 1 ? '1 day before'
        : `${reminder.days_before} days before`;
  return `${days} at ${reminder.send_time}`;
};

const guests = (count: number) => `${count} guest${count === 1 ? '' : 's'}`;

const sectionCard = 'bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-xl p-5 sm:p-6';
const sectionLabel = 'text-xs font-label font-semibold text-brand uppercase tracking-widest';
const smallButton =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border border-outline-variant/30 text-on-surface hover:border-brand/40 hover:text-brand transition-colors disabled:opacity-50';
const input =
  'rounded-xl border border-outline-variant/30 bg-white px-3 py-2 text-sm text-on-surface focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

interface ReminderFormProps {
  initial?: Pick<Reminder, 'days_before' | 'send_time'>;
  submitLabel: string;
  busy: boolean;
  onSubmit: (values: { days_before: number; send_time: string }) => void;
  onCancel?: () => void;
}

function ReminderForm({ initial, submitLabel, busy, onSubmit, onCancel }: ReminderFormProps) {
  const [days, setDays] = useState(String(initial?.days_before ?? 1));
  const [time, setTime] = useState(initial?.send_time ?? '10:00');

  return (
    <form
      className="flex flex-wrap items-end gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ days_before: Number(days), send_time: time });
      }}
    >
      <label className="flex flex-col gap-1 text-xs font-semibold text-on-surface-variant">
        Days before
        <input
          type="number"
          min={0}
          max={60}
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className={`${input} w-24`}
        />
      </label>
      <label className="flex flex-col gap-1 text-xs font-semibold text-on-surface-variant">
        Time (Lagos)
        <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className={input} />
      </label>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white shadow-md shadow-brand/20 disabled:opacity-50"
      >
        {submitLabel}
      </button>
      {onCancel && (
        <button type="button" onClick={onCancel} className={smallButton}>Cancel</button>
      )}
    </form>
  );
}

/** Automatic reminders to guests who haven't RSVP'd: schedule, switches and history. */
export default function EventRemindersSection({ event, onUpgrade }: EventRemindersSectionProps) {
  const [data, setData] = useState<EventReminders | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await reminderService.list(event.id));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorMessage(error, 'Could not load reminders. Try again.'));
    }
  }, [event.id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (key: string, action: () => Promise<unknown>, fallback: string): Promise<boolean> => {
    setBusy(key);
    setActionError(null);
    try {
      await action();
      await load();
      return true;
    } catch (error) {
      setActionError(errorMessage(error, fallback));
      return false;
    } finally {
      setBusy(null);
    }
  };

  const update = (reminder: Reminder, changes: ReminderInput) =>
    run(`update-${reminder.id}`, () => reminderService.update(event.id, reminder.id, changes), 'Could not save the reminder.');

  if (loadError) {
    return (
      <div className={sectionCard}>
        <p className="text-sm text-red-600" role="alert">{loadError}</p>
        <button type="button" onClick={load} className={`${smallButton} mt-3`}>Try again</button>
      </div>
    );
  }

  if (!data) {
    return <div className={sectionCard}><p className="text-sm text-on-surface-variant" role="status">Loading reminders…</p></div>;
  }

  if (!data.available) {
    return (
      <section aria-labelledby="reminders-locked-title" className={sectionCard}>
        <p id="reminders-locked-title" className={`${sectionLabel} mb-2`}>Automatic reminders</p>
        <h3 className="text-lg font-semibold text-on-surface mb-2">Let bidden chase RSVPs for you</h3>
        <p className="text-sm text-on-surface-variant mb-5 max-w-xl">
          On a paid plan, guests who haven&apos;t answered get a WhatsApp or SMS reminder 7 days and 2 days before
          the event. You choose when they go out, and you see how many guests RSVP after each one.
        </p>
        <button
          type="button"
          onClick={onUpgrade}
          className="inline-flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white shadow-md shadow-brand/20"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">workspace_premium</span>
          Upgrade this event
        </button>
      </section>
    );
  }

  const scheduled = data.reminders.filter((r) => r.status === 'scheduled' || r.status === 'sending');
  const history = data.reminders
    .filter((r) => r.status === 'sent' || r.status === 'skipped')
    .sort((a, b) => (b.sent_at ?? b.send_at).localeCompare(a.sent_at ?? a.send_at));
  const next = scheduled
    .filter((r) => r.enabled)
    .sort((a, b) => a.send_at.localeCompare(b.send_at))[0];
  const noChannel = !data.channels.whatsapp && !data.channels.sms;
  const canAdd = data.reminders.length < data.max_reminders;

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8">
      <section aria-labelledby="reminders-schedule-title" className={sectionCard}>
        <p id="reminders-schedule-title" className={`${sectionLabel} mb-1`}>Automatic reminders</p>
        <p className="text-sm text-on-surface-variant mb-5">
          Sent to guests who haven&apos;t RSVP&apos;d. Guests who never opened the invite are asked to open it; the
          rest are asked to RSVP.
        </p>

        <div className="rounded-2xl bg-brand/5 border border-brand/15 p-4 mb-5" role="status">
          {next ? (
            <>
              <p className="text-xs font-semibold text-brand uppercase tracking-wider mb-1">Next reminder</p>
              <p className="text-base font-semibold text-on-surface">{formatLagos(next.send_at)}</p>
              <p className="text-sm text-on-surface-variant">
                {next.status === 'sending'
                  ? 'Sending now…'
                  : data.audience_count > 0
                    ? `Would go to ${guests(data.audience_count)} who haven't RSVP'd yet.`
                    : "Everyone with a phone number has RSVP'd, so nobody needs a reminder right now."}
              </p>
            </>
          ) : (
            <p className="text-sm text-on-surface-variant">
              {scheduled.length > 0
                ? 'All reminders are switched off, so guests won’t be reminded.'
                : 'No reminders are scheduled. Add one below.'}
            </p>
          )}
        </div>

        {noChannel && (
          <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-2xl p-3 mb-5" role="alert">
            WhatsApp and SMS sending aren&apos;t set up yet, so reminders will be skipped until they are.
          </p>
        )}

        {actionError && <p className="text-sm text-red-600 mb-4" role="alert">{actionError}</p>}

        <ul className="divide-y divide-outline-variant/15">
          {scheduled.map((reminder) => (
            <li key={reminder.id} className="py-4">
              {editingId === reminder.id ? (
                <ReminderForm
                  initial={reminder}
                  submitLabel="Save"
                  busy={busy === `update-${reminder.id}`}
                  onSubmit={async (values) => {
                    if (await update(reminder, values)) setEditingId(null);
                  }}
                  onCancel={() => setEditingId(null)}
                />
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className={`text-sm font-semibold ${reminder.enabled ? 'text-on-surface' : 'text-on-surface-variant line-through'}`}>
                      {whenLabel(reminder)}
                    </p>
                    <p className="text-xs text-on-surface-variant">
                      {reminder.enabled ? formatLagos(reminder.send_at) : 'Off'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="sr-only" htmlFor={`reminder-channel-${reminder.id}`}>Send by</label>
                    <select
                      id={`reminder-channel-${reminder.id}`}
                      value={reminder.channel}
                      disabled={reminder.status !== 'scheduled' || busy !== null}
                      onChange={(e) => update(reminder, { channel: e.target.value as SendChannel })}
                      className={`${input} py-1.5 text-xs`}
                    >
                      {(Object.keys(CHANNEL_LABELS) as SendChannel[]).map((channel) => (
                        <option key={channel} value={channel} disabled={!data.channels[channel]}>
                          {CHANNEL_LABELS[channel]}{data.channels[channel] ? '' : ' (not set up)'}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      role="switch"
                      aria-checked={reminder.enabled}
                      aria-label={`${whenLabel(reminder)}: ${reminder.enabled ? 'on' : 'off'}`}
                      disabled={reminder.status !== 'scheduled' || busy !== null}
                      onClick={() => update(reminder, { enabled: !reminder.enabled })}
                      className={`relative h-6 w-11 rounded-full transition-colors disabled:opacity-50 ${reminder.enabled ? 'bg-brand' : 'bg-outline-variant/40'}`}
                    >
                      <span
                        className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-all ${reminder.enabled ? 'left-[22px]' : 'left-0.5'}`}
                      />
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(reminder.id)}
                      disabled={reminder.status !== 'scheduled' || busy !== null}
                      className={smallButton}
                    >
                      Change
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete reminder ${whenLabel(reminder)}`}
                      disabled={reminder.status !== 'scheduled' || busy !== null}
                      onClick={() => {
                        if (confirm('Delete this reminder?')) {
                          run(`delete-${reminder.id}`, () => reminderService.remove(event.id, reminder.id), 'Could not delete the reminder.');
                        }
                      }}
                      className={smallButton}
                    >
                      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>

        <div className="mt-5 pt-5 border-t border-outline-variant/15">
          {adding ? (
            <ReminderForm
              submitLabel="Add reminder"
              busy={busy === 'create'}
              onSubmit={async (values) => {
                const ok = await run('create', () => reminderService.create(event.id, values), 'Could not add the reminder.');
                if (ok) setAdding(false);
              }}
              onCancel={() => setAdding(false)}
            />
          ) : canAdd ? (
            <button type="button" onClick={() => setAdding(true)} className={smallButton}>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
              Add a reminder
            </button>
          ) : (
            <p className="text-xs text-on-surface-variant">An event can have up to {data.max_reminders} reminders.</p>
          )}
        </div>
      </section>

      <section aria-labelledby="reminders-history-title" className={sectionCard}>
        <p id="reminders-history-title" className={`${sectionLabel} mb-1`}>History</p>
        <p className="text-sm text-on-surface-variant mb-5">Reminders that have gone out, and how many guests answered after.</p>
        {history.length === 0 ? (
          <p className="text-sm text-on-surface-variant">No reminders have gone out yet.</p>
        ) : (
          <ul className="divide-y divide-outline-variant/15">
            {history.map((reminder) => (
              <li key={reminder.id} className="flex items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-on-surface">{formatLagos(reminder.sent_at ?? reminder.send_at)}</p>
                  {reminder.status === 'sent' ? (
                    <p className="text-sm text-on-surface-variant">
                      Sent to {guests(reminder.sent_count)}
                      {reminder.rsvp_since !== null && `, ${reminder.rsvp_since} RSVP'd since`}
                      {reminder.failed_count > 0 && ` · ${reminder.failed_count} couldn't be reached`}
                    </p>
                  ) : (
                    <p className="text-sm text-on-surface-variant">Skipped. {reminder.skip_reason}</p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Remove from history"
                  disabled={busy !== null}
                  onClick={() => run(`delete-${reminder.id}`, () => reminderService.remove(event.id, reminder.id), 'Could not remove it.')}
                  className="text-on-surface-variant hover:text-red-600 disabled:opacity-50"
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">close</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
