'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import jsQR from 'jsqr';
import { eventService, invitationService, EventPhoto } from '@/lib/api';
import { rememberInvite, rememberedInvite } from '@/lib/rememberedInvite';
import { extractInvitationId } from '@/lib/qr';
import PhotoGallery from '@/components/PhotoGallery';
import Wordmark from '@/components/bidden/Wordmark';
import '@/components/bidden/solo.css';
import '@/components/bidden/photos.css';
import '@/components/bidden/guestphotos.css';

type Tab = 'upload' | 'gallery';

export default function EventPhotosPage() {
  const { id: eventId } = useParams<{ id: string }>();
  const searchParams = useSearchParams();

  // Invitation UUID state
  const [invitationId, setInvitationId] = useState<string | null>(
    searchParams.get('invitation'),
  );
  const [verifying, setVerifying] = useState(false);
  const [authError, setAuthError] = useState('');

  // Manual paste input
  const [pasteInput, setPasteInput] = useState('');

  // QR scanner
  const [scanning, setScanning] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scanLoopRef = useRef<number | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [onWall, setOnWall] = useState(false);

  // Photos state
  const [photos, setPhotos] = useState<EventPhoto[]>([]);

  // Upload state
  const [activeTab, setActiveTab] = useState<Tab>('upload');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  // The phone that opened the invitation already knows whose it is.
  useEffect(() => {
    setInvitationId((known) => known ?? rememberedInvite(eventId));
  }, [eventId]);

  // ── Verify invitation and load photos ────────────────────────────────────
  useEffect(() => {
    if (!invitationId) return;

    setVerifying(true);
    setAuthError('');
    eventService
      .listPhotos(eventId, invitationId)
      .then((data) => {
        setPhotos(data);
        rememberInvite(eventId, invitationId);
        invitationService.getById(invitationId)
          .then((invitation) => setOnWall(Boolean(invitation.event_photo_wall_on)))
          .catch(() => undefined);
      })
      .catch((err) => {
        const status = err?.response?.status;
        if (status === 403) {
          setAuthError(
            err?.response?.data?.detail ??
              'Access denied. Make sure you have checked in.',
          );
          setInvitationId(null);
        } else {
          setAuthError('Could not load photos. Please try again.');
        }
      })
      .finally(() => setVerifying(false));
  }, [invitationId, eventId]);

  // ── Handle paste URL / link ───────────────────────────────────────────────
  const handlePasteSubmit = () => {
    const extracted = extractInvitationId(pasteInput.trim());
    if (extracted) {
      setInvitationId(extracted);
      setPasteInput('');
    } else {
      setAuthError('Could not find an invitation ID in that link. Paste your full invite URL.');
    }
  };

  // ── QR scanner ───────────────────────────────────────────────────────────
  const stopScanner = useCallback(() => {
    if (scanLoopRef.current) cancelAnimationFrame(scanLoopRef.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setScanning(false);
  }, []);

  const startScanner = useCallback(async () => {
    setScanning(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      const scan = () => {
        const video = videoRef.current;
        const canvas = canvasRef.current;
        if (!video || !canvas || video.readyState < 2) {
          scanLoopRef.current = requestAnimationFrame(scan);
          return;
        }
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code?.data) {
          const extracted = extractInvitationId(code.data);
          if (extracted) {
            stopScanner();
            setInvitationId(extracted);
            return;
          }
        }
        scanLoopRef.current = requestAnimationFrame(scan);
      };
      scanLoopRef.current = requestAnimationFrame(scan);
    } catch {
      setScanning(false);
      setAuthError('Camera access denied. Please paste your invite link instead.');
    }
  }, [stopScanner]);

  useEffect(() => () => stopScanner(), [stopScanner]);

  // ── File upload ───────────────────────────────────────────────────────────
  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    if (!files.length || !invitationId) return;

    setUploading(true);
    setUploadError('');

    for (const file of files) {
      try {
        const photo = await eventService.uploadPhoto(eventId, invitationId, file);
        setPhotos((prev) => [photo, ...prev]);
      } catch (err: unknown) {
        const detail =
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ??
          'Upload failed. Check file size (max 10 MB) and format (JPEG/PNG/WEBP).';
        setUploadError(detail);
      }
    }

    setUploading(false);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const top = (
    <header className="ba-solo-top">
      <span aria-label="bidden" role="img"><Wordmark clipId="wm-guest-photos" className="h-7 w-[100px]" /></span>
    </header>
  );

  // ── Auth gate ─────────────────────────────────────────────────────────────
  if (!invitationId || authError) {
    return (
      <div className="ba-solo">
        {top}
        <main className="ba-solo-main">
          <div className="ba-card ba-solo-card">
            <span className="ba-solo-icon" aria-hidden="true"><span className="material-symbols-outlined">photo_camera</span></span>
            <h1 className="ba-solo-h">Event <em>photos</em></h1>
            <p className="ba-solo-sub">Scan your personal invite QR code or paste your invite link to continue.</p>

            {authError && <p className="ba-solo-err" role="alert">{authError}</p>}

            <div className="ba-solo-acts">
              {scanning ? (
                <div className="ba-gph-scan">
                  <video ref={videoRef} playsInline muted />
                  <canvas ref={canvasRef} hidden />
                  <button type="button" onClick={stopScanner} className="ba-gph-scan-x" aria-label="Stop scanning">
                    <span className="material-symbols-outlined" aria-hidden="true">close</span>
                  </button>
                </div>
              ) : (
                <button type="button" onClick={startScanner} className="fx-pill ba-gph-btn">
                  <span className="material-symbols-outlined" aria-hidden="true">qr_code_scanner</span>
                  Scan my invite QR
                </button>
              )}
            </div>

            <p className="ba-gph-or"><span>or</span></p>

            <div className="ba-gph-paste">
              <label htmlFor="guest-photos-link" className="sr-only">Invite link</label>
              <input
                id="guest-photos-link"
                type="text"
                value={pasteInput}
                onChange={(e) => setPasteInput(e.target.value)}
                placeholder="Paste invite link…"
                className="ba-in"
                onKeyDown={(e) => e.key === 'Enter' && handlePasteSubmit()}
              />
              <button type="button" onClick={handlePasteSubmit} disabled={!pasteInput.trim()} className="ba-ghost">
                Go
              </button>
            </div>
          </div>
        </main>
      </div>
    );
  }

  // ── Main content ──────────────────────────────────────────────────────────
  if (verifying) {
    return (
      <div className="ba-solo">
        {top}
        <main className="ba-solo-main">
          <span className="ba-solo-spin" role="status" aria-label="Loading photos" />
        </main>
      </div>
    );
  }

  return (
    <div className="ba-solo ba-gph">
      {top}
      <main className="ba-gph-main">
        <div className="ba-gph-hd">
          <div>
            <p className="ba-kicker">Event photos</p>
            <h1 className="ba-solo-h">Add <em>yours</em></h1>
          </div>
          <div className="ba-gph-tabs" role="tablist" aria-label="Photos">
            {(['upload', 'gallery'] as Tab[]).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={activeTab === tab}
                onClick={() => setActiveTab(tab)}
                className="ba-gph-tab"
              >
                {tab === 'upload' ? 'Upload' : `Gallery · ${photos.length}`}
              </button>
            ))}
          </div>
        </div>

        {activeTab === 'upload' ? (
          <div className="ba-card ba-gph-card">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              onChange={handleFileChange}
            />
            <button type="button" onClick={() => fileInputRef.current?.click()} disabled={uploading} className="ba-gph-drop">
              {uploading ? (
                <span className="ba-solo-spin" aria-label="Uploading" />
              ) : (
                <>
                  <span className="ba-solo-icon" aria-hidden="true"><span className="material-symbols-outlined">add_photo_alternate</span></span>
                  <span className="ba-gph-drop-h">Tap to pick photos</span>
                  <span className="ba-gph-drop-sub">JPEG, PNG, WEBP · max 10 MB each</span>
                </>
              )}
            </button>

            {onWall && <p className="ba-gph-wall">Photos you add can also show on the big screen here, with your name.</p>}
            {uploadError && <p className="ba-solo-err" role="alert">{uploadError}</p>}

            {photos.length > 0 && (
              <button type="button" onClick={() => setActiveTab('gallery')} className="ba-solo-link ba-gph-view">
                View gallery ({photos.length})
              </button>
            )}
          </div>
        ) : (
          <div className="ba-card ba-gph-card ba-ph-grid">
            {photos.length === 0 ? (
              <p className="ba-solo-sub">No photos yet. Be the first to add one.</p>
            ) : (
              <PhotoGallery photos={photos} />
            )}
          </div>
        )}
      </main>
    </div>
  );
}
