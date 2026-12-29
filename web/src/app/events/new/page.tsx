'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { eventService, authService, celebrationService, AuthUser, OCCASIONS, type Occasion } from '@/lib/api';
import VerificationBanner from '@/components/VerificationBanner';
import Wordmark from '@/components/bidden/Wordmark';

const Aurora = () => (
  <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
    <div className="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full bg-brand-container/40 blur-[120px]" />
    <div className="absolute top-1/3 -right-32 w-[500px] h-[500px] rounded-full bg-tertiary-container/30 blur-[100px]" />
    <div className="absolute -bottom-32 left-1/3 w-[480px] h-[480px] rounded-full bg-secondary-container/35 blur-[110px]" />
  </div>
);

const NAME_PLACEHOLDER: Partial<Record<Occasion | '', string>> = {
  trad: 'Adaeze & Tunde',
  birthday: "Tolu's 30th",
  owambe: "Mama Ronke's 60th",
  naming: 'Baby Adewale',
  thanksgiving: 'The Okonkwo Family Thanksgiving',
  remembrance: 'Chief (Mrs) Abosede Adeleke',
};

export default function NewEventPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [name, setName] = useState('');
  const [date, setDate] = useState('');
  const [description, setDescription] = useState('');
  const [occasion, setOccasion] = useState<Occasion | ''>('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  // Opened from a celebration page (?celebration=<id>): the new event joins that celebration.
  const [celebration, setCelebration] = useState<{ id: string; name: string } | null>(null);

  useEffect(() => {
    authService.me().then(setUser).catch(() => {});
    const celebrationId = new URLSearchParams(window.location.search).get('celebration');
    if (celebrationId) {
      celebrationService.get(celebrationId)
        .then((found) => setCelebration({ id: found.id, name: found.name }))
        .catch(() => setCelebration(null));
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const event = await eventService.create({ name, date, description, ...(occasion ? { occasion } : {}) });
      if (celebration) {
        await celebrationService.addEvent(celebration.id, event.id);
        router.push(`/celebrations/${celebration.id}`);
        return;
      }
      router.push(`/events/${event.id}`);
    } catch {
      setError('Failed to create event. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-lp-background flex flex-col px-4 sm:px-6 py-8 sm:py-10">
      <Aurora />

      {user && !user.email_verified && <VerificationBanner />}

      <div className="flex-1 flex items-center justify-center">
        <div className="w-full max-w-sm">
          <div className="text-center mb-6 sm:mb-8">
            <span className="inline-flex text-on-lp-background" role="img" aria-label="bidden">
              <Wordmark clipId="bwm-new-event" className="h-8 w-auto" />
            </span>
          </div>

          <div className="bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-2xl p-6 sm:p-8">
            <div className="w-14 h-14 rounded-2xl bg-brand-container/40 flex items-center justify-center mx-auto mb-6">
              <span className="material-symbols-outlined text-brand text-3xl" style={{ fontVariationSettings: "'FILL' 1" }}>celebration</span>
            </div>

            <div className="text-center mb-6">
              <h1 className="font-headline text-2xl text-on-lp-background">Create event</h1>
              <p className="text-on-surface-variant text-sm mt-1">
                {celebration ? <>Part of <span className="font-semibold text-on-surface">{celebration.name}</span></> : 'Fill in the details below'}
              </p>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              <fieldset>
                <legend className="text-xs font-label font-semibold text-on-surface-variant uppercase tracking-wider mb-2 block">
                  What are you celebrating?
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  {OCCASIONS.map((item) => {
                    const chosen = occasion === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => setOccasion(chosen ? '' : item.id)}
                        aria-pressed={chosen}
                        className={`flex items-center gap-2 rounded-2xl border px-3 py-2.5 text-left text-xs font-semibold transition-all ${chosen ? 'border-brand bg-brand text-white' : 'border-outline-variant/30 bg-surface-container text-on-lp-background hover:border-brand/40'}`}
                      >
                        <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{item.icon}</span>
                        {item.label}
                      </button>
                    );
                  })}
                </div>
                <p className="mt-2 text-xs text-on-surface-variant">
                  {occasion && occasion !== 'other'
                    ? 'We’ll start you with a matching invitation design and message. You can change both later.'
                    : 'Optional. Picks a matching invitation design and message for you.'}
                </p>
              </fieldset>
              <div>
                <label htmlFor="new-event-name" className="text-xs font-label font-semibold text-on-surface-variant uppercase tracking-wider mb-2 block">
                  Event Name
                </label>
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
                  placeholder={NAME_PLACEHOLDER[occasion] ?? "Sarah & James Wedding"}
                  className="w-full h-11 rounded-2xl bg-surface-container border border-outline-variant/30 px-4 text-sm text-on-lp-background placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand/40 transition-all"
                />
              </div>
              <div>
                <label htmlFor="new-event-date" className="text-xs font-label font-semibold text-on-surface-variant uppercase tracking-wider mb-2 block">
                  Event Date
                </label>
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
                  className="w-full h-11 rounded-2xl bg-surface-container border border-outline-variant/30 px-4 text-sm text-on-lp-background focus:outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand/40 transition-all"
                />
              </div>
              <div>
                <label htmlFor="new-event-description" className="text-xs font-label font-semibold text-on-surface-variant uppercase tracking-wider mb-2 block">
                  Description <span className="normal-case font-normal">(optional)</span>
                </label>
                <textarea
                  id="new-event-description"
                  name="description"
                  autoComplete="off"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="A brief description of the event"
                  className="w-full rounded-2xl bg-surface-container border border-outline-variant/30 px-4 py-3 text-sm text-on-lp-background placeholder:text-on-surface-variant/50 focus:outline-none focus:ring-2 focus:ring-brand/40 focus:border-brand/40 transition-all resize-none"
                />
              </div>

              {error && (
                <div id="new-event-error" role="alert" className="flex items-start gap-2 bg-red-50 border border-red-200 rounded-2xl px-4 py-3">
                  <span className="material-symbols-outlined text-red-400 text-base mt-0.5 shrink-0" aria-hidden="true">warning</span>
                  <p className="text-sm text-red-700">{error}</p>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full h-12 rounded-full bg-brand text-white font-semibold text-sm hover:bg-brand/90 active:bg-brand/80 disabled:opacity-50 disabled:cursor-not-allowed transition-all flex items-center justify-center gap-2 mt-2"
              >
                {loading ? (
                  <>
                    <span className="w-4 h-4 rounded-full border-2 border-white border-t-transparent animate-spin" aria-hidden="true" />
                    Creating event…
                  </>
                ) : (
                  <>
                    <span className="material-symbols-outlined text-[18px]" style={{ fontVariationSettings: "'FILL' 1" }}>add_circle</span>
                    Create Event
                  </>
                )}
              </button>
            </form>

            <p className="text-center text-sm text-on-surface-variant mt-6">
              <button
                onClick={() => router.push('/dashboard')}
                className="text-brand font-semibold hover:underline"
              >
                ← Back to Dashboard
              </button>
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
