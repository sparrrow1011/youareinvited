'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { isAxiosError } from 'axios';
import { eventService, type Event, type EventMeals } from '@/lib/api';
import './bidden/guestpage.css';
import './bidden/meals.css';

const MAX_DISHES = 20;
const FIRST_WAITING = 8;

type Row = { key: number; id?: string; name: string; description: string };

const people = (count: number) => `${count} ${count === 1 ? 'person' : 'people'}`;

function firstError(error: unknown, fallback: string): string {
  let data: unknown = isAxiosError(error) ? (error.response?.data as Record<string, unknown> | undefined)?.meal_menu : null;
  while (data && typeof data === 'object') data = Object.values(data).find((v) => v && (typeof v !== 'object' || Object.keys(v).length));
  return typeof data === 'string' ? data : fallback;
}

interface EventMealsSectionProps {
  event: Event;
  onSaved: (event: Event) => void;
}

/** Meals tab: the menu guests choose from, and the counts for the caterer. */
export default function EventMealsSection({ event, onSaved }: EventMealsSectionProps) {
  const nextKey = useRef(0);
  const row = useCallback((dish?: { id: string; name: string; description: string }): Row => (
    { key: nextKey.current++, name: '', description: '', ...dish }
  ), []);
  const [rows, setRows] = useState<Row[]>(() => (event.meal_menu?.length ? event.meal_menu.map(row) : [row()]));
  const [meals, setMeals] = useState<EventMeals | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');

  const load = useCallback(async () => {
    setLoadFailed(false);
    try {
      setMeals(await eventService.meals(event.id));
    } catch {
      setLoadFailed(true);
    }
  }, [event.id]);

  useEffect(() => { load(); }, [load]);

  const edit = (change: (rows: Row[]) => Row[]) => {
    setSaved(false);
    setRows(change);
  };
  const update = (key: number, patch: Partial<Row>) => edit((all) => all.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  const save = async () => {
    const dishes = rows
      .map(({ id, name, description }) => ({ id, name: name.trim(), description: description.trim() }))
      .filter((dish) => dish.name || dish.description);
    if (dishes.some((dish) => !dish.name)) {
      setError('Give every dish a name.');
      return;
    }
    setSaving(true);
    setSaved(false);
    setError('');
    try {
      // Fresh counts, so the warning covers guests who chose while this page was open.
      const latest = await eventService.meals(event.id);
      const kept = new Set(dishes.map((dish) => dish.id));
      const lost = latest.dishes.filter((dish) => dish.count > 0 && !kept.has(dish.id));
      if (lost.length && !window.confirm(
        `${lost.map((dish) => `${dish.name} (chosen for ${people(dish.count)})`).join(', ')} will come off the menu. `
        + 'Those guests will need to choose again on their invitation page. Continue?',
      )) return;
      const updated = await eventService.update(event.id, { meal_menu: dishes });
      onSaved(updated);
      setRows(updated.meal_menu?.length ? updated.meal_menu.map(row) : [row()]);
      setSaved(true);
      await load();
    } catch (err) {
      setError(firstError(err, 'Could not save the menu. Please try again.'));
    } finally {
      setSaving(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    setDownloadError('');
    try {
      const url = URL.createObjectURL(await eventService.mealsExport(event.id));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${event.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'event'}-meals.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setDownloadError('Could not download the meal list. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const hasMenu = Boolean(event.meal_menu?.length);
  const waitingPeople = meals?.waiting.reduce((sum, guest) => sum + guest.missing, 0) ?? 0;
  const waiting = showAll ? meals?.waiting : meals?.waiting.slice(0, FIRST_WAITING);

  return (
    <div className="ba-gp">
      {hasMenu && (
        <section className="ba-card ba-gp-sec" aria-labelledby="meals-counts">
          <div className="ba-gp-hd ba-ml-hd">
            <div>
              <p className="ba-kicker">For your caterer</p>
              <h2 id="meals-counts" className="ba-gp-h">What guests <em>chose</em></h2>
            </div>
            <button type="button" className="ba-ghost" onClick={download} disabled={downloading || !meals}>
              <span className="material-symbols-outlined" aria-hidden="true">download</span>
              {downloading ? 'Preparing…' : 'Download list'}
            </button>
          </div>
          {downloadError && <p className="ba-ml-err" role="alert">{downloadError}</p>}
          {!meals && (loadFailed ? (
            <p className="ba-ml-note" role="alert">
              Could not load the counts. <button type="button" className="ba-gp-text-btn" onClick={load}>Try again</button>
            </p>
          ) : <p className="ba-ml-note">Loading the counts…</p>)}
          {meals && (
            <>
              <ul className="ba-ml-counts">
                {meals.dishes.map((dish) => (
                  <li key={dish.id}><span>{dish.name}</span><b>{dish.count}</b></li>
                ))}
              </ul>
              <p className="ba-ml-note">
                {meals.people === 0
                  ? 'No one has said they are coming yet.'
                  : `${meals.chosen} of ${people(meals.people)} coming ${meals.chosen === 1 ? 'has' : 'have'} a meal.`}
                {meals.not_replied > 0 && ` ${meals.not_replied} ${meals.not_replied === 1 ? 'invitation has' : 'invitations have'} no reply yet.`}
              </p>

              {meals.waiting.length > 0 && (
                <div className="ba-ml-group">
                  <h3>Still to choose: {people(waitingPeople)}</h3>
                  <ul className="ba-ml-list">
                    {waiting?.map((guest) => (
                      <li key={guest.id}>
                        <span>
                          <b>{guest.name}</b>
                          {guest.table && ` · Table ${guest.table}`}
                          {guest.wrote && <small>Wrote: {guest.wrote}</small>}
                        </span>
                        <span>{guest.people > 1 ? `${guest.missing} of ${guest.people}` : ''}</span>
                      </li>
                    ))}
                  </ul>
                  {meals.waiting.length > FIRST_WAITING && (
                    <button type="button" className="ba-gp-text-btn" onClick={() => setShowAll((v) => !v)}>
                      {showAll ? 'Show fewer' : `Show all ${meals.waiting.length}`}
                    </button>
                  )}
                </div>
              )}

              {meals.allergies.length > 0 && (
                <div className="ba-ml-group">
                  <h3>Allergies guests shared</h3>
                  <ul className="ba-ml-list">
                    {meals.allergies.map((guest) => (
                      <li key={guest.id}>
                        <span>
                          <b>{guest.name}</b>
                          {guest.table && ` · Table ${guest.table}`}
                          <small>{guest.allergies}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p className="ba-ml-note">Health details stay here and are not in the download. Tell your caterer yourself.</p>
                </div>
              )}
            </>
          )}
        </section>
      )}

      <section className="ba-card ba-gp-sec" aria-labelledby="meals-menu">
        <div className="ba-gp-hd">
          <p className="ba-kicker">The menu</p>
          <h2 id="meals-menu" className="ba-gp-h">Dishes to <em>choose from</em></h2>
        </div>
        <p className="ba-ml-note">
          Guests who are coming choose one dish for each person in their party. With no dishes here, they can type a meal
          instead.
        </p>
        <ol className="ba-ml-dishes">
          {rows.map((dish, index) => (
            <li key={dish.key}>
              <input
                value={dish.name}
                maxLength={80}
                onChange={(e) => update(dish.key, { name: e.target.value })}
                placeholder="Dish, e.g. Jollof rice"
                aria-label={`Name of dish ${index + 1}`}
                className="ba-in ba-in-title"
              />
              <input
                value={dish.description}
                maxLength={160}
                onChange={(e) => update(dish.key, { description: e.target.value })}
                placeholder="Optional details, e.g. With grilled chicken"
                aria-label={`Details of dish ${index + 1}`}
                className="ba-in"
              />
              <button
                type="button"
                onClick={() => edit((all) => (all.length > 1 ? all.filter((r) => r.key !== dish.key) : [row()]))}
                className="ba-gp-remove"
                aria-label={`Remove ${dish.name || `dish ${index + 1}`}`}
                title="Remove"
              >
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </li>
          ))}
        </ol>
        {rows.length < MAX_DISHES && (
          <button type="button" onClick={() => edit((all) => [...all, row()])} className="ba-ghost ba-gp-add">
            <span className="material-symbols-outlined" aria-hidden="true">add</span>
            Add a dish
          </button>
        )}
      </section>

      <div className="ba-gp-save">
        <p role={error ? 'alert' : 'status'}>
          {error ? <span className="ba-ml-err">{error}</span>
            : saved ? 'Saved. Guests see the menu now.'
              : 'Guests see the menu once you save.'}
        </p>
        <button type="button" onClick={save} disabled={saving} className="fx-pill ba-ev-pill">
          {saving ? 'Saving…' : 'Save menu'}
        </button>
      </div>
    </div>
  );
}
