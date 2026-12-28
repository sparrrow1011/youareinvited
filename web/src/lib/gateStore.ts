/**
 * Offline storage for the gate page.
 *
 * An usher's phone keeps the event's guest list, the check-ins it hasn't sent
 * yet, and the usher's name and gate in localStorage, so the gate keeps
 * working when the venue network drops and survives a page reload.
 */

export interface GateGuest {
  id: string;
  /** Set for celebration guests: their one QR code (for every event in the celebration) holds this id. */
  celebration_guest_id?: string | null;
  name: string;
  seat_number: string;
  table_number: string;
  tag: string;
  group_label: string;
  party_size: number;
  arrived_count: number;
  over_by: number;
  rsvp: 'yes' | 'no' | null;
  rsvp_guest_count: number;
}

export interface GateInfo {
  id: number;
  name: string;
}

export interface GateTotals {
  invitations: number;
  expected_people: number;
  arrived_people: number;
  parties_arrived: number;
  parties_over: number;
  by_gate: { gate_id: number | null; name: string; people: number }[];
  by_table: { table: string; expected: number; arrived: number }[];
}

export interface GateSnapshot {
  event: { id: string; name: string; date: string };
  gates: GateInfo[];
  multiple_gates: boolean;
  guests: GateGuest[];
  totals: GateTotals;
  server_time: string;
  /** The signed-in usher's name; null on the shared PIN link. */
  usher_name: string | null;
  /** When this phone downloaded it. */
  saved_at?: string;
}

/** A check-in made on this phone. `synced` turns true once the server has it. */
export interface LocalCheckIn {
  client_id: string;
  invitation_id: string;
  guest_name: string;
  count: number;
  gate_id: number | null;
  usher_name: string;
  scanned_at: string;
  synced: boolean;
}

export interface GateSettings {
  usherName: string;
  /** null = the event's only (unnamed) gate. */
  gateId: number | null;
  gateChosen: boolean;
}

const key = (kind: string, eventId: string) => `gate_${kind}_${eventId}`;

const read = <T,>(name: string, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(name);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (name: string, value: unknown) => {
  try {
    window.localStorage.setItem(name, JSON.stringify(value));
  } catch {
    // Storage full or blocked: the page still works until it is reloaded.
  }
};

export const gateStorage = {
  snapshot: (eventId: string) => read<GateSnapshot | null>(key('snapshot', eventId), null),
  saveSnapshot: (eventId: string, snapshot: GateSnapshot) => write(key('snapshot', eventId), snapshot),
  /** Check-ins made on this phone, newest first. Unsynced ones are never dropped. */
  checkIns: (eventId: string) => read<LocalCheckIn[]>(key('checkins', eventId), []),
  saveCheckIns: (eventId: string, checkIns: LocalCheckIn[]) => {
    // Keep every unsynced one, and the last 50 synced ones for the undo list.
    const unsynced = checkIns.filter((item) => !item.synced);
    const synced = checkIns.filter((item) => item.synced).slice(0, 50);
    const kept = new Set([...unsynced, ...synced].map((item) => item.client_id));
    write(key('checkins', eventId), checkIns.filter((item) => kept.has(item.client_id)));
  },
  settings: (eventId: string) =>
    read<GateSettings>(key('settings', eventId), { usherName: '', gateId: null, gateChosen: false }),
  saveSettings: (eventId: string, settings: GateSettings) => write(key('settings', eventId), settings),
};

export const newClientId = (): string => {
  const cryptoApi = globalThis.crypto as Crypto;
  // randomUUID needs a secure context and a recent browser; build a v4 UUID otherwise.
  if (typeof cryptoApi.randomUUID === 'function') return cryptoApi.randomUUID();
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
};

/** The guest list as this phone sees it: the server's counts plus check-ins not sent yet. */
export const withPending = (guests: GateGuest[], checkIns: LocalCheckIn[]): GateGuest[] => {
  const pending = new Map<string, number>();
  checkIns.forEach((item) => {
    if (!item.synced) pending.set(item.invitation_id, (pending.get(item.invitation_id) ?? 0) + item.count);
  });
  if (pending.size === 0) return guests;
  return guests.map((guest) => {
    const extra = pending.get(guest.id);
    if (!extra) return guest;
    const arrived = guest.arrived_count + extra;
    return { ...guest, arrived_count: arrived, over_by: Math.max(arrived - guest.party_size, 0) };
  });
};

/** Lower-case and strip accents, so "ọmọ" matches "omo". */
const fold = (value: string) => value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export const searchGuests = (guests: GateGuest[], query: string, limit = 50): GateGuest[] => {
  const terms = fold(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return guests.slice(0, limit);
  const matches: GateGuest[] = [];
  for (const guest of guests) {
    const haystack = fold(
      [guest.name, guest.seat_number, guest.table_number && `table ${guest.table_number}`, guest.tag, guest.group_label]
        .filter(Boolean)
        .join(' '),
    );
    if (terms.every((term) => haystack.includes(term))) {
      matches.push(guest);
      if (matches.length >= limit) break;
    }
  }
  return matches;
};

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** The invitation id in a scanned QR code or a pasted link, if there is one.
 *  A celebration guest's QR (/c/<guest id>) returns the guest id; the gate maps it
 *  to that guest's invitation for this event. */
export const extractInvitationId = (value: string): string | null => {
  const trimmed = value.trim();
  if (UUID_PATTERN.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed);
    const fromQuery = parsed.searchParams.get('invitation');
    if (fromQuery && UUID_PATTERN.test(fromQuery)) return fromQuery;
    const fromPath = parsed.pathname.match(/\/(?:invitation|invite|c)\/([0-9a-f-]{36})/i);
    if (fromPath && UUID_PATTERN.test(fromPath[1])) return fromPath[1];
  } catch {
    return null;
  }
  return null;
};
