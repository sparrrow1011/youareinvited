'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  authService,
  formatNaira,
  plannerService,
  resolveMediaUrl,
  ROLE_LABELS,
  type AuthUser,
  type PlannerBoard,
  type PlannerBoardEvent,
  type PlannerClient,
  type PlannerClientInput,
  type PlannerPass,
} from '@/lib/api';
import OrganizerWorkspaceHeader from '@/components/OrganizerWorkspaceHeader';
import OrganizerWorkspaceSidebar from '@/components/OrganizerWorkspaceSidebar';
import Wordmark from '@/components/bidden/Wordmark';

const NAV_LINKS = [
  { icon: 'dashboard', label: 'Dashboard', href: '/dashboard' },
  { icon: 'work', label: 'Planner', href: '/planner', active: true },
  { icon: 'leaderboard', label: 'Analytics', href: '/analytics' },
];

const DATE = new Intl.DateTimeFormat('en-NG', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const LONG_DATE = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'long', year: 'numeric' });

const CARD = 'bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-sm';
const LABEL = 'text-on-surface-variant text-xs font-semibold uppercase tracking-widest';
const INPUT = 'w-full rounded-xl border border-outline-variant/30 bg-white px-4 py-2.5 text-sm focus:border-brand focus:outline-none';

const errorText = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { detail?: string; name?: string[] } } })?.response?.data?.detail
  || (err as { response?: { data?: { name?: string[] } } })?.response?.data?.name?.[0]
  || fallback;

const whenText = (days: number) => (
  days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days < 0 ? `${-days} days ago` : `In ${days} days`
);

const eventTabHref = (eventId: string, tab: string) => (
  tab === 'home' ? `/events/${eventId}` : `/events/${eventId}?tab=${tab}`
);

// ── Pass ──────────────────────────────────────────────────────

function PassCard({ pass, onPay, paying }: { pass: PlannerPass; onPay: (code: string) => void; paying: string }) {
  const periodLabel = (days: number) => (days >= 365 ? 'year' : days >= 28 && days <= 31 ? 'month' : `${days} days`);

  return (
    <section className={`${CARD} p-6 lg:p-8`} aria-labelledby="planner-plan-title">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
        <div className="max-w-xl">
          <p className={`${LABEL} mb-2`}>Planner plan</p>
          {pass.active ? (
            <>
              <h2 id="planner-plan-title" className="font-headline text-2xl">
                {pass.plan?.name ?? 'Planner plan'}
                <span className="ml-2 align-middle text-xs font-semibold text-brand">Active</span>
              </h2>
              <p className="mt-2 text-sm text-on-surface-variant">
                Until {pass.until ? LONG_DATE.format(new Date(pass.until)) : ''}
                {pass.days_left !== null && ` (${pass.days_left} day${pass.days_left === 1 ? '' : 's'} left)`}.
                {' '}Covering {pass.covered_count} of {pass.event_limit} upcoming events.
              </p>
              <div
                className="mt-3 h-2 w-full max-w-md bg-surface-container rounded-full overflow-hidden"
                role="progressbar"
                aria-label="Events covered"
                aria-valuemin={0}
                aria-valuemax={pass.event_limit}
                aria-valuenow={pass.covered_count}
              >
                <div
                  className="h-full rounded-full bg-brand"
                  style={{ width: `${Math.min(pass.covered_count / Math.max(pass.event_limit, 1), 1) * 100}%` }}
                />
              </div>
            </>
          ) : (
            <>
              <h2 id="planner-plan-title" className="font-headline text-2xl">Run every client&apos;s event on one plan</h2>
              <p className="mt-2 text-sm text-on-surface-variant">
                Covers up to {pass.event_limit} upcoming events you create or run as planner: no watermark,
                no guest limit, automatic WhatsApp sending and reminders. Pay once; nothing renews by itself.
              </p>
            </>
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row lg:flex-col xl:flex-row">
          {pass.plans.map((plan) => (
            <div key={plan.code} className="rounded-2xl border border-outline-variant/20 bg-white/80 p-4 min-w-[200px]">
              <p className="text-sm font-semibold">{plan.name}</p>
              <p className="mt-1 font-headline text-xl">
                {formatNaira(plan.price_kobo)}
                <span className="text-xs font-body text-on-surface-variant"> / {periodLabel(plan.days)}</span>
              </p>
              <button
                type="button"
                onClick={() => onPay(plan.code)}
                disabled={!pass.payments_enabled || Boolean(paying)}
                className="mt-3 w-full rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dim disabled:opacity-50"
              >
                {paying === plan.code ? 'Opening Paystack…' : pass.active ? `Add ${plan.days} days` : 'Get this plan'}
              </button>
            </div>
          ))}
        </div>
      </div>
      {!pass.payments_enabled && (
        <p className="mt-4 text-xs text-on-surface-variant">Payments are not available right now.</p>
      )}
    </section>
  );
}

// ── Events board ──────────────────────────────────────────────

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-widest text-on-surface-variant">{label}</p>
      <p className="text-sm font-semibold text-on-surface">{value}</p>
    </div>
  );
}

function EventRow({
  event, clients, pass, onChange,
}: {
  event: PlannerBoardEvent;
  clients: PlannerClient[];
  pass: PlannerPass;
  onChange: (eventId: string, data: { client?: string | null; covered?: boolean }) => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const change = async (data: { client?: string | null; covered?: boolean }) => {
    setBusy(true);
    try {
      await onChange(event.id, data);
    } finally {
      setBusy(false);
    }
  };
  const past = event.days_to_go < 0;
  const roomLeft = pass.active && pass.covered_count < pass.event_limit;
  const pct = event.progress.total ? Math.round((event.progress.done / event.progress.total) * 100) : 0;

  return (
    <li className={`${CARD} p-5 lg:p-6`}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={`/events/${event.id}`} className="font-headline text-xl hover:text-brand truncate">
              {event.name}
            </Link>
            {event.role && event.role !== 'owner' && (
              <span className="rounded-full bg-surface-container px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-on-surface-variant">
                {ROLE_LABELS[event.role]}
              </span>
            )}
            {event.covered && (
              <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-widest text-brand">
                On your plan
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-on-surface-variant">
            {DATE.format(new Date(`${event.date}T00:00:00`))} · {whenText(event.days_to_go)}
            {event.venue_name && ` · ${event.venue_name}`}
            {event.celebration && ` · ${event.celebration.name}`}
          </p>
          <p className="mt-1 text-xs text-on-surface-variant">Plan: {event.plan.tier_name}</p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs text-on-surface-variant">
            <span className="sr-only">Client for {event.name}</span>
            <select
              value={event.client?.id ?? ''}
              onChange={(e) => change({ client: e.target.value || null })}
              disabled={busy}
              className="rounded-full border border-outline-variant/30 bg-white px-3 py-2 text-xs"
            >
              <option value="">No client</option>
              {clients.map((client) => (
                <option key={client.id} value={client.id}>{client.name}</option>
              ))}
            </select>
          </label>
          {event.can_cover && !past && (event.covered || pass.active) && (
            <button
              type="button"
              onClick={() => change({ covered: !event.covered })}
              disabled={busy || (!event.covered && !roomLeft)}
              title={!event.covered && !roomLeft ? `Your plan covers ${pass.event_limit} upcoming events at a time.` : undefined}
              className={`rounded-full px-4 py-2 text-xs font-semibold transition-colors disabled:opacity-50 ${
                event.covered
                  ? 'border border-outline-variant/30 text-on-surface-variant hover:text-on-surface'
                  : 'bg-brand text-white hover:bg-brand-dim'
              }`}
            >
              {event.covered ? 'Remove from plan' : 'Use plan'}
            </button>
          )}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-4 sm:grid-cols-6">
        <Stat label="Guests" value={event.guests.toLocaleString()} />
        <Stat label="Sent" value={event.sent.toLocaleString()} />
        <Stat label="Replied" value={event.replied.toLocaleString()} />
        <Stat label="Coming" value={event.attending.toLocaleString()} />
        <Stat label="Arrived" value={event.arrived.toLocaleString()} />
        <Stat label="Collected" value={formatNaira(event.collected_kobo)} />
      </div>

      {!past && (
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="h-1.5 w-32 rounded-full bg-surface-container overflow-hidden" aria-hidden="true">
              <div className="h-full bg-brand" style={{ width: `${pct}%` }} />
            </div>
            <span className="text-xs text-on-surface-variant">
              {event.progress.done} of {event.progress.total} steps done
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-xs">
            {event.failed_messages > 0 && (
              <Link href={eventTabHref(event.id, 'guests')} className="font-semibold text-error">
                {event.failed_messages} message{event.failed_messages === 1 ? '' : 's'} failed
              </Link>
            )}
            {event.next_step && (
              <Link href={eventTabHref(event.id, event.next_step.tab)} className="font-semibold text-brand">
                Next: {event.next_step.title} →
              </Link>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

// ── Clients ───────────────────────────────────────────────────

const EMPTY_CLIENT: PlannerClientInput = { name: '', phone: '', email: '', notes: '' };

function ClientForm({
  initial, submitLabel, onSubmit, onCancel,
}: {
  initial: PlannerClientInput;
  submitLabel: string;
  onSubmit: (data: PlannerClientInput) => Promise<void>;
  onCancel?: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (key: keyof PlannerClientInput) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((current) => ({ ...current, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError('');
    try {
      await onSubmit(form);
      if (!onCancel) setForm(EMPTY_CLIENT);
    } catch (err) {
      setError(errorText(err, 'Could not save the client.'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-semibold text-on-surface-variant">
        Name
        <input className={`${INPUT} mt-1`} value={form.name} onChange={set('name')} required maxLength={120} />
      </label>
      <label className="text-xs font-semibold text-on-surface-variant">
        Phone
        <input className={`${INPUT} mt-1`} value={form.phone} onChange={set('phone')} maxLength={20} inputMode="tel" />
      </label>
      <label className="text-xs font-semibold text-on-surface-variant">
        Email
        <input className={`${INPUT} mt-1`} value={form.email} onChange={set('email')} type="email" />
      </label>
      <label className="text-xs font-semibold text-on-surface-variant sm:row-span-2">
        Notes
        <textarea className={`${INPUT} mt-1 min-h-[88px]`} value={form.notes} onChange={set('notes')} maxLength={2000} />
      </label>
      <div className="flex items-end gap-3">
        <button
          type="submit"
          disabled={saving}
          className="rounded-full bg-brand px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-dim disabled:opacity-50"
        >
          {saving ? 'Saving…' : submitLabel}
        </button>
        {onCancel && (
          <button type="button" onClick={onCancel} className="text-sm text-on-surface-variant hover:text-on-surface">
            Cancel
          </button>
        )}
      </div>
      {error && <p className="text-sm text-error sm:col-span-2" role="alert">{error}</p>}
    </form>
  );
}

function ClientsPanel({
  clients, onCreate, onUpdate, onDelete,
}: {
  clients: PlannerClient[];
  onCreate: (data: PlannerClientInput) => Promise<void>;
  onUpdate: (id: string, data: PlannerClientInput) => Promise<void>;
  onDelete: (client: PlannerClient) => Promise<void>;
}) {
  const [editing, setEditing] = useState('');

  return (
    <div className="space-y-6">
      <section className={`${CARD} p-6`}>
        <h2 className="font-headline text-xl mb-4">Add a client</h2>
        <ClientForm initial={EMPTY_CLIENT} submitLabel="Add client" onSubmit={onCreate} />
      </section>

      {clients.length === 0 ? (
        <p className="text-sm text-on-surface-variant">
          No clients yet. Add the people you plan for, then pick them on each event.
        </p>
      ) : (
        <ul className="space-y-4">
          {clients.map((client) => (
            <li key={client.id} className={`${CARD} p-6`}>
              {editing === client.id ? (
                <ClientForm
                  initial={{ name: client.name, phone: client.phone, email: client.email, notes: client.notes }}
                  submitLabel="Save"
                  onSubmit={async (data) => {
                    await onUpdate(client.id, data);
                    setEditing('');
                  }}
                  onCancel={() => setEditing('')}
                />
              ) : (
                <div className="flex flex-col gap-4 sm:flex-row sm:justify-between">
                  <div className="min-w-0">
                    <h3 className="font-headline text-lg">{client.name}</h3>
                    <p className="text-sm text-on-surface-variant">
                      {[client.phone, client.email].filter(Boolean).join(' · ') || 'No contact details'}
                    </p>
                    {client.notes && <p className="mt-2 text-sm whitespace-pre-line">{client.notes}</p>}
                    <div className="mt-3 flex flex-wrap gap-2">
                      {client.events.length === 0 ? (
                        <span className="text-xs text-on-surface-variant">No events yet</span>
                      ) : client.events.map((event) => (
                        <Link
                          key={event.id}
                          href={`/events/${event.id}`}
                          className="rounded-full bg-surface-container px-3 py-1 text-xs hover:text-brand"
                        >
                          {event.name} · {DATE.format(new Date(`${event.date}T00:00:00`))}
                        </Link>
                      ))}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-start gap-3 text-sm">
                    <button type="button" onClick={() => setEditing(client.id)} className="text-brand font-semibold">
                      Edit
                    </button>
                    <button type="button" onClick={() => onDelete(client)} className="text-on-surface-variant hover:text-error">
                      Delete
                    </button>
                  </div>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────

function PlannerWorkspace() {
  const router = useRouter();
  const params = useSearchParams();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [board, setBoard] = useState<PlannerBoard | null>(null);
  const [clients, setClients] = useState<PlannerClient[]>([]);
  const [tab, setTab] = useState<'events' | 'clients'>(params.get('tab') === 'clients' ? 'clients' : 'events');
  const [showPast, setShowPast] = useState(false);
  const [loading, setLoading] = useState(true);
  const [paying, setPaying] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const [nextBoard, nextClients] = await Promise.all([plannerService.getBoard(), plannerService.listClients()]);
    setBoard(nextBoard);
    setClients(nextClients);
  }, []);

  useEffect(() => {
    authService.me().then(setUser).catch(() => router.push('/login?next=/planner'));
    const reference = params.get('reference');
    const start = reference
      ? plannerService.verify(reference).then((result) => {
        setNotice(result.payment.status === 'success'
          ? 'Payment received. Your planner plan is active.'
          : 'We are still confirming your payment. Refresh in a minute.');
        router.replace('/planner');
      }).catch(() => setError('Could not confirm the payment yet. Refresh in a minute.'))
      : Promise.resolve();
    if (params.get('payment') === 'cancelled') setNotice('Payment cancelled. Nothing was charged.');
    start
      .then(load)
      .catch(() => setError('Could not load your workspace.'))
      .finally(() => setLoading(false));
    // Only on first load: the reference is cleared from the URL afterwards.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pay = async (code: string) => {
    setPaying(code);
    setError('');
    try {
      const { authorization_url } = await plannerService.checkout(code);
      window.location.href = authorization_url;
    } catch (err) {
      setError(errorText(err, 'Could not start the payment.'));
      setPaying('');
    }
  };

  const changeEvent = async (eventId: string, data: { client?: string | null; covered?: boolean }) => {
    setError('');
    try {
      const updated = await plannerService.updateEvent(eventId, data);
      setBoard((current) => current && {
        ...current,
        upcoming: current.upcoming.map((e) => (e.id === eventId ? updated : e)),
        past: current.past.map((e) => (e.id === eventId ? updated : e)),
      });
      if ('covered' in data || 'client' in data) {
        // Counts on the plan card and client lists change too.
        const [pass, nextClients] = await Promise.all([plannerService.getPass(), plannerService.listClients()]);
        setBoard((current) => current && { ...current, planner: pass });
        setClients(nextClients);
      }
    } catch (err) {
      setError(errorText(err, 'Could not update the event.'));
    }
  };

  const createClient = async (data: PlannerClientInput) => {
    const created = await plannerService.createClient(data);
    setClients((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name)));
  };
  const updateClient = async (id: string, data: PlannerClientInput) => {
    const updated = await plannerService.updateClient(id, data);
    setClients((current) => current.map((c) => (c.id === id ? updated : c)));
    load().catch(() => undefined);
  };
  const deleteClient = async (client: PlannerClient) => {
    if (!confirm(`Delete ${client.name}? Their events stay; they just won't be labelled.`)) return;
    await plannerService.deleteClient(client.id);
    setClients((current) => current.filter((c) => c.id !== client.id));
    load().catch(() => undefined);
  };

  const handleLogout = async () => {
    await authService.logout();
    router.push('/login');
  };

  const displayName = user?.display_name || 'Organizer';
  const brandName = user?.brand_name?.trim() || '';
  const pass = board?.planner;

  return (
    <div className="bg-lp-background font-body text-on-surface min-h-screen">
      <OrganizerWorkspaceSidebar
        identityName={brandName || displayName}
        identityMeta={pass?.active ? 'Planner plan' : 'Planner workspace'}
        avatarInitial={user?.avatar_initial || displayName.charAt(0).toUpperCase()}
        brandLogoUrl={resolveMediaUrl(user?.brand_logo_url)}
        navLinks={NAV_LINKS}
        primaryAction={(
          <button
            onClick={() => router.push('/events/new')}
            className="w-full bg-brand text-white py-3 rounded-full font-medium shadow-lg shadow-brand/20 text-sm"
          >
            + New Event
          </button>
        )}
        secondaryActions={[
          { icon: 'settings', label: 'Settings', href: '/settings' },
          { icon: 'help', label: 'Support', href: '/support' },
          { icon: 'logout', label: 'Log out', onClick: handleLogout },
        ]}
      />

      <main className="ml-0 lg:ml-64 min-h-screen relative z-10">
        <OrganizerWorkspaceHeader navLinks={NAV_LINKS}>
          <div className="px-4 sm:px-6 lg:px-12 py-4 lg:h-20 flex items-center justify-between">
            <Link href="/" className="lg:hidden inline-flex text-on-lp-background" aria-label="bidden, home">
              <Wordmark clipId="bwm-planner" className="h-5 w-auto" />
            </Link>
            <h1 className="hidden lg:block font-headline text-2xl">Planner workspace</h1>
          </div>
        </OrganizerWorkspaceHeader>

        <div className="px-4 sm:px-6 lg:px-12 py-8 space-y-8 max-w-6xl">
          <h1 className="lg:hidden font-headline text-3xl">Planner workspace</h1>
          {notice && (
            <p className="rounded-2xl bg-brand/10 px-4 py-3 text-sm text-brand" role="status">{notice}</p>
          )}
          {error && (
            <p className="rounded-2xl bg-error/10 px-4 py-3 text-sm text-error" role="alert">{error}</p>
          )}

          {loading || !board || !pass ? (
            <div className={`${CARD} h-40 animate-pulse`} aria-label="Loading" />
          ) : (
            <>
              <PassCard pass={pass} onPay={pay} paying={paying} />

              <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                {[
                  ['Upcoming events', board.totals.upcoming.toLocaleString()],
                  ['In the next 30 days', board.totals.this_month.toLocaleString()],
                  ['Guests (upcoming)', board.totals.guests.toLocaleString()],
                  ['Collected in the app', formatNaira(board.totals.collected_kobo)],
                ].map(([label, value]) => (
                  <div key={label} className={`${CARD} p-5`}>
                    <p className={LABEL}>{label}</p>
                    <p className="mt-2 font-headline text-2xl">{value}</p>
                  </div>
                ))}
              </div>

              <div role="tablist" aria-label="Workspace" className="flex gap-2">
                {(['events', 'clients'] as const).map((key) => (
                  <button
                    key={key}
                    role="tab"
                    aria-selected={tab === key}
                    onClick={() => setTab(key)}
                    className={`rounded-full px-5 py-2 text-sm font-semibold ${
                      tab === key ? 'bg-brand text-white' : 'bg-white/70 text-on-surface-variant'
                    }`}
                  >
                    {key === 'events' ? 'Events' : `Clients (${clients.length})`}
                  </button>
                ))}
              </div>

              {tab === 'events' ? (
                <div className="space-y-6">
                  {board.upcoming.length === 0 ? (
                    <p className="text-sm text-on-surface-variant">
                      No upcoming events. Create one, or ask a client to add you as planner from their event&apos;s Team tab.
                    </p>
                  ) : (
                    <ul className="space-y-4">
                      {board.upcoming.map((event) => (
                        <EventRow key={event.id} event={event} clients={clients} pass={pass} onChange={changeEvent} />
                      ))}
                    </ul>
                  )}
                  {board.past.length > 0 && (
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowPast((v) => !v)}
                        className="text-sm font-semibold text-on-surface-variant hover:text-on-surface"
                        aria-expanded={showPast}
                      >
                        {showPast ? 'Hide' : 'Show'} past events ({board.past.length})
                      </button>
                      {showPast && (
                        <ul className="mt-4 space-y-4">
                          {board.past.map((event) => (
                            <EventRow key={event.id} event={event} clients={clients} pass={pass} onChange={changeEvent} />
                          ))}
                        </ul>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <ClientsPanel clients={clients} onCreate={createClient} onUpdate={updateClient} onDelete={deleteClient} />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
}

export default function PlannerPage() {
  return (
    <Suspense fallback={null}>
      <PlannerWorkspace />
    </Suspense>
  );
}
