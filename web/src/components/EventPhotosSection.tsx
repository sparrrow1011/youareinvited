'use client';

import { useEffect, useRef, useState } from 'react';
import { eventService, photoWallService, type Event, type EventPhoto, type PhotoWallSettings } from '@/lib/api';
import { supportEmail } from '@/lib/site';
import PhotoGallery from '@/components/PhotoGallery';
import PhotoWallCard from '@/components/PhotoWallCard';
import Dialog from '@/components/Dialog';
import './bidden/sharing.css';
import './bidden/photos.css';

/** Photos in each zip: PHOTOS_PER_ZIP in backend/invitations/views.py. */
const PER_ZIP = 25;

export interface EventPhotosSectionProps {
  event: Event;
  photos: EventPhoto[];
  loading: boolean;
  error: string;
  showVenueQr: boolean;
  venueQrBlobUrl: string | null;
  onToggleVenueQr: (open: boolean) => void;
  onDeletePhoto: (photoId: string) => Promise<void>;
  /** Loads the album again quietly, to pick up photos guests just added. */
  onRefresh: () => void;
  onPhotoChange: (photo: EventPhoto) => void;
  /** Opens the upgrade dialog from the paid-feature panel. */
  onUpgrade?: () => void;
}

const STEPS = [
  { icon: 'qr_code_2', title: 'Put the venue QR up', text: 'Print it on a table card or show it on a screen.' },
  { icon: 'photo_camera', title: 'Guests scan and snap', text: 'They open it with their camera and add photos from their phone.' },
  { icon: 'download', title: 'Keep every one', text: 'Photos land here. Download the whole album in one go.' },
];

/**
 * Organizer Photos tab: gallery listing, loading/error states, bulk
 * download, and the venue QR overlay.
 */
export default function EventPhotosSection({
  event,
  photos,
  loading,
  error,
  showVenueQr,
  venueQrBlobUrl,
  onToggleVenueQr,
  onDeletePhoto,
  onRefresh,
  onPhotoChange,
  onUpgrade,
}: EventPhotosSectionProps) {
  const [wall, setWall] = useState<PhotoWallSettings | null>(null);
  const [wallError, setWallError] = useState('');
  // The zip being downloaded, and what the host already has if one fails.
  const [zip, setZip] = useState({ part: 0, of: 0 });
  const got = useRef(new Set<string>());
  const [partway, setPartway] = useState(false);
  const [zipError, setZipError] = useState('');
  const refresh = useRef(onRefresh);
  refresh.current = onRefresh;
  const hasAlbum = Boolean(event.features?.gallery);
  const wallOn = Boolean(wall?.on);

  useEffect(() => {
    if (!hasAlbum) return;
    let current = true;
    photoWallService.settings(event.id)
      .then((data) => { if (current) setWall(data); })
      .catch(() => undefined);  // the album still works without it
    return () => { current = false; };
  }, [event.id, hasAlbum]);

  // During the party the hosts need to see new photos without reloading.
  useEffect(() => {
    if (!wallOn) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      refresh.current();
      photoWallService.settings(event.id).then(setWall).catch(() => undefined);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [event.id, wallOn]);

  const zips = Math.ceil(photos.length / PER_ZIP);

  // A big album comes as several zips, one after another.
  const downloadAll = async () => {
    setZipError('');
    setZip({ part: 1, of: 1 });
    const name = event.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'event';
    try {
      for (; ;) {
        // Look again each time: photos come and go while a big album downloads.
        const left = (await eventService.listPhotosAsOwner(event.id))
          .filter((photo) => !got.current.has(photo.id))
          .sort((a, b) => a.uploaded_at.localeCompare(b.uploaded_at))
          .map((photo) => photo.id);
        if (!left.length) break;
        const part = Math.ceil(got.current.size / PER_ZIP) + 1;
        const of = part - 1 + Math.ceil(left.length / PER_ZIP);
        setZip({ part, of });
        const ids = left.slice(0, PER_ZIP);
        const blob = await eventService.photosZip(event.id, ids);
        if (!blob) continue; // all deleted just now
        ids.forEach((id) => got.current.add(id));
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${name}-photos${of > 1 ? `-${part}` : ''}.zip`;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      got.current.clear();
      setPartway(false);
    } catch {
      setPartway(got.current.size > 0);
      setZipError(got.current.size > 0
        ? 'The download stopped partway. Press the button to carry on with the rest.'
        : 'Could not download the photos. Please try again.');
    } finally {
      setZip({ part: 0, of: 0 });
    }
  };

  const setOnWall = async (photo: EventPhoto, state: 'shown' | 'hidden') => {
    setWallError('');
    try {
      await photoWallService.setPhoto(event.id, photo.id, state);
      onPhotoChange({ ...photo, wall_state: state });
      if (wall?.review && !photo.wall_state) setWall({ ...wall, waiting: Math.max(wall.waiting - 1, 0) });
    } catch {
      setWallError('Could not change that photo. Please try again.');
    }
  };

  if (!event.features?.gallery) {
    return (
      <section aria-labelledby="photos-locked-title" className="ba-ph-locked">
        <div>
          <p className="ba-kicker">Guest photo album</p>
          <h2 id="photos-locked-title" className="ba-ph-locked-h">
            Every guest&apos;s photos, <em>one album</em>
          </h2>
          <p className="ba-ph-locked-sub">
            Guests scan a QR at the venue and add the photos they took. You download them all after the party.
            {onUpgrade ? ' Included with every paid plan for this event.' : ' This feature is not enabled for this event.'}
          </p>
          {onUpgrade ? (
            <button type="button" onClick={onUpgrade} className="ba-ph-locked-btn">
              <span className="material-symbols-outlined" aria-hidden="true">workspace_premium</span>
              Upgrade this event
            </button>
          ) : (
            <a href={`mailto:${supportEmail}`} className="ba-ph-locked-btn">
              Contact us to turn it on
            </a>
          )}
        </div>
        <div className="ba-ph-collage" aria-hidden="true">
          <i /><i /><i /><i /><i />
        </div>
      </section>
    );
  }

  const count = photos.length;

  return (
    <div className="ba-ph">
      <section aria-labelledby="photos-title" className="ba-card ba-sh-sec ba-ph-main">
        <header className="ba-ph-hd">
          <div>
            <p className="ba-kicker">Guest photo album</p>
            <h2 id="photos-title" className="ba-sh-h">
              The <em>album</em>
            </h2>
            <p className="ba-sh-sub">
              {count > 0
                ? `${count} photo${count !== 1 ? 's' : ''} from your guests. Tap one to see it full size.`
                : 'Photos your guests add from the venue QR show up here.'}
              {zips > 1 && ` They download as ${zips} zip files.`}
            </p>
          </div>
          <div className="ba-ph-acts">
            <button type="button" onClick={() => onToggleVenueQr(true)} className="ba-ghost">
              <span className="material-symbols-outlined" aria-hidden="true">qr_code</span>
              Venue QR
            </button>
            {count > 0 && (
              <button type="button" onClick={downloadAll} disabled={zip.part > 0} className="fx-pill ba-sh-btn ba-ph-dl">
                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                {zip.part === 0 && (partway ? 'Download the rest' : 'Download all')}
                {zip.part > 0 && (zip.of > 1 ? `Downloading ${zip.part} of ${zip.of}` : 'Downloading…')}
              </button>
            )}
          </div>
        </header>

        {(error || wallError || zipError) && <p className="ba-sh-err ba-ph-err" role="alert">{error || wallError || zipError}</p>}

        {loading ? (
          <div className="ba-ph-skel" role="status" aria-label="Loading photos">
            {Array.from({ length: 8 }).map((_, i) => <i key={i} />)}
          </div>
        ) : count === 0 ? (
          <div className="ba-ph-empty">
            <span className="ba-ph-empty-icon" aria-hidden="true">
              <span className="material-symbols-outlined">photo_library</span>
            </span>
            <p className="ba-ph-empty-h">No photos yet</p>
            <p className="ba-ph-empty-sub">Put the venue QR where guests can see it, and their photos will collect here.</p>
            <button type="button" onClick={() => onToggleVenueQr(true)} className="fx-pill ba-sh-btn">
              Show venue QR
            </button>
          </div>
        ) : (
          <div className="ba-ph-grid">
            <PhotoGallery photos={photos} onDelete={onDeletePhoto} showUploaderName={wallOn}
              wall={wall?.on ? { review: wall.review, onSet: setOnWall } : undefined} />
          </div>
        )}
      </section>

      <div className="ba-pw-col">
      {wall?.available && <PhotoWallCard eventId={event.id} wall={wall} onChange={setWall} />}
      <aside aria-labelledby="photos-how-title" className="ba-ph-how">
        <p id="photos-how-title" className="ba-kicker">How it works</p>
        <ol className="ba-ph-steps">
          {STEPS.map((step, i) => (
            <li key={step.title} className="ba-ph-step">
              <span className="ba-ph-step-icon" aria-hidden="true">
                <span className="material-symbols-outlined">{step.icon}</span>
              </span>
              <div>
                <p className="ba-ph-step-title">
                  <span className="ba-ph-step-n">{i + 1}</span> {step.title}
                </p>
                <p className="ba-ph-step-text">{step.text}</p>
              </div>
            </li>
          ))}
        </ol>
      </aside>
      </div>

      {showVenueQr && (
        <Dialog
          open={showVenueQr}
          onClose={() => onToggleVenueQr(false)}
          labelledBy="venue-qr-dialog-title"
          describedBy="venue-qr-dialog-description"
          backdropClassName="z-50 flex items-center justify-center bg-black/50 p-4"
          panelClassName="bidden fx ba-app ba-ph-qr"
        >
          <div className="ba-ph-qr-hd">
            <div>
              <p className="ba-kicker">For your venue</p>
              <h3 id="venue-qr-dialog-title" className="ba-ph-qr-h">Venue <em>QR</em></h3>
            </div>
            <button
              type="button"
              onClick={() => onToggleVenueQr(false)}
              aria-label="Close venue QR dialog"
              className="ba-icon-btn"
            >
              <span className="material-symbols-outlined" aria-hidden="true">close</span>
            </button>
          </div>
          <p id="venue-qr-dialog-description" className="ba-ph-qr-sub">
            Display this at your venue. Guests scan it with their camera app, then use their
            personal invite QR to verify check-in.
          </p>
          {venueQrBlobUrl ? (
            <>
              <div className="ba-ph-qr-frame">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={venueQrBlobUrl} alt="Venue QR code" />
              </div>
              <a href={venueQrBlobUrl} download={`${event.name}-photo-qr.png`} className="fx-pill ba-sh-btn ba-ph-qr-save">
                <span className="material-symbols-outlined" aria-hidden="true">download</span>
                Save QR image
              </a>
            </>
          ) : (
            <div className="ba-ph-qr-frame is-loading" role="status" aria-live="polite" aria-label="Loading venue QR code" />
          )}
        </Dialog>
      )}
    </div>
  );
}
