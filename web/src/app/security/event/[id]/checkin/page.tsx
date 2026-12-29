'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import jsQR from 'jsqr';
import {
  extractInvitationId,
  gateStorage,
  searchGuests,
  type GateGuest,
  type GateSettings,
  type LocalCheckIn,
} from '@/lib/gateStore';
import { useGate, type GateConnection } from '@/lib/useGate';

type DetectedBarcode = { rawValue?: string };
type BarcodeDetectorInstance = { detect: (source: ImageBitmapSource) => Promise<DetectedBarcode[]> };
type BarcodeDetectorCtor = new (options?: { formats?: string[] }) => BarcodeDetectorInstance;

const card = 'bg-white/70 backdrop-blur-xl rounded-3xl border border-white/40 shadow-xl p-5 sm:p-6';
const label = 'text-xs font-label font-semibold text-brand uppercase tracking-widest';
const people = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

const Aurora = () => (
  <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
    <div className="absolute -top-40 -left-40 w-[600px] h-[600px] rounded-full bg-brand-container/40 blur-[120px]" />
    <div className="absolute top-1/3 -right-32 w-[500px] h-[500px] rounded-full bg-tertiary-container/30 blur-[100px]" />
    <div className="absolute -bottom-32 left-1/3 w-[480px] h-[480px] rounded-full bg-secondary-container/35 blur-[110px]" />
  </div>
);

function ConnectionPill({ connection, pending }: { connection: GateConnection; pending: number }) {
  const styles: Record<GateConnection, string> = {
    online: 'bg-green-50 text-green-700 border-green-200',
    syncing: 'bg-brand-container/40 text-brand border-brand/20',
    offline: 'bg-amber-50 text-amber-800 border-amber-200',
  };
  const text =
    connection === 'syncing' ? 'Syncing…'
      : connection === 'offline'
        ? pending ? `Offline · ${pending} to sync` : 'Offline · still working'
        : pending ? `${pending} to sync` : 'Online · all synced';
  return (
    <span role="status" className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-semibold ${styles[connection]}`}>
      <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
        {connection === 'offline' ? 'cloud_off' : connection === 'syncing' ? 'sync' : 'cloud_done'}
      </span>
      {text}
    </span>
  );
}

/** Arrived count for a party, e.g. "2 of 4 arrived". */
function ArrivalBadge({ guest }: { guest: GateGuest }) {
  if (guest.over_by > 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
        {guest.arrived_count} of {guest.party_size} · over by {guest.over_by}
      </span>
    );
  }
  const complete = guest.arrived_count >= guest.party_size;
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold ${
      complete ? 'bg-green-50 text-green-700' : guest.arrived_count > 0 ? 'bg-brand-container/40 text-brand' : 'bg-surface-container text-on-surface-variant'
    }`}>
      {guest.arrived_count} of {guest.party_size} arrived
    </span>
  );
}

function SetupScreen({
  eventName, needsName, gates, settings, onDone,
}: {
  eventName: string;
  needsName: boolean;
  gates: { id: number; name: string }[];
  settings: GateSettings;
  onDone: (settings: GateSettings) => void;
}) {
  const [name, setName] = useState(settings.usherName);
  const [gateId, setGateId] = useState<number | null>(settings.gateId ?? gates[0]?.id ?? null);
  return (
    <form
      className={`${card} space-y-5`}
      onSubmit={(e) => {
        e.preventDefault();
        onDone({ usherName: name.trim(), gateId: gates.length ? gateId : null, gateChosen: true });
      }}
    >
      <div>
        <p className={`${label} mb-1`}>Before you start</p>
        <h2 className="font-headline text-2xl text-on-lp-background">{eventName}</h2>
      </div>
      {needsName && (
        <label className="block">
          <span className="text-sm font-semibold text-on-surface">Your name</span>
          <span className="block text-xs text-on-surface-variant mb-2">The host sees who checked each guest in.</span>
          <input
            required
            autoFocus
            maxLength={80}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Bayo"
            className="w-full h-11 rounded-2xl bg-surface-container border border-outline-variant/30 px-4 text-sm focus:outline-none focus:ring-2 focus:ring-brand/40"
          />
        </label>
      )}
      {gates.length > 1 && (
        <fieldset>
          <legend className="text-sm font-semibold text-on-surface mb-2">Which gate are you at?</legend>
          <div className="grid gap-2">
            {gates.map((gate) => (
              <label
                key={gate.id}
                className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-semibold cursor-pointer ${
                  gateId === gate.id ? 'border-brand bg-brand-container/30 text-brand' : 'border-outline-variant/30 text-on-surface'
                }`}
              >
                <input type="radio" name="gate" className="sr-only" checked={gateId === gate.id} onChange={() => setGateId(gate.id)} />
                <span className="material-symbols-outlined text-[18px]" aria-hidden="true">door_front</span>
                {gate.name}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <button type="submit" className="w-full h-12 rounded-full bg-brand text-white font-semibold text-sm">
        Start checking in
      </button>
    </form>
  );
}

function GuestCard({
  guest, onCheckIn, onClose,
}: {
  guest: GateGuest;
  onCheckIn: (count: number) => void;
  onClose: () => void;
}) {
  const remaining = Math.max(guest.party_size - guest.arrived_count, 0);
  const [count, setCount] = useState(Math.max(remaining, 1));
  useEffect(() => setCount(Math.max(remaining, 1)), [guest.id, remaining]);
  const wouldBeOver = guest.arrived_count + count - guest.party_size;

  return (
    <div className={card} aria-live="polite">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <p className={`${label} mb-1`}>Guest</p>
          <h2 className="font-headline text-2xl text-on-lp-background break-words">{guest.name}</h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close guest" className="text-on-surface-variant hover:text-on-surface">
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-2 mb-5 text-sm">
        {guest.table_number && <span className="rounded-full bg-brand-container/40 px-3 py-1.5 font-semibold text-brand">Table {guest.table_number}</span>}
        {guest.seat_number && <span className="rounded-full bg-brand-container/40 px-3 py-1.5 font-semibold text-brand">Seat {guest.seat_number}</span>}
        {guest.tag && <span className="rounded-full bg-secondary-container/40 px-3 py-1.5 font-semibold text-on-surface">{guest.tag}</span>}
        {guest.group_label && <span className="rounded-full bg-surface-container px-3 py-1.5 text-on-surface">{guest.group_label}</span>}
        <span className="rounded-full bg-surface-container px-3 py-1.5 text-on-surface">
          {guest.rsvp === 'yes' ? `RSVP: coming (${guest.rsvp_guest_count})` : guest.rsvp === 'no' ? 'RSVP: not coming' : 'No RSVP'}
        </span>
      </div>

      <div className="rounded-2xl bg-surface-container/60 p-4 mb-4">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-on-surface">
            Admits <span className="font-semibold">{people(guest.party_size)}</span>
          </p>
          <ArrivalBadge guest={guest} />
        </div>
        {remaining === 0 && (
          <p className="text-sm text-amber-800 mt-3">
            Everyone on this invitation is already in. Only let more in if the host agrees; they will be flagged.
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 mb-4">
        <span id="arrival-count-label" className="text-sm font-semibold text-on-surface">People arriving now</span>
        <div className="flex items-center gap-2" role="group" aria-labelledby="arrival-count-label">
          <button
            type="button"
            onClick={() => setCount((c) => Math.max(1, c - 1))}
            disabled={count <= 1}
            aria-label="One fewer"
            className="h-11 w-11 rounded-full border border-outline-variant/30 text-xl font-semibold disabled:opacity-40"
          >−</button>
          <span className="w-8 text-center text-xl font-semibold tabular-nums" aria-live="polite">{count}</span>
          <button
            type="button"
            onClick={() => setCount((c) => Math.min(50, c + 1))}
            aria-label="One more"
            className="h-11 w-11 rounded-full border border-outline-variant/30 text-xl font-semibold"
          >+</button>
        </div>
      </div>

      {wouldBeOver > 0 && remaining > 0 && (
        <p className="text-sm text-amber-800 mb-3">That is {wouldBeOver} more than this invitation admits.</p>
      )}

      <button
        type="button"
        onClick={() => onCheckIn(count)}
        className={`w-full h-12 rounded-full font-semibold text-sm flex items-center justify-center gap-2 ${
          wouldBeOver > 0 ? 'bg-amber-600 text-white' : 'bg-brand text-white'
        }`}
      >
        <span className="material-symbols-outlined text-[18px]" style={{ fontVariationSettings: "'FILL' 1" }} aria-hidden="true">how_to_reg</span>
        Check in {people(count)}
      </button>
    </div>
  );
}

function CheckInContent() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const eventId = params.id as string;

  const [token, setToken] = useState<string | null>(null);
  const [settings, setSettings] = useState<GateSettings | null>(null);
  const [activeTab, setActiveTab] = useState<'checkin' | 'guests' | 'counts'>('checkin');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [toast, setToast] = useState<LocalCheckIn | null>(null);
  const [undoError, setUndoError] = useState<string | null>(null);

  const gate = useGate(eventId, token);
  const { snapshot, guests } = gate;

  useEffect(() => {
    const stored = localStorage.getItem(`security_token_${eventId}`);
    if (!stored) {
      router.replace(`/security/event/${eventId}`);
      return;
    }
    setToken(stored);
    setSettings(gateStorage.settings(eventId));
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/gate-sw.js', { scope: '/security/' }).catch(() => undefined);
    }
  }, [eventId, router]);

  const guestById = useMemo(() => new Map(guests.map((g) => [g.id, g])), [guests]);
  // A celebration guest's one QR code holds their guest id, not this event's invitation id.
  const idByCelebrationGuest = useMemo(
    () => new Map(guests.filter((g) => g.celebration_guest_id).map((g) => [g.celebration_guest_id as string, g.id])),
    [guests],
  );
  const selected = selectedId ? guestById.get(selectedId) ?? null : null;

  const openInvitation = useCallback((raw: string) => {
    const scanned = extractInvitationId(raw);
    if (!scanned) return false;
    if (!snapshot) return false;
    const id = idByCelebrationGuest.get(scanned) ?? scanned;
    if (guestById.has(id)) {
      setSelectedId(id);
      setLookupError(null);
      setQuery('');
    } else {
      setSelectedId(null);
      setLookupError('This QR code is not on this event\'s guest list.');
    }
    return true;
  }, [guestById, idByCelebrationGuest, snapshot]);

  // A QR scanned with the phone's own camera app opens this page with ?invitation=.
  const invitationParam = searchParams.get('invitation');
  useEffect(() => {
    if (invitationParam && snapshot) openInvitation(invitationParam);
    // Only when the link or list first arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [invitationParam, snapshot?.event.id]);

  // ── Camera scanner ────────────────────────────────────────────────────────
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerStarting, setScannerStarting] = useState(false);
  const [scannerError, setScannerError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const detectorRef = useRef<BarcodeDetectorInstance | null>(null);
  const useJsQrRef = useRef(false);
  const scanFrameRef = useRef<number | null>(null);
  const scanPendingRef = useRef(false);
  const scannerSessionRef = useRef(0);
  const openInvitationRef = useRef(openInvitation);
  openInvitationRef.current = openInvitation;

  const stopScanner = useCallback(() => {
    scannerSessionRef.current += 1;
    if (scanFrameRef.current !== null) cancelAnimationFrame(scanFrameRef.current);
    scanFrameRef.current = null;
    scanPendingRef.current = false;
    detectorRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setScannerOpen(false);
    setScannerStarting(false);
  }, []);

  const scanLoop = useCallback((sessionId: number) => {
    const active = () => scannerSessionRef.current === sessionId;
    const next = () => { if (active()) scanFrameRef.current = requestAnimationFrame(scan); };
    const scan = async () => {
      if (!active()) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2) { next(); return; }
      if (!scanPendingRef.current) {
        scanPendingRef.current = true;
        try {
          let raw: string[] = [];
          if (useJsQrRef.current) {
            const canvas = canvasRef.current;
            if (canvas && video.videoWidth > 0) {
              canvas.width = video.videoWidth;
              canvas.height = video.videoHeight;
              const ctx = canvas.getContext('2d');
              if (ctx) {
                ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
                const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
                const code = jsQR(image.data, image.width, image.height);
                if (code?.data) raw = [code.data];
              }
            }
          } else if (detectorRef.current) {
            raw = (await detectorRef.current.detect(video)).map((b) => b.rawValue || '');
          }
          if (!active()) return;
          const match = raw.find((value) => extractInvitationId(value));
          if (match) {
            stopScanner();
            openInvitationRef.current(match);
            return;
          }
        } catch {
          // Decode errors between frames are normal.
        } finally {
          scanPendingRef.current = false;
        }
      }
      next();
    };
    next();
  }, [stopScanner]);

  useEffect(() => {
    if (!scannerOpen || !videoRef.current || !streamRef.current) return;
    const video = videoRef.current;
    const sessionId = scannerSessionRef.current;
    let cancelled = false;
    video.srcObject = streamRef.current;
    video.play().then(() => { if (!cancelled) scanLoop(sessionId); }).catch(() => {
      if (!cancelled) {
        setScannerError('Could not show the camera. Check permissions and try again.');
        stopScanner();
      }
    });
    return () => { cancelled = true; };
  }, [scanLoop, scannerOpen, stopScanner]);

  const startScanner = useCallback(async () => {
    setScannerError(null);
    setLookupError(null);
    setScannerStarting(true);
    const sessionId = scannerSessionRef.current + 1;
    scannerSessionRef.current = sessionId;
    if (!navigator.mediaDevices?.getUserMedia) {
      setScannerStarting(false);
      setScannerError('This browser cannot use the camera. Search by name instead.');
      return;
    }
    const Detector = (window as Window & { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
    useJsQrRef.current = !Detector;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
      if (scannerSessionRef.current !== sessionId) { stream.getTracks().forEach((t) => t.stop()); return; }
      streamRef.current = stream;
      if (Detector) detectorRef.current = new Detector({ formats: ['qr_code'] });
      setScannerOpen(true);
      setScannerStarting(false);
    } catch (error) {
      if (scannerSessionRef.current !== sessionId) return;
      setScannerError(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Camera permission was denied. Allow camera access to scan QR codes.'
          : 'Could not start the camera. Check permissions and try again.',
      );
      stopScanner();
    }
  }, [stopScanner]);

  useEffect(() => () => stopScanner(), [stopScanner]);

  // ── Actions ───────────────────────────────────────────────────────────────
  const usherName = snapshot?.usher_name || settings?.usherName || '';
  const gates = snapshot?.gates ?? [];
  const currentGate = gates.find((g) => g.id === settings?.gateId) ?? (gates.length === 1 ? gates[0] : null);
  const needsSetup = !!snapshot && !!settings && (
    (!snapshot.usher_name && !settings.usherName) || (gates.length > 1 && (!settings.gateChosen || !currentGate))
  );

  const handleCheckIn = (guest: GateGuest, count: number) => {
    const item = gate.checkIn(guest, count, currentGate?.id ?? null, usherName);
    setToast(item);
    setUndoError(null);
    setSelectedId(null);
    setQuery('');
  };

  const handleUndo = async (item: LocalCheckIn) => {
    const ok = await gate.undo(item.client_id);
    if (ok) {
      setToast(null);
      setUndoError(null);
    } else {
      setUndoError('Could not undo while offline. Try again when the phone is back online.');
    }
  };

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 8000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const handleLogout = async () => {
    if (gate.pending.length && !confirm(
      `${gate.pending.length} check-in(s) on this phone haven't synced yet. They stay saved here and will sync when you open the gate again. End the session?`,
    )) return;
    stopScanner();
    localStorage.removeItem(`security_token_${eventId}`);
    await fetch('/api/auth/security/logout', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ eventId }),
    }).catch(() => undefined);
    router.push(`/security/event/${eventId}`);
  };

  // ── Screens ───────────────────────────────────────────────────────────────
  if (gate.sessionExpired) {
    return (
      <div className="min-h-screen bg-lp-background flex items-center justify-center px-4">
        <Aurora />
        <div className={`${card} max-w-sm w-full text-center`}>
          <span className="material-symbols-outlined text-amber-500 text-4xl mb-3 block" aria-hidden="true">schedule</span>
          <h1 className="font-headline text-2xl text-on-lp-background mb-2">Session expired</h1>
          <p className="text-on-surface-variant text-sm mb-6">
            {gate.pending.length
              ? `${gate.pending.length} check-in(s) are saved on this phone and will sync once you sign back in.`
              : 'Enter the PIN again to keep checking guests in.'}
          </p>
          <button
            type="button"
            onClick={() => {
              localStorage.removeItem(`security_token_${eventId}`);
              router.push(`/security/event/${eventId}`);
            }}
            className="inline-flex items-center gap-2 bg-brand text-white font-semibold text-sm px-6 py-3 rounded-full"
          >
            Open the gate again
          </button>
        </div>
      </div>
    );
  }

  const results = query.trim() ? searchGuests(guests, query, 30) : [];
  const listResults = searchGuests(guests, activeTab === 'guests' ? query : '', 300);
  const totals = snapshot?.totals;
  const arrivedPeople = (totals?.arrived_people ?? 0) + gate.pendingPeople;

  return (
    <div className="min-h-screen bg-lp-background pb-24">
      <Aurora />
      <header className="max-w-xl mx-auto px-4 pt-6 flex flex-wrap items-center justify-between gap-3">
        <ConnectionPill connection={gate.connection} pending={gate.pending.length} />
        <button onClick={handleLogout} className="flex items-center gap-1.5 text-sm text-on-surface-variant hover:text-on-lp-background">
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">logout</span>
          End session
        </button>
      </header>

      <main className="max-w-xl mx-auto px-4 py-5 space-y-4">
        <div>
          <p className={`${label} mb-1`}>Gate</p>
          <h1 className="font-headline text-2xl sm:text-3xl text-on-lp-background">{snapshot?.event.name ?? 'Check-in'}</h1>
          {snapshot && settings && !needsSetup && (
            <p className="text-sm text-on-surface-variant mt-1">
              {usherName && <>Checking in as <span className="font-semibold text-on-surface">{usherName}</span></>}
              {currentGate && <> at <span className="font-semibold text-on-surface">{currentGate.name}</span></>}
              {(gates.length > 1 || !snapshot.usher_name) && (
                <button
                  type="button"
                  onClick={() => setSettings({ ...settings, gateChosen: false, usherName: snapshot.usher_name ? settings.usherName : '' })}
                  className="ml-2 text-brand font-semibold"
                >
                  Change
                </button>
              )}
            </p>
          )}
        </div>

        {gate.problems.length > 0 && (
          <div role="alert" className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            <ul className="list-disc pl-5 space-y-1">{gate.problems.map((p, i) => <li key={i}>{p}</li>)}</ul>
            <button type="button" onClick={gate.dismissProblems} className="mt-2 font-semibold">Dismiss</button>
          </div>
        )}

        {!snapshot ? (
          <div className={card}>
            {gate.loadError ? (
              <p className="text-sm text-red-600" role="alert">{gate.loadError}</p>
            ) : gate.connection === 'offline' ? (
              <p className="text-sm text-on-surface-variant">
                No connection. Open this page once with data or Wi-Fi to download the guest list; after that it works offline.
              </p>
            ) : (
              <p className="text-sm text-on-surface-variant" role="status">Downloading the guest list…</p>
            )}
          </div>
        ) : needsSetup && settings ? (
          <SetupScreen
            eventName={snapshot.event.name}
            needsName={!snapshot.usher_name}
            gates={gates}
            settings={settings}
            onDone={(next) => {
              gateStorage.saveSettings(eventId, next);
              setSettings(next);
            }}
          />
        ) : (
          <>
            <div className="grid grid-cols-3 gap-1 rounded-full bg-white/70 p-1 shadow-sm border border-white/40">
              {([
                { id: 'checkin', label: 'Check in', icon: 'qr_code_scanner' },
                { id: 'guests', label: 'Guests', icon: 'group' },
                { id: 'counts', label: 'Counts', icon: 'monitoring' },
              ] as const).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => { if (tab.id !== 'checkin') stopScanner(); setActiveTab(tab.id); }}
                  className={`inline-flex h-11 items-center justify-center gap-1.5 rounded-full text-sm font-semibold ${
                    activeTab === tab.id ? 'bg-brand text-white shadow-sm' : 'text-on-surface-variant'
                  }`}
                >
                  <span className="material-symbols-outlined text-[18px]" aria-hidden="true">{tab.icon}</span>
                  {tab.label}
                </button>
              ))}
            </div>

            {activeTab === 'checkin' && (
              <>
                {selected ? (
                  <GuestCard guest={selected} onCheckIn={(n) => handleCheckIn(selected, n)} onClose={() => setSelectedId(null)} />
                ) : (
                  <div className={card}>
                    <button
                      type="button"
                      onClick={() => (scannerOpen ? stopScanner() : startScanner())}
                      disabled={scannerStarting}
                      aria-expanded={scannerOpen}
                      className="w-full h-12 rounded-full bg-brand text-white font-semibold text-sm flex items-center justify-center gap-2 disabled:opacity-50"
                    >
                      <span className="material-symbols-outlined text-[20px]" aria-hidden="true">{scannerOpen ? 'videocam_off' : 'qr_code_scanner'}</span>
                      {scannerStarting ? 'Starting camera…' : scannerOpen ? 'Stop scanning' : 'Scan QR code'}
                    </button>
                    {scannerOpen && (
                      <div className="mt-4 relative overflow-hidden rounded-2xl bg-black">
                        <video ref={videoRef} autoPlay muted playsInline className="h-72 w-full object-cover" />
                        <canvas ref={canvasRef} className="hidden" aria-hidden="true" />
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                          <div className="h-44 w-44 rounded-[2rem] border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
                        </div>
                      </div>
                    )}
                    {scannerError && <p role="alert" className="text-sm text-red-600 mt-3">{scannerError}</p>}

                    <label className="relative mt-4 block">
                      <span className="sr-only">Search guests</span>
                      <span className="material-symbols-outlined pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[18px] text-on-surface-variant" aria-hidden="true">search</span>
                      <input
                        type="search"
                        value={query}
                        onChange={(e) => {
                          setQuery(e.target.value);
                          setLookupError(null);
                          if (extractInvitationId(e.target.value)) openInvitation(e.target.value);
                        }}
                        placeholder="Or search name, table, tag"
                        className="h-11 w-full rounded-full border border-outline-variant/20 bg-surface-container pl-10 pr-4 text-sm outline-none focus:ring-2 focus:ring-brand/20"
                      />
                    </label>
                    {lookupError && <p role="alert" className="text-sm text-red-600 mt-3">{lookupError}</p>}
                    {query.trim() && (
                      <ul className="mt-3 divide-y divide-outline-variant/10">
                        {results.length === 0 && <li className="py-3 text-sm text-on-surface-variant">No guest matches “{query}”.</li>}
                        {results.map((g) => (
                          <li key={g.id}>
                            <button type="button" onClick={() => setSelectedId(g.id)} className="w-full py-3 text-left flex items-center justify-between gap-3">
                              <span className="min-w-0">
                                <span className="block font-semibold text-on-surface truncate">{g.name}</span>
                                <span className="block text-xs text-on-surface-variant">
                                  {[g.table_number && `Table ${g.table_number}`, g.tag, g.group_label].filter(Boolean).join(' · ')}
                                </span>
                              </span>
                              <ArrivalBadge guest={g} />
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}

                {toast && (
                  <div role="status" className="fixed bottom-4 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-md rounded-2xl bg-on-lp-background text-white px-4 py-3 shadow-2xl flex items-center justify-between gap-3">
                    <span className="text-sm">
                      Checked in {people(toast.count)} for <span className="font-semibold">{toast.guest_name}</span>
                      {undoError && <span className="block text-xs text-amber-200 mt-1">{undoError}</span>}
                    </span>
                    <button type="button" onClick={() => handleUndo(toast)} className="text-sm font-semibold text-brand-container shrink-0">Undo</button>
                  </div>
                )}
              </>
            )}

            {activeTab === 'guests' && (
              <div className={card}>
                <div className="flex items-center justify-between mb-4">
                  <h2 className="font-headline text-xl text-on-lp-background">All guests</h2>
                  <span className="text-xs text-on-surface-variant">{guests.length} invitations</span>
                </div>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search name, table, tag"
                  aria-label="Search guests"
                  className="h-11 w-full rounded-full border border-outline-variant/20 bg-surface-container px-4 text-sm outline-none focus:ring-2 focus:ring-brand/20"
                />
                <ul className="mt-4 divide-y divide-outline-variant/10">
                  {listResults.map((g) => (
                    <li key={g.id}>
                      <button
                        type="button"
                        onClick={() => { setSelectedId(g.id); setActiveTab('checkin'); }}
                        className="w-full py-3 text-left flex items-center justify-between gap-3"
                      >
                        <span className="min-w-0">
                          <span className="block font-semibold text-on-surface truncate">{g.name}</span>
                          <span className="block text-xs text-on-surface-variant">
                            {[g.table_number && `Table ${g.table_number}`, g.seat_number && `Seat ${g.seat_number}`, g.tag].filter(Boolean).join(' · ')}
                          </span>
                        </span>
                        <ArrivalBadge guest={g} />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {activeTab === 'counts' && totals && (
              <div className={`${card} space-y-5`}>
                <div>
                  <p className={`${label} mb-1`}>Arrived</p>
                  <p className="font-headline text-4xl text-on-lp-background tabular-nums">
                    {arrivedPeople} <span className="text-lg text-on-surface-variant">of {totals.expected_people} people</span>
                  </p>
                  {gate.pendingPeople > 0 && (
                    <p className="text-xs text-on-surface-variant mt-1">Includes {gate.pendingPeople} from this phone not synced yet.</p>
                  )}
                  {totals.parties_over > 0 && (
                    <p className="text-sm text-red-700 mt-2">{totals.parties_over} invitation(s) let in more people than they admit.</p>
                  )}
                </div>
                {totals.by_gate.length > 0 && (
                  <div>
                    <p className="text-sm font-semibold text-on-surface mb-2">By gate</p>
                    <ul className="space-y-1 text-sm">
                      {totals.by_gate.map((row) => (
                        <li key={`${row.gate_id}-${row.name}`} className="flex justify-between">
                          <span>{row.name}</span><span className="tabular-nums font-semibold">{row.people}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {totals.by_table.length > 0 && (
                  <div>
                    <p className="text-sm font-semibold text-on-surface mb-2">By table</p>
                    <ul className="grid grid-cols-2 gap-2 text-sm">
                      {totals.by_table.map((row) => (
                        <li key={row.table} className="flex justify-between rounded-xl bg-surface-container/60 px-3 py-2">
                          <span>Table {row.table}</span>
                          <span className="tabular-nums font-semibold">{row.arrived}/{row.expected}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <p className="text-xs text-on-surface-variant">
                  Counts from other gates update when this phone is online
                  {snapshot.saved_at && ` · last updated ${new Date(snapshot.saved_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}.
                </p>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}

export default function CheckInPage() {
  return (
    <Suspense fallback={
      <div className="min-h-screen bg-lp-background flex items-center justify-center">
        <div className="w-10 h-10 rounded-full border-2 border-brand border-t-transparent animate-spin" />
      </div>
    }>
      <CheckInContent />
    </Suspense>
  );
}
