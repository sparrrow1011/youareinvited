'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { eventService, wishService, type Event, type HostGuestbook, type HostWish, type WishesMode } from '@/lib/api';
import './bidden/sharing.css';
import './bidden/photos.css';
import './bidden/wishes.css';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

/** Organizer Wishes tab: switch the guestbook on, and hide, show, delete or download what guests wrote. */
export default function EventWishesSection({ event, onEventChange }: {
  event: Event;
  onEventChange: (event: Event) => void;
}) {
  const [book, setBook] = useState<HostGuestbook | null>(null);
  const [waitingOnly, setWaitingOnly] = useState(false);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState('');
  const [savingMode, setSavingMode] = useState<WishesMode | ''>('');
  const [busyId, setBusyId] = useState('');
  const [loadingMore, setLoadingMore] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const latest = useRef(0);

  const mode = event.wishes_mode ?? 'off';
  const remembrance = event.occasion === 'remembrance';
  const word = remembrance ? 'tribute' : 'wish';
  const words = remembrance ? 'tributes' : 'wishes';

  const load = useCallback(async (waiting: boolean) => {
    const turn = ++latest.current;
    setFailed(false);
    try {
      const data = await wishService.listForHost(event.id, { waiting });
      if (turn === latest.current) setBook(data);
    } catch {
      if (turn === latest.current) setFailed(true);
    }
  }, [event.id]);

  // What counts as showing depends on the setting, so a change loads the list again.
  useEffect(() => { load(waitingOnly && mode === 'review'); }, [load, waitingOnly, mode]);

  const changeMode = async (next: WishesMode) => {
    if (next === mode) return;
    setSavingMode(next);
    setError('');
    try {
      const updated = await eventService.update(event.id, { wishes_mode: next });
      if (next !== 'review') setWaitingOnly(false);
      onEventChange(updated);
    } catch {
      setError('Could not change the guestbook. Please try again.');
    } finally {
      setSavingMode('');
    }
  };

  const setState = async (wish: HostWish, state: 'shown' | 'hidden') => {
    setBusyId(wish.id);
    setError('');
    try {
      const updated = await wishService.setState(event.id, wish.id, state);
      setBook((b) => b && {
        ...b,
        waiting: b.waiting - (mode === 'review' && wish.state === 'new' ? 1 : 0),
        results: b.results.map((w) => (w.id === wish.id ? updated : w)),
      });
    } catch {
      setError('Could not change that. Please try again.');
    } finally {
      setBusyId('');
    }
  };

  const remove = async (wish: HostWish) => {
    if (!window.confirm(`Delete the message from ${wish.name}? This can't be undone.`)) return;
    setBusyId(wish.id);
    setError('');
    try {
      await wishService.remove(event.id, wish.id);
      setBook((b) => b && {
        ...b,
        count: b.count - 1,
        waiting: b.waiting - (mode === 'review' && wish.state === 'new' ? 1 : 0),
        results: b.results.filter((w) => w.id !== wish.id),
      });
    } catch {
      setError('Could not delete that. Please try again.');
    } finally {
      setBusyId('');
    }
  };

  const more = async () => {
    if (!book?.older) return;
    const turn = latest.current;
    setLoadingMore(true);
    setError('');
    try {
      const next = await wishService.listForHost(event.id, { before: book.older, waiting: waitingOnly });
      if (turn === latest.current) setBook((b) => b && { ...b, results: [...b.results, ...next.results], older: next.older });
    } catch {
      setError(`Could not load more ${words}. Please try again.`);
    } finally {
      setLoadingMore(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    setError('');
    try {
      const url = URL.createObjectURL(await wishService.exportCsv(event.id));
      const link = document.createElement('a');
      link.href = url;
      link.download = `${event.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'event'}-${words}.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setError('Could not download the list. Please try again.');
    } finally {
      setDownloading(false);
    }
  };

  const choices: { mode: WishesMode; title: string; text: string }[] = [
    { mode: 'open', title: 'On', text: `New ${words} show right away. You can hide any of them.` },
    { mode: 'review', title: 'On, I check first', text: 'Nothing shows until you say so.' },
    { mode: 'off', title: 'Off', text: 'Guests don’t see a guestbook. Anything already written is kept here.' },
  ];

  const statusOf = (wish: HostWish) => {
    if (mode === 'off') return 'Guestbook is off';
    if (wish.showing) return 'Guests can see it';
    return wish.state === 'hidden' ? 'Hidden' : 'Waiting for you';
  };

  return (
    <div className="ba-ph">
      <section aria-labelledby="wishes-title" className="ba-card ba-sh-sec ba-ph-main">
        <header className="ba-ph-hd">
          <div>
            <p className="ba-kicker">Guestbook</p>
            <h2 id="wishes-title" className="ba-sh-h">{remembrance ? <>Kind <em>words</em></> : <>Their <em>wishes</em></>}</h2>
            <p className="ba-sh-sub">
              {book && book.count > 0
                ? `${book.count} ${book.count === 1 ? word : words} from your guests.`
                : 'Messages guests leave on their guest page collect here.'}
            </p>
          </div>
          {book && book.count > 0 && (
            <div className="ba-ph-acts">
              <button type="button" onClick={download} disabled={downloading} className="ba-ghost">
                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                {downloading ? 'Preparing…' : 'Download'}
              </button>
            </div>
          )}
        </header>

        {mode === 'review' && book && (book.waiting > 0 || waitingOnly) && (
          <div className="ba-wi-filter" role="group" aria-label="Which messages to show">
            <button type="button" aria-pressed={!waitingOnly} onClick={() => setWaitingOnly(false)}>All</button>
            <button type="button" aria-pressed={waitingOnly} onClick={() => setWaitingOnly(true)}>To check ({book.waiting})</button>
          </div>
        )}

        {error && <p className="ba-sh-err ba-ph-err" role="alert">{error}</p>}

        {failed ? (
          <div className="ba-ph-empty">
            <p className="ba-ph-empty-h">Could not load the {words}</p>
            <button type="button" onClick={() => load(waitingOnly)} className="ba-ghost ba-wi-retry">Try again</button>
          </div>
        ) : !book ? (
          <div className="ba-wi-skel" role="status" aria-label={`Loading ${words}`}><i /><i /><i /></div>
        ) : book.results.length === 0 ? (
          <div className="ba-ph-empty">
            <span className="ba-ph-empty-icon" aria-hidden="true">
              <span className="material-symbols-outlined">edit_note</span>
            </span>
            <p className="ba-ph-empty-h">{waitingOnly ? 'All checked' : `No ${words} yet`}</p>
            <p className="ba-ph-empty-sub">
              {waitingOnly
                ? 'New ones will wait here for you.'
                : mode === 'off'
                  ? 'Turn the guestbook on and guests can write one from their guest page, before or after the day.'
                  : 'Guests can write one from their guest page, before or after the day.'}
            </p>
          </div>
        ) : (
          <ul className="ba-wi-list">
            {book.results.map((wish) => (
              <li key={wish.id} className={wish.showing ? '' : 'is-quiet'}>
                <blockquote>{wish.message}</blockquote>
                <div className="ba-wi-foot">
                  <p>
                    <b>{wish.name}</b>
                    <span>{day(wish.created_at)} · {statusOf(wish)}</span>
                  </p>
                  <div className="ba-wi-acts">
                    {mode === 'review' && wish.state === 'new' && (
                      <button type="button" onClick={() => setState(wish, 'hidden')} disabled={busyId === wish.id}
                        aria-label={`Hide the message from ${wish.name}`}>Hide</button>
                    )}
                    {mode !== 'off' && (
                      <button type="button" className={wish.showing ? '' : 'is-main'} disabled={busyId === wish.id}
                        aria-label={`${wish.showing ? 'Hide' : 'Show'} the message from ${wish.name}`}
                        onClick={() => setState(wish, wish.showing ? 'hidden' : 'shown')}>
                        {wish.showing ? 'Hide' : 'Show'}
                      </button>
                    )}
                    <button type="button" className="is-del" onClick={() => remove(wish)} disabled={busyId === wish.id}
                      aria-label={`Delete the message from ${wish.name}`}>Delete</button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {book?.older && !failed && (
          <button type="button" onClick={more} disabled={loadingMore} className="ba-ghost ba-wi-more">
            {loadingMore ? 'Loading…' : 'Show more'}
          </button>
        )}
      </section>

      <aside className="ba-card ba-sh-sec ba-wi-setting" aria-labelledby="wishes-setting">
        <p className="ba-kicker" id="wishes-setting">On the guest page</p>
        <div className="ba-wi-modes" role="radiogroup" aria-labelledby="wishes-setting">
          {choices.map((choice) => (
            <label key={choice.mode}>
              <input type="radio" name="wishes-mode" checked={(savingMode || mode) === choice.mode}
                disabled={savingMode !== ''} onChange={() => changeMode(choice.mode)} />
              <span><b>{choice.title}</b>{choice.text}</span>
            </label>
          ))}
        </div>
        <p className="ba-sh-note">
          Each guest can leave one message, signed with the name on their invitation. They can change or delete it.
        </p>
      </aside>
    </div>
  );
}
