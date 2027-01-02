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
import './bidden/guestpage.css';
import './bidden/sharing.css';
import './bidden/reminders.css';
import Select from '@/components/Select';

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
    if (data && typeof data === 'object') {  // a server error can be a page of HTML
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

const daysWord = (days: number) => (days === 0 ? 'On the day' : days === 1 ? 'day before' : 'days before');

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
      className="ba-rm-form"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit({ days_before: Number(days), send_time: time });
      }}
    >
      <label className="ba-rm-field">
        <span className="ba-gp-lbl">Days before</span>
        <input
          type="number"
          min={0}
          max={60}
          required
          value={days}
          onChange={(e) => setDays(e.target.value)}
          className="ba-in ba-rm-days-in"
        />
      </label>
      <label className="ba-rm-field">
        <span className="ba-gp-lbl">Time (Lagos)</span>
        <input type="time" required value={time} onChange={(e) => setTime(e.target.value)} className="ba-in ba-rm-time-in" />
      </label>
      <div className="ba-rm-form-acts">
        <button type="submit" disabled={busy} className="fx-pill ba-sh-btn">
          {busy ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="ba-sh-text-btn">Cancel</button>
        )}
      </div>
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
      <div className="ba-card ba-sh-sec">
        <p className="ba-sh-err" role="alert">{loadError}</p>
        <button type="button" onClick={load} className="ba-ghost ba-sh-copy">Try again</button>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="ba-card ba-sh-sec">
        <p className="ba-sh-note" role="status">Loading reminders…</p>
      </div>
    );
  }

  if (!data.available) {
    return (
      <section aria-labelledby="reminders-locked-title" className="ba-rm-locked">
        <div className="ba-rm-locked-copy">
          <p className="ba-kicker">Automatic reminders</p>
          <h2 id="reminders-locked-title" className="ba-rm-locked-h">
            Let bidden <em>chase replies</em> for you
          </h2>
          <p className="ba-rm-locked-sub">
            On every paid plan, guests who haven&apos;t answered get one WhatsApp or SMS reminder, 3 days before the
            event or the next morning still ahead. You can change the day and time, and you see how many guests RSVP after it.
          </p>
          <button type="button" onClick={onUpgrade} className="ba-rm-locked-btn">
            <span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
            Upgrade this event
          </button>
        </div>
        <ol className="ba-rm-locked-line" aria-hidden="true">
          <li><b>3</b><span>days before</span><i>“Can you make it? Tap to reply.”</i></li>
          <li className="is-day"><b>✓</b><span>the day</span><i>Replies are in.</i></li>
        </ol>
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
  const canAdd = scheduled.length < data.max_reminders;
  const reached = data.reminders_left === null ? data.audience_count : Math.min(data.audience_count, data.reminders_left);

  return (
    <div className="ba-rm">
      <section aria-labelledby="reminders-schedule-title" className="ba-card ba-sh-sec">
        <header className="ba-sh-hd">
          <p className="ba-kicker">Automatic reminders</p>
          <h2 id="reminders-schedule-title" className="ba-sh-h">
            The <em>schedule</em>
          </h2>
          <p className="ba-sh-sub">
            Sent to guests who haven&apos;t RSVP&apos;d. Guests who never opened the invite are asked to open it; the
            rest are asked to RSVP. Each guest gets one reminder.
          </p>
        </header>

        <div className={`ba-rm-next${next ? '' : ' is-idle'}`} role="status">
          {next ? (
            <>
              <p className="ba-rm-next-k">Next reminder</p>
              <p className="ba-rm-next-when">{formatLagos(next.send_at)}</p>
              <p className="ba-rm-next-sub">
                {next.status === 'sending'
                  ? 'Sending now…'
                  : data.audience_count === 0
                    ? "Everyone with a phone number has RSVP'd or been reminded, so nobody needs a reminder right now."
                    : reached === 0
                      ? "This plan's reminders are used up, so this one won't go out."
                      : `Would go to ${guests(reached)} who ${reached === 1 ? "hasn't" : "haven't"} RSVP'd yet.${
                        reached < data.audience_count ? ` Your plan covers ${reached} of the ${data.audience_count} waiting.` : ''}`}
              </p>
            </>
          ) : (
            <p className="ba-rm-next-sub">
              {scheduled.length > 0
                ? 'The reminder is switched off, so guests won’t be reminded.'
                : 'No reminder is scheduled. Add one below.'}
            </p>
          )}
        </div>

        {noChannel && (
          <p className="ba-rm-warn" role="alert">
            <span className="material-symbols-outlined" aria-hidden="true">warning</span>
            WhatsApp and SMS sending aren&apos;t set up yet, so reminders will be skipped until they are.
          </p>
        )}

        {actionError && <p className="ba-sh-err" role="alert">{actionError}</p>}

        {scheduled.length > 0 && (
          <ul className="ba-rm-list">
            {scheduled.map((reminder) => {
              const locked = reminder.status !== 'scheduled' || busy !== null;
              return (
                <li key={reminder.id} className={`ba-rm-item${reminder.enabled ? '' : ' is-off'}`}>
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
                    <>
                      <span className="ba-rm-badge" aria-hidden="true">
                        {reminder.days_before === 0 ? <b className="is-word">Day</b> : <b>{reminder.days_before}</b>}
                        <span>{reminder.days_before === 0 ? 'of event' : daysWord(reminder.days_before)}</span>
                      </span>
                      <div className="ba-rm-info">
                        <p className="ba-rm-when">{whenLabel(reminder)}</p>
                        <p className="ba-rm-date">{reminder.enabled ? formatLagos(reminder.send_at) : 'Off'}</p>
                      </div>
                      <div className="ba-rm-ctrls">
                        <label className="sr-only" htmlFor={`reminder-channel-${reminder.id}`}>Send by</label>
                        <Select
                          id={`reminder-channel-${reminder.id}`}
                          value={reminder.channel}
                          disabled={locked}
                          onChange={(v) => update(reminder, { channel: v as SendChannel })}
                          options={(Object.keys(CHANNEL_LABELS) as SendChannel[]).map((channel) => ({
                            value: channel,
                            label: CHANNEL_LABELS[channel],
                            hint: data.channels[channel] ? undefined : 'Not set up',
                            disabled: !data.channels[channel],
                          }))}
                          className="ba-in ba-rm-select"
                        />
                        <button
                          type="button"
                          role="switch"
                          aria-checked={reminder.enabled}
                          aria-label={`${whenLabel(reminder)}: ${reminder.enabled ? 'on' : 'off'}`}
                          disabled={locked}
                          onClick={() => update(reminder, { enabled: !reminder.enabled })}
                          className="ba-rm-switch"
                        />
                        <button
                          type="button"
                          onClick={() => setEditingId(reminder.id)}
                          disabled={locked}
                          className="ba-icon-btn"
                          aria-label={`Change reminder ${whenLabel(reminder)}`}
                          title="Change"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                        </button>
                        <button
                          type="button"
                          aria-label={`Delete reminder ${whenLabel(reminder)}`}
                          title="Delete"
                          disabled={locked}
                          onClick={() => {
                            if (confirm('Delete this reminder?')) {
                              run(`delete-${reminder.id}`, () => reminderService.remove(event.id, reminder.id), 'Could not delete the reminder.');
                            }
                          }}
                          className="ba-icon-btn ba-sh-del"
                        >
                          <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                        </button>
                      </div>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div className="ba-rm-add">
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
            <button type="button" onClick={() => setAdding(true)} className="ba-ghost">
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              Add a reminder
            </button>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="reminders-history-title" className="ba-card ba-sh-sec">
        <header className="ba-sh-hd">
          <p className="ba-kicker">What happened</p>
          <h2 id="reminders-history-title" className="ba-sh-h">
            <em>History</em>
          </h2>
          <p className="ba-sh-sub">Reminders that have gone out, and how many guests answered after.</p>
        </header>
        {history.length === 0 ? (
          <p className="ba-sh-empty">
            <span className="material-symbols-outlined" aria-hidden="true">schedule_send</span>
            No reminders have gone out yet.
          </p>
        ) : (
          <ul className="ba-rm-hist">
            {history.map((reminder) => (
              <li key={reminder.id} className={`ba-rm-hist-item${reminder.status === 'sent' ? '' : ' is-skipped'}`}>
                <span className="ba-rm-hist-dot" aria-hidden="true" />
                <div className="ba-rm-hist-body">
                  <p className="ba-rm-hist-when">{formatLagos(reminder.sent_at ?? reminder.send_at)}</p>
                  {reminder.status === 'sent' ? (
                    <p className="ba-rm-hist-sub">
                      Sent to {guests(reminder.sent_count)}
                      {reminder.failed_count > 0 && ` · ${reminder.failed_count} couldn't be reached`}
                    </p>
                  ) : (
                    <p className="ba-rm-hist-sub">Skipped. {reminder.skip_reason}</p>
                  )}
                  {reminder.status === 'sent' && reminder.rsvp_since !== null && (
                    <p className="ba-rm-hist-gain">+{reminder.rsvp_since} RSVP&apos;d since</p>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Remove from history"
                  disabled={busy !== null}
                  onClick={() => run(`delete-${reminder.id}`, () => reminderService.remove(event.id, reminder.id), 'Could not remove it.')}
                  className="ba-rm-hist-x"
                >
                  <span className="material-symbols-outlined" aria-hidden="true">close</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
