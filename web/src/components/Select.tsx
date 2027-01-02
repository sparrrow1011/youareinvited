'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import './select.css';

export type SelectOption = {
  value: string;
  label: string;
  /** A smaller second line, like the date under an event name. */
  hint?: string;
  disabled?: boolean;
};

type SelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  id?: string;
  /** Names the field when there is no visible <label htmlFor>. */
  'aria-label'?: string;
  disabled?: boolean;
  /** Classes for the closed box: size, border and shape, to match the fields around it. */
  className?: string;
  /** A small icon before the value, like the calendar on "Go to event". */
  icon?: ReactNode;
  /** Lists longer than this get a search box. */
  searchFrom?: number;
};

const GAP = 8;
const MAX_LIST = 320;

/**
 * A dropdown that opens the same soft card as the top bar's "Go to event" menu,
 * instead of the browser's grey list. Works like a native select from the
 * keyboard: arrows, Home/End, Enter or Space to pick, Escape to close, and
 * typing a letter jumps to the first option that starts with it.
 */
export default function Select({
  value, onChange, options, id, disabled, className = '', icon, searchFrom = 10, ...rest
}: SelectProps) {
  const autoId = useId();
  const baseId = id ?? `sel-${autoId.replace(/:/g, '')}`;
  const listId = `${baseId}-list`;
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState<{ top: number; left: number; width: number; maxHeight: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const typed = useRef({ text: '', at: 0 });

  const selected = options.find((o) => o.value === value);
  const searchable = options.length > searchFrom;
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return q ? options.filter((o) => `${o.label} ${o.hint ?? ''}`.toLowerCase().includes(q)) : options;
  }, [options, query]);

  const measure = useCallback(() => {
    const b = buttonRef.current;
    if (!b) return;
    const r = b.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // As wide as the box, and never narrower than a comfortable menu.
    const width = Math.min(Math.max(r.width, 220), vw - 16);
    const left = Math.min(Math.max(8, r.left), vw - width - 8);
    const below = vh - r.bottom - GAP - 8;
    const above = r.top - GAP - 8;
    const up = below < Math.min(MAX_LIST, 200) && above > below;
    const maxHeight = Math.max(120, Math.min(MAX_LIST, up ? above : below));
    setPlace({ top: up ? r.top - GAP : r.bottom + GAP, left, width, maxHeight, up });
  }, []);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setQuery('');
    if (refocus) buttonRef.current?.focus();
  }, []);

  const openList = () => {
    if (disabled) return;
    measure();
    const i = options.findIndex((o) => o.value === value);
    setActive(i >= 0 ? i : options.findIndex((o) => !o.disabled));
    setOpen(true);
  };

  const pick = (o: SelectOption | undefined) => {
    if (!o || o.disabled) return;
    if (o.value !== value) onChange(o.value);
    close();
  };

  // Stay under the box while the page scrolls or resizes; close once it scrolls out of view.
  useLayoutEffect(() => {
    if (!open) return;
    const follow = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) return;
      const r = buttonRef.current?.getBoundingClientRect();
      if (!r || r.bottom < 0 || r.top > window.innerHeight) close(false);
      else measure();
    };
    window.addEventListener('scroll', follow, true);
    window.addEventListener('resize', follow);
    return () => {
      window.removeEventListener('scroll', follow, true);
      window.removeEventListener('resize', follow);
    };
  }, [open, measure, close]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => {
      const t = e.target as Node;
      if (!listRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('touchstart', onDown);
    if (searchable) searchRef.current?.focus();
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('touchstart', onDown);
    };
  }, [open, searchable, close]);

  // Keep the highlighted option in view.
  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current?.querySelector(`#${CSS.escape(`${baseId}-opt-${active}`)}`)?.scrollIntoView({ block: 'nearest' });
  }, [open, active, baseId]);

  const move = (from: number, step: number) => {
    const list = searchable ? shown : options;
    if (!list.length) return -1;
    let i = from;
    for (let n = 0; n < list.length; n += 1) {
      i = (i + step + list.length) % list.length;
      if (!list[i].disabled) return i;
    }
    return from;
  };

  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    const list = searchable ? shown : options;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        openList();
      }
      return;
    }
    switch (e.key) {
      case 'ArrowDown': e.preventDefault(); setActive((a) => move(a, 1)); break;
      case 'ArrowUp': e.preventDefault(); setActive((a) => move(a, -1)); break;
      case 'Home': e.preventDefault(); setActive(move(-1, 1)); break;
      case 'End': e.preventDefault(); setActive(move(list.length, -1)); break;
      case 'Enter':
        e.preventDefault();
        if (list[active] && !list[active].disabled) pick(list[active]); else close();
        break;
      case ' ':
        if (searchable) return; // a space is part of the search
        e.preventDefault();
        if (list[active] && !list[active].disabled) pick(list[active]); else close();
        break;
      case 'Escape': e.preventDefault(); e.stopPropagation(); close(); break;
      case 'Tab': close(false); break;
      default:
        if (!searchable && e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
          const now = Date.now();
          typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : '') + e.key.toLowerCase(), at: now };
          const i = options.findIndex((o) => !o.disabled && o.label.toLowerCase().startsWith(typed.current.text));
          if (i >= 0) setActive(i);
        }
    }
  };

  const list = searchable ? shown : options;
  const activeId = open && active >= 0 && list[active] ? `${baseId}-opt-${active}` : undefined;

  return (
    <>
      <button
        ref={buttonRef}
        id={baseId}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={searchable ? undefined : activeId}
        aria-label={rest['aria-label']}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={onKey}
        className={`bd-sel ${className}`}
      >
        {icon && <span className="bd-sel-icon" aria-hidden="true">{icon}</span>}
        <span className="bd-sel-value">{selected?.label ?? ''}</span>
        <svg className="bd-sel-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" /></svg>
      </button>
      {open && place && createPortal(
        <div
          ref={listRef}
          className={`bd-sel-menu${place.up ? ' is-up' : ''}`}
          style={{ top: place.top, left: place.left, width: place.width, maxHeight: place.maxHeight }}
        >
          {searchable && (
            <input
              ref={searchRef}
              className="bd-sel-search"
              type="search"
              placeholder="Search"
              aria-label="Search the list"
              aria-controls={listId}
              aria-activedescendant={activeId}
              value={query}
              onChange={(e) => { setQuery(e.target.value); setActive(0); }}
              onKeyDown={onKey}
            />
          )}
          <div id={listId} role="listbox" aria-labelledby={baseId} className="bd-sel-list">
            {list.length === 0 && <p className="bd-sel-empty">No matches</p>}
            {list.map((o, i) => (
              <div
                key={o.value}
                id={`${baseId}-opt-${i}`}
                role="option"
                aria-selected={o.value === value}
                aria-disabled={o.disabled || undefined}
                className={`bd-sel-opt${i === active ? ' is-active' : ''}`}
                onMouseEnter={() => !o.disabled && setActive(i)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => pick(o)}
              >
                <span className="bd-sel-opt-text">
                  <span className="bd-sel-opt-label">{o.label}</span>
                  {o.hint && <span className="bd-sel-opt-hint">{o.hint}</span>}
                </span>
                {o.value === value && (
                  <svg className="bd-sel-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
                )}
              </div>
            ))}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
