'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { eventService, authService, AuthUser } from '@/lib/api';
import VerificationBanner from '@/components/VerificationBanner';
import AppTopBar from '@/components/bidden/AppTopBar';
import '@/components/bidden/home.css';
import '@/components/bidden/guestpage.css';
import '@/components/bidden/newevent.css';

const NEXT_STEPS = [
  { icon: 'palette', label: 'Design', text: 'Upload your card or pick a theme.' },
  { icon: 'group_add', label: 'Guests', text: 'Add names one by one or import a CSV.' },
  { icon: 'send', label: 'Send', text: 'Share personal links on WhatsApp or SMS.' },
  { icon: 'qr_code_scanner', label: 'On the day', text: 'Ushers scan guests in at the gate.' },
];

const previewDate = (value: string) => {
  if (!value) return 'Pick a date';
  const d = new Date(`${value}T00:00:00`);
  return Number.isNaN(d.getTime())
    ? value
    : d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
};


export default function NewEventPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    authService.me().then(setUser).catch(() => {});
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const event = await eventService.create({ name, date, description });
      router.push(`/events/${event.id}`);
    } catch {
      setError('Failed to create event. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="ba-home min-h-screen">
      <AppTopBar user={user} />
      {user && !user.email_verified && <VerificationBanner />}

      <main className="ba-home-main ba-ne">
        <div className="ba-ne-form-col">
          <Link href="/dashboard" className="ba-ne-back">
            <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
            All events
          </Link>
          <p className="ba-kicker">New event</p>
          <h1 className="ba-title">Start <em>something.</em></h1>
          <p className="ba-ne-lead">Just the basics for now. You can change all of this later.</p>

          <form onSubmit={handleSubmit} className="ba-card ba-ne-form">
            <label htmlFor="new-event-name" className="ba-gp-lbl">Event name</label>
            <input
              id="new-event-name"
              name="event-name"
              type="text"
              autoComplete="off"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'new-event-error' : undefined}
              placeholder="Sarah & James Wedding"
              className="ba-in ba-ne-name"
            />

            <label htmlFor="new-event-date" className="ba-gp-lbl">Event date</label>
            <input
              id="new-event-date"
              name="event-date"
              type="date"
              autoComplete="off"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'new-event-error' : undefined}
              className="ba-in"
            />

            <label htmlFor="new-event-description" className="ba-gp-lbl">
              Description <span className="ba-ne-opt">(optional)</span>
            </label>
            <textarea
              id="new-event-description"
              name="description"
              autoComplete="off"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="A brief description of the event"
              className="ba-in ba-in-area"
            />

            {error && (
              <p id="new-event-error" role="alert" className="ba-ne-err">
                <span className="material-symbols-outlined" aria-hidden="true">warning</span>
                {error}
              </p>
            )}

            <button type="submit" disabled={loading} className="fx-pill ba-ne-submit">
              {loading ? (
                <>
                  <span className="ba-ne-spin" aria-hidden="true" />
                  Creating event…
                </>
              ) : (
                <>
                  Create event
                  <span className="material-symbols-outlined" aria-hidden="true">arrow_forward</span>
                </>
              )}
            </button>
          </form>
        </div>

        <aside className="ba-ne-side" aria-label="Preview and what happens next">
          <div className="ba-ne-card" aria-hidden="true">
            <p className="ba-ne-card-k">You&apos;re invited</p>
            <p className="ba-ne-card-name">{name.trim() || 'Your event'}</p>
            <p className="ba-ne-card-date">{previewDate(date)}</p>
            <span className="ba-ne-card-qr" />
          </div>

          <p className="ba-ne-side-k">What happens next</p>
          <ol className="ba-ne-steps">
            {NEXT_STEPS.map((step, i) => (
              <li key={step.label}>
                <span className="ba-ne-step-icon" aria-hidden="true">
                  <span className="material-symbols-outlined">{step.icon}</span>
                </span>
                <div>
                  <p className="ba-ne-step-title"><span>{String(i + 1).padStart(2, '0')}</span> {step.label}</p>
                  <p className="ba-ne-step-text">{step.text}</p>
                </div>
              </li>
            ))}
          </ol>
        </aside>
      </main>
    </div>
  );
}
