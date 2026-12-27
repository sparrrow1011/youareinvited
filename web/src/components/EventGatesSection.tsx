'use client';

import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { gateService, type Event, type EventGates, type Gate } from '@/lib/api';

interface EventGatesSectionProps {
  event: Event;
  onUpgrade: () => void;
}

const sectionCard = 'bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-xl p-5 sm:p-6';
const sectionLabel = 'text-xs font-label font-semibold text-brand uppercase tracking-widest';
const smallButton =
  'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold border border-outline-variant/30 text-on-surface hover:border-brand/40 hover:text-brand transition-colors disabled:opacity-50';
const input =
  'rounded-xl border border-outline-variant/30 bg-white px-3 py-2 text-sm text-on-surface focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20';

const errorInfo = (error: unknown): { message: string; upgrade: boolean } => {
  if (isAxiosError(error)) {
    const data = error.response?.data as { detail?: string; code?: string } | undefined;
    return { message: data?.detail ?? 'Something went wrong. Try again.', upgrade: data?.code === 'upgrade_required' };
  }
  return { message: 'Something went wrong. Try again.', upgrade: false };
};

/** The venue's entrances, and how many people have come through each. */
export default function EventGatesSection({ event, onUpgrade }: EventGatesSectionProps) {
  const [data, setData] = useState<EventGates | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [newName, setNewName] = useState('');
  const [editing, setEditing] = useState<{ id: number; name: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await gateService.list(event.id));
      setLoadError(null);
    } catch (error) {
      setLoadError(errorInfo(error).message);
    }
  }, [event.id]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (action: () => Promise<EventGates>): Promise<boolean> => {
    setBusy(true);
    setActionError(null);
    try {
      setData(await action());
      return true;
    } catch (error) {
      const info = errorInfo(error);
      if (info.upgrade) onUpgrade();
      setActionError(info.message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (loadError) {
    return (
      <div className={sectionCard}>
        <p className="text-sm text-red-600" role="alert">{loadError}</p>
        <button type="button" onClick={load} className={`${smallButton} mt-3`}>Try again</button>
      </div>
    );
  }
  if (!data) {
    return <div className={sectionCard}><p className="text-sm text-on-surface-variant" role="status">Loading gates…</p></div>;
  }

  const { totals } = data;
  const canAddMore = data.gates.length < data.max_gates && (data.multiple_gates || data.gates.length === 0);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 lg:gap-8 mt-6 lg:mt-8">
      <section aria-labelledby="gates-title" className={sectionCard}>
        <p id="gates-title" className={`${sectionLabel} mb-1`}>Gates</p>
        <p className="text-sm text-on-surface-variant mb-5">
          Name the entrances at your venue. Each usher picks their gate when they open the gate page, and you see how many
          people came through each one. The gate page keeps working if the venue network drops.
        </p>

        {actionError && <p className="text-sm text-red-600 mb-3" role="alert">{actionError}</p>}

        {data.gates.length === 0 ? (
          <p className="text-sm text-on-surface-variant mb-4">One gate, no name needed. Add names if you have more than one entrance.</p>
        ) : (
          <ul className="divide-y divide-outline-variant/15 mb-4">
            {data.gates.map((gate: Gate) => (
              <li key={gate.id} className="py-3">
                {editing?.id === gate.id ? (
                  <form
                    className="flex flex-wrap gap-2"
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (await run(() => gateService.rename(event.id, gate.id, editing.name))) setEditing(null);
                    }}
                  >
                    <label className="sr-only" htmlFor={`gate-name-${gate.id}`}>Gate name</label>
                    <input
                      id={`gate-name-${gate.id}`}
                      value={editing.name}
                      maxLength={60}
                      onChange={(e) => setEditing({ id: gate.id, name: e.target.value })}
                      className={`${input} flex-1 min-w-0`}
                    />
                    <button type="submit" disabled={busy} className={smallButton}>Save</button>
                    <button type="button" onClick={() => setEditing(null)} className={smallButton}>Cancel</button>
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="flex items-center gap-2 text-sm font-semibold text-on-surface">
                      <span className="material-symbols-outlined text-[18px] text-brand" aria-hidden="true">door_front</span>
                      {gate.name}
                    </span>
                    <span className="flex gap-2">
                      <button type="button" onClick={() => setEditing({ id: gate.id, name: gate.name })} disabled={busy} className={smallButton}>
                        Rename
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${gate.name}`}
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`Delete ${gate.name}? People already checked in there are still counted.`)) {
                            run(() => gateService.remove(event.id, gate.id));
                          }
                        }}
                        className={smallButton}
                      >
                        <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
                      </button>
                    </span>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        {canAddMore ? (
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (await run(() => gateService.create(event.id, newName))) setNewName('');
            }}
          >
            <label className="sr-only" htmlFor="new-gate-name">New gate name</label>
            <input
              id="new-gate-name"
              value={newName}
              maxLength={60}
              required
              onChange={(e) => setNewName(e.target.value)}
              placeholder={data.gates.length === 0 ? 'e.g. Main gate' : 'e.g. VIP entrance'}
              className={`${input} flex-1 min-w-0`}
            />
            <button type="submit" disabled={busy} className={smallButton}>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">add</span>
              Add gate
            </button>
          </form>
        ) : !data.multiple_gates ? (
          <div className="rounded-2xl bg-brand/5 border border-brand/15 p-4">
            <p className="text-sm text-on-surface mb-3">Several gates, each with its own count, come with a paid plan.</p>
            <button type="button" onClick={onUpgrade} className="inline-flex items-center gap-2 rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white">
              Upgrade this event
            </button>
          </div>
        ) : (
          <p className="text-xs text-on-surface-variant">An event can have up to {data.max_gates} gates.</p>
        )}
      </section>

      <section aria-labelledby="arrivals-title" className={sectionCard}>
        <p id="arrivals-title" className={`${sectionLabel} mb-1`}>Arrivals</p>
        <p className="font-headline text-3xl text-on-lp-background tabular-nums">
          {totals.arrived_people} <span className="text-base text-on-surface-variant">of {totals.expected_people} people</span>
        </p>
        <p className="text-sm text-on-surface-variant mb-4">
          {totals.parties_arrived} of {totals.invitations} invitations have arrived.
        </p>
        {totals.parties_over > 0 && (
          <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-2xl p-3 mb-4" role="alert">
            {totals.parties_over} invitation(s) let in more people than they admit. This can happen when two gates are offline at the
            same time. Look for “over by” in the guest list.
          </p>
        )}
        {totals.by_gate.length > 0 && (
          <div className="mb-4">
            <p className="text-sm font-semibold text-on-surface mb-2">By gate</p>
            <ul className="space-y-1 text-sm">
              {totals.by_gate.map((row) => (
                <li key={`${row.gate_id}-${row.name}`} className="flex justify-between">
                  <span>{row.name}</span>
                  <span className="tabular-nums font-semibold">{row.people}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {totals.by_table.length > 0 && (
          <div>
            <p className="text-sm font-semibold text-on-surface mb-2">By table</p>
            <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-sm">
              {totals.by_table.map((row) => (
                <li key={row.table} className="flex justify-between rounded-xl bg-surface-container/60 px-3 py-2">
                  <span>Table {row.table}</span>
                  <span className="tabular-nums font-semibold">{row.arrived}/{row.expected}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        <button type="button" onClick={load} className={`${smallButton} mt-4`}>
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">refresh</span>
          Refresh
        </button>
      </section>
    </div>
  );
}
