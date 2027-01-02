'use client';

import { useEffect, useRef, useState } from 'react';
import axios from 'axios';
import { wishService, type Guestbook, type Invitation, type Wish } from '@/lib/api';

const MAX_LENGTH = 600;
/** Shown before "Show more", so the rest of the page stays within reach. */
const FIRST = 6;

const day = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

const problem = (err: unknown, fallback: string): string => {
  const data = axios.isAxiosError(err) ? err.response?.data : undefined;
  return data?.message?.[0] || data?.detail || fallback;
};

function WishText({ wish, mine = false }: { wish: Wish; mine?: boolean }) {
  return (
    <figure className="gp-wish">
      <blockquote>{wish.message}</blockquote>
      <figcaption><b>{mine ? `${wish.name} (you)` : wish.name}</b><time dateTime={wish.created_at}>{day(wish.created_at)}</time></figcaption>
    </figure>
  );
}

/** The guestbook: the guest's own wish on top, then everyone else's. Give it the
 *  invitation id as key, so each event on a celebration page starts fresh. */
export default function GuestWishes({ invitation, remembrance, forEvent = '', preview = false }: {
  invitation: Invitation;
  /** A celebration of life: these are tributes to the family. */
  remembrance: boolean;
  /** " · Event name" on a celebration page. */
  forEvent?: string;
  /** The host's preview: nothing is loaded or saved. */
  preview?: boolean;
}) {
  const [book, setBook] = useState<Guestbook | null>(null);
  const [failed, setFailed] = useState(false);
  const [text, setText] = useState('');
  const [editing, setEditing] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState<'' | 'save' | 'delete' | 'more'>('');
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const word = remembrance ? 'tribute' : 'wish';
  const words = remembrance ? 'tributes' : 'wishes';

  // Loads again after "Remove my details", which deletes the guest's wish.
  useEffect(() => {
    if (preview) return;
    let current = true;
    setFailed(false);
    wishService.list(invitation.id)
      .then((data) => { if (current) setBook(data); })
      .catch(() => { if (current) setFailed(true); });
    return () => { current = false; };
  }, [preview, invitation.id, invitation.details_removed_at, attempt]);

  const mine = book?.mine ?? null;
  const count = book?.count ?? 0;

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (preview || !text.trim()) return;
    setBusy('save');
    setError('');
    try {
      const saved = await wishService.save(invitation.id, text);
      setBook((b) => b && {
        ...b, mine: saved, count: b.count - Number(Boolean(b.mine?.showing)) + Number(saved.showing),
      });
      setEditing(false);
      setText('');
    } catch (err) {
      setError(problem(err, `Could not save your ${word}. Please try again.`));
    } finally {
      setBusy('');
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete your ${word}?`)) return;
    setBusy('delete');
    setError('');
    try {
      await wishService.removeMine(invitation.id);
      setBook((b) => b && { ...b, mine: null, count: b.count - Number(Boolean(b.mine?.showing)) });
    } catch {
      setError(`Could not delete your ${word}. Please try again.`);
    } finally {
      setBusy('');
    }
  };

  const more = async () => {
    if (!expanded) {
      setExpanded(true);
      return;
    }
    if (!book?.older) return;
    setBusy('more');
    setError('');
    try {
      const next = await wishService.list(invitation.id, book.older);
      setBook((b) => b && { ...b, results: [...b.results, ...next.results], older: next.older });
    } catch {
      setError(`Could not load more ${words}. Please try again.`);
    } finally {
      setBusy('');
    }
  };

  const startEditing = () => {
    setText(mine?.message ?? '');
    setError('');
    setEditing(true);
    window.setTimeout(() => textRef.current?.focus(), 0);
  };

  const review = (book?.mode ?? invitation.event_wishes_mode) === 'review';
  const showForm = (preview || book !== null) && (!mine || editing);

  return (
    <div className="gp-box">
      <p className="gp-k">{remembrance ? 'Tributes' : 'Guestbook'}{forEvent}</p>
      <h2 className="gp-h">
        {count > 0 ? `${count} ${count === 1 ? word : words}` : remembrance ? 'Leave a tribute' : 'Leave your wishes'}
      </h2>

      {failed && (
        <>
          <p className="gp-err" role="alert">Could not load the {words}.</p>
          <button type="button" className="gp-ghost" onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </>
      )}
      {!preview && !book && !failed && <div className="gp-wish-wait"><div className="gp-spin" /></div>}

      {showForm && (
        <form className="gp-form" onSubmit={save}>
          <label>
            Your {word}
            <textarea
              ref={textRef}
              className="gp-wish-in"
              value={text}
              maxLength={MAX_LENGTH}
              required
              disabled={preview || busy === 'save'}
              placeholder={remembrance ? 'A memory, or a word for the family' : 'A prayer, a memory, a word of advice'}
              onChange={(e) => setText(e.target.value)}
            />
          </label>
          <p className="gp-wish-hint">
            <span>
              Signed {invitation.name}. {review ? 'The host reads it first, then other guests can too.' : 'Other guests can read it.'}
            </span>
            {text.length > MAX_LENGTH - 100 && <span aria-live="polite">{MAX_LENGTH - text.length} left</span>}
          </p>
          <button type="submit" className="gp-save" disabled={preview || busy === 'save' || !text.trim()}>
            {busy === 'save' ? 'Saving…' : mine ? 'Save changes' : `Add your ${word}`}
          </button>
          {editing && (
            <button type="button" className="gp-wish-act" onClick={() => { setEditing(false); setText(''); setError(''); }}>Cancel</button>
          )}
        </form>
      )}

      {mine && !editing && (
        <div className="gp-wish-mine">
          <WishText wish={mine} mine />
          {!mine.showing && (
            <p className="gp-small">
              {mine.waiting ? 'The host will read it first. Other guests can see it after that.' : 'Only you and the host can see this.'}
            </p>
          )}
          <div className="gp-wish-acts">
            <button type="button" className="gp-wish-act" onClick={startEditing} disabled={busy !== ''}>Change</button>
            <button type="button" className="gp-wish-act" onClick={remove} disabled={busy !== ''}>
              {busy === 'delete' ? 'Deleting…' : 'Delete'}
            </button>
          </div>
        </div>
      )}
      {error && <p className="gp-err" role="alert">{error}</p>}

      {book && book.results.length > 0 && (
        <ul className="gp-wishes">
          {(expanded ? book.results : book.results.slice(0, FIRST)).map((wish) => <li key={wish.id}><WishText wish={wish} /></li>)}
        </ul>
      )}
      {book && (book.older || (!expanded && book.results.length > FIRST)) && (
        <button type="button" className="gp-ghost" onClick={more} disabled={busy !== ''}>
          {busy === 'more' ? 'Loading…' : `Show more ${words}`}
        </button>
      )}
    </div>
  );
}
