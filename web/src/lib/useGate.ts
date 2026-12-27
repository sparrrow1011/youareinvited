'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildApiUrl } from '@/lib/api';
import {
  gateStorage,
  newClientId,
  withPending,
  type GateGuest,
  type GateSnapshot,
  type GateTotals,
  type LocalCheckIn,
} from '@/lib/gateStore';

const SYNC_EVERY_MS = 15_000;
const REFRESH_EVERY_MS = 60_000;

export type GateConnection = 'online' | 'offline' | 'syncing';

interface SyncResult {
  client_id: string;
  status: 'ok' | 'duplicate' | 'not_found' | 'error';
  guest?: GateGuest;
  detail?: string;
}

class SessionExpired extends Error {}

/**
 * The gate's guest list, check-ins and syncing. Everything works from the copy
 * saved on the phone; check-ins are sent when there is a connection.
 */
export function useGate(eventId: string, token: string | null) {
  const [snapshot, setSnapshot] = useState<GateSnapshot | null>(null);
  const [checkIns, setCheckIns] = useState<LocalCheckIn[]>([]);
  const [online, setOnline] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [sessionExpired, setSessionExpired] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const checkInsRef = useRef<LocalCheckIn[]>([]);
  const syncingRef = useRef(false);

  // Load what the phone already has.
  useEffect(() => {
    setSnapshot(gateStorage.snapshot(eventId));
    const stored = gateStorage.checkIns(eventId);
    checkInsRef.current = stored;
    setCheckIns(stored);
    setOnline(typeof navigator === 'undefined' ? true : navigator.onLine);
  }, [eventId]);

  const updateCheckIns = useCallback((next: LocalCheckIn[]) => {
    checkInsRef.current = next;
    gateStorage.saveCheckIns(eventId, next);
    setCheckIns(next);
  }, [eventId]);

  const request = useCallback(async (path: string, init: RequestInit = {}) => {
    if (!token) throw new Error('No gate session.');
    const response = await fetch(buildApiUrl(path), {
      ...init,
      headers: { 'Content-Type': 'application/json', 'X-Security-Token': token, ...(init.headers ?? {}) },
    });
    if (response.status === 401) {
      throw new SessionExpired();
    }
    return response;
  }, [token]);

  const handleError = useCallback((error: unknown) => {
    if (error instanceof SessionExpired) {
      setSessionExpired(true);
      return;
    }
    // A network failure: we're offline as far as the gate is concerned.
    setOnline(false);
  }, []);

  /** Download the latest guest list and counts. */
  const refresh = useCallback(async () => {
    try {
      const response = await request(`/events/${eventId}/gate/`);
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        setLoadError(data.detail || 'Could not load the guest list.');
        return;
      }
      const data = (await response.json()) as GateSnapshot;
      const saved = { ...data, saved_at: new Date().toISOString() };
      gateStorage.saveSnapshot(eventId, saved);
      setSnapshot(saved);
      setLoadError(null);
      setOnline(true);
    } catch (error) {
      handleError(error);
    }
  }, [eventId, handleError, request]);

  /** Send check-ins this phone hasn't sent yet. */
  const sync = useCallback(async () => {
    if (syncingRef.current) return;
    const pending = checkInsRef.current.filter((item) => !item.synced);
    if (pending.length === 0) return;
    syncingRef.current = true;
    setSyncing(true);
    try {
      const response = await request(`/events/${eventId}/gate/check-ins/`, {
        method: 'POST',
        body: JSON.stringify({
          check_ins: pending.slice(0, 200).map((item) => ({
            client_id: item.client_id,
            invitation_id: item.invitation_id,
            count: item.count,
            gate_id: item.gate_id,
            usher_name: item.usher_name,
            scanned_at: item.scanned_at,
          })),
        }),
      });
      if (!response.ok) {
        setProblems((prev) => [...prev, 'The server would not take some check-ins. They are kept on this phone.']);
        return;
      }
      const data = (await response.json()) as { results: SyncResult[]; totals: GateTotals };
      const done = new Set<string>();
      const droppedIds = new Set<string>();
      const dropped: string[] = [];
      const updatedGuests = new Map<string, GateGuest>();
      data.results.forEach((result) => {
        if (result.status === 'ok' || result.status === 'duplicate') {
          done.add(result.client_id);
          if (result.guest) updatedGuests.set(result.guest.id, result.guest);
          return;
        }
        // A deleted guest or a bad record: retrying won't help, so stop sending it.
        droppedIds.add(result.client_id);
        const item = pending.find((p) => p.client_id === result.client_id);
        const reason = result.status === 'not_found' ? 'no longer on the guest list' : result.detail;
        dropped.push(`${item?.guest_name ?? 'A guest'}: ${reason}`);
      });
      updateCheckIns(
        checkInsRef.current
          .filter((item) => !droppedIds.has(item.client_id))
          .map((item) => (done.has(item.client_id) ? { ...item, synced: true } : item)),
      );
      if (dropped.length) setProblems((prev) => [...prev, ...dropped.map((d) => `Not recorded. ${d}`)]);
      setSnapshot((current) => {
        if (!current) return current;
        const next = {
          ...current,
          totals: data.totals,
          guests: current.guests.map((guest) => updatedGuests.get(guest.id) ?? guest),
        };
        gateStorage.saveSnapshot(eventId, next);
        return next;
      });
      setLastSyncedAt(new Date().toISOString());
      setOnline(true);
    } catch (error) {
      handleError(error);
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [eventId, handleError, request, updateCheckIns]);

  // First load, then keep syncing and refreshing while the page is open.
  useEffect(() => {
    if (!token) return;
    refresh().then(sync);
    const syncTimer = window.setInterval(() => { sync(); }, SYNC_EVERY_MS);
    const refreshTimer = window.setInterval(() => {
      if (!checkInsRef.current.some((item) => !item.synced)) refresh();
    }, REFRESH_EVERY_MS);
    const goOnline = () => { setOnline(true); sync().then(refresh); };
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.clearInterval(syncTimer);
      window.clearInterval(refreshTimer);
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, [refresh, sync, token]);

  const checkIn = useCallback((guest: GateGuest, count: number, gateId: number | null, usherName: string): LocalCheckIn => {
    const item: LocalCheckIn = {
      client_id: newClientId(),
      invitation_id: guest.id,
      guest_name: guest.name,
      count,
      gate_id: gateId,
      usher_name: usherName,
      scanned_at: new Date().toISOString(),
      synced: false,
    };
    updateCheckIns([item, ...checkInsRef.current]);
    sync();
    return item;
  }, [sync, updateCheckIns]);

  /** Take back a check-in. Unsent ones are just dropped; sent ones need a connection. */
  const undo = useCallback(async (clientId: string): Promise<boolean> => {
    const item = checkInsRef.current.find((c) => c.client_id === clientId);
    if (!item) return false;
    if (!item.synced) {
      updateCheckIns(checkInsRef.current.filter((c) => c.client_id !== clientId));
      return true;
    }
    try {
      const response = await request(`/events/${eventId}/gate/check-ins/${clientId}/undo/`, { method: 'POST' });
      if (!response.ok && response.status !== 404) return false;
      updateCheckIns(checkInsRef.current.filter((c) => c.client_id !== clientId));
      if (response.ok) {
        const data = (await response.json()) as { guest: GateGuest; totals: GateTotals };
        setSnapshot((current) => {
          if (!current) return current;
          const next = {
            ...current,
            totals: data.totals,
            guests: current.guests.map((guest) => (guest.id === data.guest.id ? data.guest : guest)),
          };
          gateStorage.saveSnapshot(eventId, next);
          return next;
        });
      }
      return true;
    } catch (error) {
      handleError(error);
      return false;
    }
  }, [eventId, handleError, request, updateCheckIns]);

  const pending = useMemo(() => checkIns.filter((item) => !item.synced), [checkIns]);
  const guests = useMemo(() => withPending(snapshot?.guests ?? [], checkIns), [snapshot, checkIns]);
  const pendingPeople = pending.reduce((sum, item) => sum + item.count, 0);

  const connection: GateConnection = syncing ? 'syncing' : online ? 'online' : 'offline';

  return {
    snapshot,
    guests,
    checkIns,
    pending,
    pendingPeople,
    connection,
    lastSyncedAt,
    sessionExpired,
    loadError,
    problems,
    dismissProblems: () => setProblems([]),
    refresh,
    sync,
    checkIn,
    undo,
  };
}
