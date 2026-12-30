'use client';

import { useCallback, useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import { gateService, type Event, type EventGates, type Gate } from '@/lib/api';
import './bidden/guestpage.css';
import './bidden/sharing.css';

interface EventGatesSectionProps {
  event: Event;
  onUpgrade: () => void;
}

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
      <div className="ba-card ba-sh-sec ba-sh-gates-wrap">
        <p className="ba-sh-err" role="alert">{loadError}</p>
        <button type="button" onClick={load} className="ba-ghost ba-sh-copy">Try again</button>
      </div>
    );
  }
  if (!data) {
    return (
      <div className="ba-card ba-sh-sec ba-sh-gates-wrap">
        <p className="ba-sh-note" role="status">Loading gates…</p>
      </div>
    );
  }

  const { totals } = data;
  const canAddMore = data.gates.length < data.max_gates && (data.multiple_gates || data.gates.length === 0);
  const pct = totals.expected_people > 0 ? Math.min(100, Math.round((totals.arrived_people / totals.expected_people) * 100)) : 0;

  return (
    <div className="ba-sh-gates">
      <section aria-labelledby="gates-title" className="ba-card ba-sh-sec">
        <header className="ba-sh-hd">
          <p className="ba-kicker">Your venue</p>
          <h2 id="gates-title" className="ba-sh-h">
            The <em>gates</em>
          </h2>
          <p className="ba-sh-sub">
            Name each entrance. Ushers pick theirs when they open the gate page, and you see how many people came through each one.
          </p>
        </header>

        {actionError && <p className="ba-sh-err" role="alert">{actionError}</p>}

        {data.gates.length === 0 ? (
          <p className="ba-sh-empty">
            <span className="material-symbols-outlined" aria-hidden="true">door_front</span>
            One gate, no name needed. Add names if you have more than one entrance.
          </p>
        ) : (
          <ul className="ba-sh-gate-list">
            {data.gates.map((gate: Gate) => (
              <li key={gate.id} className="ba-sh-gate">
                {editing?.id === gate.id ? (
                  <form
                    className="ba-sh-gate-form"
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
                      className="ba-in"
                    />
                    <button type="submit" disabled={busy} className="fx-pill ba-sh-btn">Save</button>
                    <button type="button" onClick={() => setEditing(null)} className="ba-sh-text-btn">Cancel</button>
                  </form>
                ) : (
                  <>
                    <span className="ba-sh-gate-icon" aria-hidden="true">
                      <span className="material-symbols-outlined">door_front</span>
                    </span>
                    <span className="ba-sh-gate-name">{gate.name}</span>
                    <span className="ba-sh-gate-acts">
                      <button
                        type="button"
                        onClick={() => setEditing({ id: gate.id, name: gate.name })}
                        disabled={busy}
                        className="ba-icon-btn"
                        aria-label={`Rename ${gate.name}`}
                        title="Rename"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">edit</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete ${gate.name}`}
                        title="Delete"
                        disabled={busy}
                        onClick={() => {
                          if (confirm(`Delete ${gate.name}? People already checked in there are still counted.`)) {
                            run(() => gateService.remove(event.id, gate.id));
                          }
                        }}
                        className="ba-icon-btn ba-sh-del"
                      >
                        <span className="material-symbols-outlined" aria-hidden="true">delete</span>
                      </button>
                    </span>
                  </>
                )}
              </li>
            ))}
          </ul>
        )}

        {canAddMore ? (
          <form
            className="ba-sh-gate-form ba-sh-gate-add"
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
              className="ba-in"
            />
            <button type="submit" disabled={busy} className="ba-ghost">
              <span className="material-symbols-outlined" aria-hidden="true">add</span>
              Add gate
            </button>
          </form>
        ) : !data.multiple_gates ? (
          <div className="ba-sh-upsell">
            <p>Several gates, each with its own count, come with a paid plan.</p>
            <button type="button" onClick={onUpgrade} className="fx-pill ba-sh-btn">Upgrade this event</button>
          </div>
        ) : (
          <p className="ba-sh-note">An event can have up to {data.max_gates} gates.</p>
        )}
      </section>

      <section aria-labelledby="arrivals-title" className="ba-sh-arrivals">
        <div className="ba-sh-arr-top">
          <p id="arrivals-title" className="ba-kicker">Arrivals</p>
          <button type="button" onClick={load} className="ba-sh-refresh" aria-label="Refresh arrivals">
            <span className="material-symbols-outlined" aria-hidden="true">refresh</span>
          </button>
        </div>
        <p className="ba-sh-arr-num">
          {totals.arrived_people}
          <span> of {totals.expected_people} people</span>
        </p>
        <div className="ba-sh-arr-bar" role="progressbar" aria-label="People arrived" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
          <i style={{ width: `${pct}%` }} />
        </div>
        <p className="ba-sh-arr-sub">
          {totals.parties_arrived} of {totals.invitations} invitations have arrived.
        </p>
        {totals.parties_over > 0 && (
          <p className="ba-sh-arr-warn" role="alert">
            {totals.parties_over} invitation(s) let in more people than they admit. This can happen when two gates are offline at the
            same time. Look for “over by” in the guest list.
          </p>
        )}
        {totals.by_gate.length > 0 && (
          <div className="ba-sh-arr-group">
            <p className="ba-sh-arr-h">By gate</p>
            <ul className="ba-sh-arr-rows">
              {totals.by_gate.map((row) => (
                <li key={`${row.gate_id}-${row.name}`}>
                  <span>{row.name}</span>
                  <span className="ba-sh-arr-v">{row.people}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {totals.by_table.length > 0 && (
          <div className="ba-sh-arr-group">
            <p className="ba-sh-arr-h">By table</p>
            <ul className="ba-sh-arr-tables">
              {totals.by_table.map((row) => (
                <li key={row.table}>
                  <span>Table {row.table}</span>
                  <span className="ba-sh-arr-v">{row.arrived}/{row.expected}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
