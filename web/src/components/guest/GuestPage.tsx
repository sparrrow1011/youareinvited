'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { invitationService, eventService, resolveMediaUrl, type EventPhoto, type Invitation } from '@/lib/api';
import { signupHref } from '@/lib/signupSource';
import { colourSwatches } from '@/themes/shared';
import LegalFooterLinks from '@/components/LegalFooterLinks';
import HostYourOwn from './HostYourOwn';
import MealPicker, { mealsChosen, sameMeals, type MealChoices } from './MealPicker';
import { rememberInvite } from '@/lib/rememberedInvite';
import GuestWishes from './GuestWishes';
import GuestReveal, { rememberReveal, shouldReveal } from './GuestReveal';
import { greetingName } from '@/lib/greeting';
import { LOOKS, pageColourVars } from '@/themes/colourways';
import './guest.css';

// Loaded only when needed so the guest page stays small on slow phones and data.
const ThemeRenderer = dynamic(() => import('@/components/ThemeRenderer'), {
  loading: () => <div style={{ height: '60vh' }} />,
});
const PhotoGallery = dynamic(() => import('@/components/PhotoGallery'));


type SectionKey = 'top' | 'reply' | 'pass' | 'day' | 'gifts' | 'photos' | 'wishes';

type RsvpForm = {
  attending: boolean;
  guest_count: number;
  meal_preference: string;
  meal_choices: MealChoices;
  allergies: string;
  allergies_consent: boolean;
  needs_parking: boolean;
  needs_hotel_info: boolean;
  note: string;
};

function themeText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function formFrom(invitation: Invitation): RsvpForm {
  return {
    attending: Boolean(invitation.rsvp_responded_at && invitation.rsvp_attending),
    guest_count: invitation.rsvp_guest_count || 1,
    meal_preference: invitation.meal_preference || '',
    meal_choices: invitation.meal_choices || {},
    allergies: invitation.allergies || '',
    allergies_consent: Boolean(invitation.allergies_consent_at),
    needs_parking: invitation.needs_parking || false,
    needs_hotel_info: invitation.needs_hotel_info || false,
    note: invitation.rsvp_note || '',
  };
}

type WalletChoice = { apple: boolean; google: boolean };

/** Which wallet buttons to offer on this device: Apple on iPhone/iPad/Mac,
 *  Google on Android, both elsewhere. Only wallets the server has switched on. */
function walletsForDevice(available: WalletChoice | undefined): WalletChoice {
  const none = { apple: false, google: false };
  if (!available || typeof navigator === 'undefined') return none;
  const ua = navigator.userAgent;
  const isAndroid = /Android/i.test(ua);
  const isApple = /iPhone|iPad|iPod|Macintosh/i.test(ua) && !isAndroid;
  return {
    apple: available.apple && !isAndroid,
    google: available.google && !isApple,
  };
}

function Icon({ name }: { name: string }) {
  return <span className="ms" aria-hidden="true">{name}</span>;
}

/** One event in a celebration, as a tab on the guest's one page (B3). */
export type CelebrationTab = {
  invitationId: string;
  name: string;
  date: string;
  startTime: string | null;
};

/** Turns the guest page into the one page for a whole celebration. */
export type CelebrationView = {
  name: string;
  /** The celebration guest's id: the opening plays once for all their events. */
  guestId: string;
  /** Stands in for the id on shop links, which get shared. */
  guestRef?: string;
  /** The guest's invitation whose theme and card dress the whole page. */
  look: Invitation;
  tabs: CelebrationTab[];
  onSelect: (invitationId: string) => void;
  asoEbis: { id: string; title: string }[];
  /** Removes the guest's details from every event in the celebration. */
  onRemoveDetails: () => Promise<void>;
  detailsRemoved: boolean;
};

function tabWhen(tab: CelebrationTab): string {
  const when = new Date(`${tab.date}T${tab.startTime || '00:00:00'}`);
  const day = when.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  return tab.startTime ? `${day} · ${when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : day;
}

/** "13:00:00" in the guest's own clock style, like the other times on the page. */
function clock(time: string): string {
  const when = new Date(`2000-01-01T${time}`);
  return Number.isNaN(when.getTime()) ? time : when.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

type GuestPageProps = {
  invitation: Invitation;
  /** Set on a celebration guest's one page (/c/…): the events show as tabs. */
  celebration?: CelebrationView;
  onChange?: (updated: Invitation) => void;
  /** Shown inside the host's preview: nothing is saved, tracked or uploaded. */
  preview?: boolean;
  /** Host preview only: change this number to play the opening reveal again. */
  replayReveal?: number;
};

/** The page a guest opens from their link: one layout, dressed by the event's theme. */
export default function GuestPage({ invitation, celebration, onChange, preview = false, replayReveal = 0 }: GuestPageProps) {
  // On a celebration page one invitation dresses the whole page; otherwise the event's own.
  const dress = celebration?.look ?? invitation;
  const revealKey = celebration?.guestId ?? invitation.id;
  const [rsvpForm, setRsvpForm] = useState<RsvpForm>(() => formFrom(invitation));
  // Opening reveal (B2). This page only renders in the browser (the invitation
  // is fetched there), so reading the device's settings up front is safe.
  const [revealing, setRevealing] = useState(() => !preview && shouldReveal({
    invitationId: revealKey,
    themeData: dress.event_theme_data,
    // After the event the page is a thank-you, so there is nothing to open.
    checkedIn: invitation.checked_in || Boolean(invitation.event_is_over),
  }));
  const [held, setHeld] = useState(revealing);
  const [settling, setSettling] = useState(false);
  // Worked out after mounting so the server and browser render the same HTML.
  const [wallets, setWallets] = useState<WalletChoice>({ apple: false, google: false });
  const [walletBusy, setWalletBusy] = useState(false);
  const [walletError, setWalletError] = useState('');
  const [savingRsvp, setSavingRsvp] = useState(false);
  const [rsvpError, setRsvpError] = useState('');
  const [rsvpSaved, setRsvpSaved] = useState(false);
  const [unsaved, setUnsaved] = useState(false);
  const [editing, setEditing] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [fullQr, setFullQr] = useState(false);
  const [copied, setCopied] = useState<'' | 'address' | 'hashtag'>('');
  const [removing, setRemoving] = useState(false);
  const [removeError, setRemoveError] = useState('');
  const [active, setActive] = useState<SectionKey>('top');

  const [photos, setPhotos] = useState<EventPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const rootRef = useRef<HTMLDivElement>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  // The invitation on screen now, so a late reply for another tab is dropped.
  const shownId = useRef(invitation.id);
  shownId.current = invitation.id;
  const sections = useRef<Partial<Record<SectionKey, HTMLElement | null>>>({});

  useEffect(() => {
    if (revealing && !preview) rememberReveal(revealKey);
    // Only on first render: once it has started, it counts as seen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!preview) rememberInvite(invitation.event, invitation.id);
  }, [preview, invitation.event, invitation.id]);

  useEffect(() => {
    if (!preview || replayReveal <= 0) return;
    if (rootRef.current) rootRef.current.scrollTop = 0;
    setSettling(false);
    setHeld(true);
    setRevealing(true);
  }, [preview, replayReveal]);

  useEffect(() => {
    setWallets(preview ? { apple: false, google: false } : walletsForDevice(invitation.wallet));
  }, [preview, invitation.wallet]);

  const addToGoogleWallet = async () => {
    setWalletBusy(true);
    setWalletError('');
    try {
      window.location.href = await invitationService.googleWalletUrl(invitation.id);
    } catch {
      setWalletError('Could not open Google Wallet. Try again, or save the QR instead.');
    } finally {
      setWalletBusy(false);
    }
  };

  // Reset the form when a different guest (or a preview state) is shown, and after
  // "Remove my details", so the form doesn't send the old answers back.
  useEffect(() => {
    setRsvpForm(formFrom(invitation));
    setUnsaved(false);
    setEditing(false);
  }, [invitation.id, invitation.rsvp_responded_at, invitation.rsvp_attending, invitation.rsvp_guest_count,
    invitation.details_removed_at]);

  // A different event's tab: clear messages left over from the last one.
  useEffect(() => {
    setRsvpSaved(false);
    setRsvpError('');
    setMoreOpen(false);
    setWalletError('');
    setUploadError('');
    setPhotos([]);
  }, [invitation.id]);

  const selectTab = (invitationId: string) => {
    if (!celebration || invitationId === invitation.id) return;
    celebration.onSelect(invitationId);
    // Keep the tabs in view when switching from further down the page.
    const tabs = tabsRef.current;
    if (tabs && tabs.getBoundingClientRect().top < 0) tabs.scrollIntoView({ block: 'start' });
  };

  // From the day after (B5) the page turns into the host's thank-you.
  const over = Boolean(invitation.event_is_over);
  const saidYes = Boolean(invitation.rsvp_responded_at && invitation.rsvp_attending);
  // Photos open at check-in, or the day after for guests who said they were coming.
  const galleryOn = Boolean(invitation.event_features?.gallery && (invitation.checked_in || (over && saidYes)));

  useEffect(() => {
    if (preview || !galleryOn) return;
    // A reply for an event whose tab is no longer open is ignored.
    let current = true;
    setPhotosLoading(true);
    eventService.listPhotos(invitation.event, invitation.id)
      .then((list) => { if (current) setPhotos(list); })
      .catch(() => {})
      .finally(() => { if (current) setPhotosLoading(false); });
    return () => { current = false; };
  }, [preview, galleryOn, invitation.event, invitation.id]);

  // Highlight the bottom bar item for the section on screen.
  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const root = preview ? rootRef.current : null;
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const key = visible?.target.getAttribute('data-sec') as SectionKey | null;
        if (key) setActive(key);
      },
      { root, rootMargin: '-35% 0px -50% 0px', threshold: [0, 0.25, 0.5] },
    );
    Object.values(sections.current).forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [preview, invitation.id]);

  const set = (key: SectionKey) => (el: HTMLElement | null) => { sections.current[key] = el; };
  const goTo = (key: SectionKey) => (e: React.MouseEvent) => {
    e.preventDefault();
    sections.current[key]?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  // ── RSVP ────────────────────────────────────────────────────────────────
  const partySize = invitation.party_size || 1;
  const replied = Boolean(invitation.rsvp_responded_at);
  const attending = replied && invitation.rsvp_attending;
  const menu = invitation.event_meal_menu || [];
  const tooManyMeals = menu.length > 0 && mealsChosen(rsvpForm.meal_choices) > rsvpForm.guest_count;
  const mealsChanged = menu.length > 0 && !sameMeals(rsvpForm.meal_choices, invitation.meal_choices || {});

  const saveRsvp = async (nextForm: RsvpForm = rsvpForm): Promise<boolean> => {
    if (preview) return false;
    setRsvpSaved(false);
    if (nextForm.allergies.trim() && !nextForm.allergies_consent) {
      setMoreOpen(true);
      setRsvpError('Tick the box to share your allergies with the host, or clear them.');
      return false;
    }
    setSavingRsvp(true);
    setRsvpError('');
    try {
      // With a menu, guests pick dishes instead of typing a meal. Send only the one they can see.
      const { meal_choices, meal_preference, ...details } = nextForm;
      const updated = await invitationService.rsvp(invitation.id, {
        ...details, ...(menu.length ? { meal_choices } : { meal_preference }),
      });
      onChange?.(updated);
      setRsvpSaved(true);
      setUnsaved(false);
      setEditing(false);
      return true;
    } catch (err) {
      const mealError = (err as { response?: { data?: { meal_choices?: string[] } } })?.response?.data?.meal_choices?.[0];
      if (mealError) {
        // The host changed the menu while this page was open: show the new one.
        const forId = invitation.id;
        const fresh = await invitationService.getById(forId).catch(() => null);
        if (fresh && shownId.current === forId) {
          onChange?.(fresh);
          setRsvpForm((f) => ({ ...f, meal_choices: fresh.meal_choices || {} }));
        }
      }
      setRsvpError(typeof mealError === 'string' ? mealError : 'Could not save your reply. Please try again.');
      return false;
    } finally {
      setSavingRsvp(false);
    }
  };

  const reply = async (yes: boolean) => {
    if (preview) return;
    if (replied) {
      const ok = window.confirm(yes ? 'Change your reply to coming?' : "Change your reply to can't make it?");
      if (!ok) return;
    }
    const nextForm = { ...rsvpForm, attending: yes };
    setRsvpForm(nextForm);
    // Go back to the saved answer if the new one wasn't saved.
    if (!(await saveRsvp(nextForm))) setRsvpForm((f) => ({ ...f, attending: rsvpForm.attending }));
  };

  // "Saved" goes as soon as the guest changes something, and Save stays until they use it.
  const editRsvp = (change: (form: RsvpForm) => RsvpForm) => {
    setRsvpSaved(false);
    setUnsaved(true);
    setRsvpForm(change);
  };

  const changeCount = (delta: number) => {
    editRsvp((f) => ({ ...f, guest_count: Math.min(Math.max(f.guest_count + delta, 1), partySize) }));
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || preview) return;
    if (fileInputRef.current) fileInputRef.current.value = '';
    setUploadError('');
    setUploadingPhoto(true);
    try {
      const forId = invitation.id;
      const newPhoto = await eventService.uploadPhoto(invitation.event, forId, file);
      if (shownId.current === forId) setPhotos((prev) => [newPhoto, ...prev]);
    } catch {
      setUploadError('Could not upload photo. Please try again.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const removeDetails = async () => {
    if (preview) return;
    const ok = window.confirm(
      `Remove your phone number, meal choice, allergies, notes, and any photos or wishes you added${celebration ? ', from every event' : ''}? `
      + 'Your contact details and messages on gifts and aso-ebi orders go too, so the host may not be able to reach you '
      + 'about an order. The host keeps your name so you can still get in at the gate. You will not get messages about '
      + `${celebration ? 'these events' : 'this event'}.`,
    );
    if (!ok) return;
    setRemoving(true);
    setRemoveError('');
    try {
      if (celebration) await celebration.onRemoveDetails();
      else onChange?.(await invitationService.removeMyDetails(invitation.id));
      // Take the guest's own photos off the screen too.
      if (photos.length) {
        const forId = invitation.id;
        eventService.listPhotos(invitation.event, forId)
          .then((list) => { if (shownId.current === forId) setPhotos(list); })
          .catch(() => { if (shownId.current === forId) setPhotos([]); });
      }
    } catch {
      setRemoveError('Could not remove your details. Please try again.');
    } finally {
      setRemoving(false);
    }
  };

  const copy = async (what: 'address' | 'hashtag', value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(what);
      window.setTimeout(() => setCopied(''), 2000);
    } catch {
      // Clipboard can be blocked; the text is still on screen.
    }
  };

  // ── Event facts ─────────────────────────────────────────────────────────
  const look = dress.event_theme && LOOKS.has(dress.event_theme) ? dress.event_theme : 'bidden';
  const themeData = invitation.event_theme_data || {};
  const eventDateTime = new Date(`${invitation.event_date}T${invitation.event_start_time || '00:00:00'}`);
  const msPerDay = 1000 * 60 * 60 * 24;
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0);
  const startOfEvent = new Date(eventDateTime); startOfEvent.setHours(0, 0, 0, 0);
  const daysTo = Math.round((startOfEvent.getTime() - startOfToday.getTime()) / msPerDay);
  const dateLabel = eventDateTime.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const shortDate = eventDateTime.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const timeLabel = invitation.event_start_time
    ? eventDateTime.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : themeText(themeData.time);
  // The event's own venue wins; otherwise use the venue written into the theme.
  const venue = invitation.event_venue_name || (invitation.event_venue_address ? '' : themeText(themeData.location));
  const address = invitation.event_venue_address || '';
  const place = [venue, address].filter(Boolean).join(', ');
  const countdown = daysTo > 1 ? `${daysTo} days to go` : daysTo === 1 ? 'Tomorrow' : daysTo === 0 ? 'Today' : '';
  const remembrance = invitation.event_occasion === 'remembrance';
  const giftPage = invitation.gift_page;
  const giftLinks = invitation.event_gift_links || [];
  // The celebration's list covers the minutes when this page is newer than the API.
  const asoEbis = invitation.aso_ebis ?? celebration?.asoEbis ?? [];
  const shopRef = celebration?.guestRef || invitation.guest_ref;
  const hasGifts = Boolean(giftPage) || giftLinks.length > 0;
  const schedule = invitation.event_schedule_items || [];
  const palette = colourSwatches(themeText(themeData.colours));
  // The event's own dress code wins; otherwise the one written into the theme.
  const dressCode = (invitation.event_dress_code || '').trim() || themeText(themeData.dressCode);
  const qrUrl = invitation.qr_code ? resolveMediaUrl(invitation.qr_code) : '';
  const hostLabel = invitation.show_event_branding && invitation.brand_name ? invitation.brand_name : '';
  const hostLogo = invitation.show_event_branding && invitation.brand_logo_url ? resolveMediaUrl(invitation.brand_logo_url) : '';
  const firstName = greetingName(invitation.name) || 'friend';
  const initials = (invitation.name || '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('');
  const hashtag = invitation.event_hashtag || dress.event_hashtag || '';
  const mapsUrl = invitation.event_google_maps_url
    || (place ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(place)}` : '');
  const pageName = celebration?.name ?? invitation.event_name;
  // Which event a section is about, on a celebration page.
  const forEvent = celebration ? ` · ${invitation.event_name}` : '';

  // The card at the top: the dressing invitation's own facts on a celebration page.
  const dressData = dress.event_theme_data || {};
  const dressDate = new Date(`${dress.event_date}T${dress.event_start_time || '00:00:00'}`);
  const dressShortDate = dressDate.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const dressTime = dress.event_start_time
    ? dressDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
    : themeText(dressData.time);
  const dressPlace = [
    dress.event_venue_name || (dress.event_venue_address ? '' : themeText(dressData.location)),
    dress.event_venue_address || '',
  ].filter(Boolean).join(', ');

  // ── Hero: the theme's invitation, the card image, or a plain bidden card ──
  let hero: ReactNode;
  if (dress.event_theme) {
    hero = (
      <div className="gp-hero-theme">
        <ThemeRenderer
          themeId={dress.event_theme}
          props={{
            // On a celebration page the card carries the celebration's name (often the couple's).
            eventName: pageName,
            inviteeName: dress.name,
            seatNumber: dress.seat_number,
            tag: dress.tag,
            eventDate: dress.event_date,
            themeHeroImage: resolveMediaUrl(dress.event_theme_hero_image),
            themeSecondaryImage: resolveMediaUrl(dress.event_theme_secondary_image),
            ...dressData,
            // The template's own venue and time win; otherwise use what the event already says.
            location: themeText(dressData.location) || dressPlace,
            time: themeText(dressData.time) || dressTime,
          }}
        />
      </div>
    );
  } else if (dress.event_has_template && dress.e_invite_image) {
    // The host's own uploaded design. The plain auto-made card repeats the pass, so it is not shown.
    hero = (
      <div className="gp-hero-img">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={resolveMediaUrl(dress.e_invite_image)} alt={`Invitation to ${pageName}`} />
      </div>
    );
  } else {
    hero = (
      <div className="gp-card" role="img" aria-label={`Invitation to ${pageName}`}>
        <div className="gp-card-moon" />
        <div className="gp-card-arch" />
        <div className="gp-card-ct">
          <p>{over ? 'Thank you' : 'You are invited'}</p>
          <p className="gp-card-name">{pageName}</p>
          <small>{celebration ? `${celebration.tabs.length} events` : dressShortDate}</small>
        </div>
      </div>
    );
  }

  const showForm = !replied || editing;
  const wishesOn = Boolean(invitation.event_wishes_mode && invitation.event_wishes_mode !== 'off');
  const wishesPublic = wishesOn ? ` Other guests can read ${remembrance ? 'your tribute' : 'what you write in the guestbook'}.` : '';
  const wishesNav = { key: 'wishes' as const, icon: remembrance ? 'local_florist' : 'edit_note', label: remembrance ? 'Tributes' : 'Wishes' };
  const navItems: { key: SectionKey; icon: string; label: string }[] = over ? [
    { key: 'top', icon: 'favorite', label: 'Thanks' },
    ...(galleryOn ? [{ key: 'photos' as const, icon: 'photo_library', label: 'Photos' }] : []),
    ...(wishesOn ? [wishesNav] : []),
    ...(hasGifts ? [{ key: 'gifts' as const, icon: remembrance ? 'volunteer_activism' : 'redeem', label: remembrance ? 'Support' : 'Gifts' }] : []),
  ] : [
    { key: 'top', icon: 'mail', label: 'Invite' },
    { key: 'reply', icon: 'event_available', label: 'Reply' },
    ...(qrUrl ? [{ key: 'pass' as const, icon: 'qr_code_2', label: 'Pass' }] : []),
    { key: 'day', icon: 'location_on', label: 'Venue' },
    ...(hasGifts ? [{ key: 'gifts' as const, icon: remembrance ? 'volunteer_activism' : 'redeem', label: remembrance ? 'Support' : 'Gifts' }] : []),
  ];
  // The bottom bar fits five; before the event the guestbook takes a place only if there is one.
  if (!over && wishesOn && navItems.length < 5) navItems.push(wishesNav);

  const markLetter = hostLogo
    ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={hostLogo} alt="" />
    : (hostLabel || pageName || 'b').trim()[0]?.toUpperCase();
  const note = themeText(themeData.note);
  const scripture = themeText(themeData.scripture);
  const scriptureRef = themeText(themeData.scriptureRef);
  const music = themeText(themeData.music);
  const reception = [themeText(themeData.reception), themeText(themeData.receptionTime)].filter(Boolean).join(' · ');
  const minister = themeText(themeData.minister);
  const pickup = themeText(themeData.pickup);
  // Remembrance and Gala write their order of events as "what | when | where" lines.
  const programme = themeText(themeData.programme)
    .split('\n')
    .map((line) => line.split('|').map((part) => part.trim()))
    .filter((parts) => parts[0])
    .map(([title, when = '', where = '']) => ({ title, when, where }));
  const thankYou = (invitation.event_thank_you_message || '').trim() || (
    remembrance
      ? 'Thank you for standing with our family. Your presence and kind words meant more than we can say.'
      : invitation.rsvp_responded_at && !invitation.rsvp_attending
        ? 'Thank you for thinking of us. You were missed, and we hope to see you next time.'
        : 'Thank you for celebrating with us. Having you there made the day.'
  );
  const secondImage = invitation.event_theme_secondary_image ? resolveMediaUrl(invitation.event_theme_secondary_image) : '';

  // ── Photos: after check-in, or the day after for guests who came (gallery plans only) ──
  const photosSection = galleryOn && (
    <section className="gp-sec" ref={over ? set('photos') : undefined} data-sec={over ? 'photos' : undefined}>
      <div className="gp-box">
        <p className="gp-k">{over ? 'Photos from the day' : 'Photos'}</p>
        <h2 className="gp-h">
          {photos.length > 0
            ? `${photos.length} photo${photos.length === 1 ? '' : 's'}${over ? '' : ' so far'}`
            : over ? 'Add your photos' : 'Share the day'}
        </h2>
        {over && (
          <p className="gp-p">
            {photos.length > 0
              ? 'Took some pictures? Add yours so everyone can see the day from your side.'
              : 'Be the first to share. Add the pictures you took so everyone can relive the day.'}
          </p>
        )}
        <div className="gp-photos">
          {photosLoading ? <div className="gp-spin" /> : <PhotoGallery photos={photos} showUploaderName />}
        </div>
        <label className="gp-up" style={{ cursor: uploadingPhoto || preview ? 'default' : 'pointer', opacity: uploadingPhoto ? 0.6 : 1 }}>
          <input ref={fileInputRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only"
            onChange={handlePhotoUpload} disabled={uploadingPhoto || preview} />
          <Icon name="add_a_photo" />
          {uploadingPhoto ? 'Uploading…' : over ? 'Add your photos' : 'Add a photo'}
        </label>
        {invitation.event_photo_wall_on && (
          <p className="gp-small">Photos you add can also show on the big screen at the venue, with your name.</p>
        )}
        {uploadError && <p className="gp-err" role="alert">{uploadError}</p>}
      </div>
    </section>
  );

  const wishesSection = wishesOn && (
    <section className="gp-sec" ref={set('wishes')} data-sec="wishes">
      <GuestWishes key={invitation.id} invitation={invitation} remembrance={remembrance} forEvent={forEvent} preview={preview} />
    </section>
  );

  return (
    <div ref={rootRef} className={`gp${preview ? ' is-preview' : ''}${preview && (fullQr || revealing) ? ' is-locked' : ''}`} data-look={look}
      style={pageColourVars(look, dress.event_theme_data?.colourway)}>
      {revealing && (
        <GuestReveal
          look={look}
          eventName={pageName}
          guestName={invitation.name}
          detail={themeText(dressData.age)}
          onLeave={() => { setSettling(true); setHeld(false); }}
          onDone={() => setRevealing(false)}
        />
      )}
      <div className={`gp-col${held ? ' is-held' : ''}${settling ? ' is-settling' : ''}`}>
        {/* Wide screens: a website bar. Phones use the bottom bar instead. */}
        <nav className="gp-nav" aria-label="Invitation">
          <a className="gp-nav-brand" href="#top" onClick={goTo('top')}>
            <i>{markLetter}</i>
            <span>{hostLabel || pageName}</span>
          </a>
          <div className="gp-nav-links">
            {navItems.filter((item) => item.key !== 'top').map((item) => (
              <a key={item.key} href={`#${item.key}`} className={active === item.key ? 'on' : ''} onClick={goTo(item.key)}>{item.label}</a>
            ))}
          </div>
          {hashtag && <span className="gp-hash">{hashtag}</span>}
          {over
            ? galleryOn && <a className="gp-nav-cta" href="#photos" onClick={goTo('photos')}>Photos</a>
            : <a className="gp-nav-cta" href="#reply" onClick={goTo('reply')}>{replied ? 'Your reply' : 'Reply'}</a>}
        </nav>

        <header className="gp-top">
          <div className="gp-host">
            <i>{markLetter}</i>
            <span>
              {hostLabel ? (invitation.brand_by === 'planner' ? 'Planned by' : 'Hosted by') : over ? 'Thank you' : 'You are invited'}
              <b>{hostLabel || pageName}</b>
            </span>
          </div>
          {hashtag && <span className="gp-hash">{hashtag}</span>}
        </header>

        <section className="gp-stage" ref={set('top')} data-sec="top">
          <div className="gp-stage-in">
            <div className="gp-hero">{hero}</div>
            <div className="gp-intro">
              <p className="gp-dear">{over ? `Thank you, ${firstName}` : `Dear ${firstName}`}</p>
              <h1 className="gp-name">{pageName}</h1>
              {over ? (
                <>
                  <p className="gp-when gp-thanks">{thankYou}</p>
                  {galleryOn && (
                    <div className="gp-intro-acts">
                      <a className="gp-intro-cta" href="#photos" onClick={goTo('photos')}>
                        {photos.length > 0 ? 'See the photos' : 'Add your photos'}<Icon name="arrow_downward" />
                      </a>
                    </div>
                  )}
                </>
              ) : (<>
              <p className="gp-when">
                {celebration ? (
                  celebration.tabs.length === 1
                    ? `You are invited to the ${invitation.event_name}.`
                    : `You are invited to ${celebration.tabs.length} events.`
                ) : (
                  <>{dateLabel}{timeLabel ? ` · ${timeLabel}` : ''}{venue ? <><br />{venue}</> : null}</>
                )}
              </p>
              <div className="gp-intro-acts">
                {countdown && <span className="gp-count"><Icon name="hourglass_top" />{countdown}{forEvent}</span>}
                <a className="gp-intro-cta" href="#reply" onClick={goTo('reply')}>
                  {replied ? 'See your reply' : 'Reply now'}<Icon name="arrow_downward" />
                </a>
              </div>
              </>)}
            </div>
          </div>
        </section>

        {celebration && celebration.tabs.length > 1 && (
          <div className="gp-tabs" ref={tabsRef} role="tablist" aria-label="Your events">
            {celebration.tabs.map((tab) => (
              <button
                key={tab.invitationId}
                type="button"
                role="tab"
                id={`gp-tab-${tab.invitationId}`}
                aria-selected={tab.invitationId === invitation.id}
                aria-controls="gp-event"
                className={tab.invitationId === invitation.id ? 'on' : ''}
                onClick={() => selectTab(tab.invitationId)}
              >
                <b>{tab.name}</b>
                <small>{tabWhen(tab)}</small>
              </button>
            ))}
          </div>
        )}

        <div
          className="gp-main"
          {...(celebration && celebration.tabs.length > 1
            ? { id: 'gp-event', role: 'tabpanel', 'aria-labelledby': `gp-tab-${invitation.id}` }
            : {})}
        >
        <div className="gp-left">
        {/* After the event the photos lead the page (B5). */}
        {over && photosSection}
        {over && !galleryOn && wishesSection}

        {!over && (<>
        {/* ── Reply ── */}
        <section className="gp-sec" ref={set('reply')} data-sec="reply">
          <div className="gp-box">
            {showForm && !replied ? (
              <>
                <p className="gp-k">Your reply{forEvent}</p>
                <h2 className="gp-h">Will you come?</h2>
                <p className="gp-p">
                  {partySize > 1 ? `Your invitation admits ${partySize} people.` : 'Let the host know so they can plan for you.'}
                </p>
                <div className="gp-yn">
                  <button type="button" className="yes" onClick={() => reply(true)} disabled={savingRsvp || preview}>
                    {savingRsvp && rsvpForm.attending ? 'Saving…' : "Yes, I'll come"}
                  </button>
                  <button type="button" onClick={() => reply(false)} disabled={savingRsvp || preview}>
                    {"Can't make it"}
                  </button>
                </div>
              </>
            ) : (
              <>
                <div className={`gp-done${attending ? '' : ' is-no'}`}>
                  <i><Icon name={attending ? 'check' : 'close'} /></i>
                  <div>
                    <b>{attending ? "You're coming" : "You can't make it"}</b>
                    <small>
                      {attending
                        ? `${invitation.rsvp_guest_count || 1} of ${partySize} ${partySize === 1 ? 'place' : 'places'}`
                        : 'The host has your reply. Thank you for letting them know.'}
                    </small>
                  </div>
                  <button type="button" className="gp-change" onClick={() => setEditing((v) => !v)} disabled={preview}>
                    {editing ? 'Close' : 'Change'}
                  </button>
                </div>

                {editing && (
                  <div className="gp-yn">
                    <button type="button" className={attending ? 'yes' : ''} onClick={() => reply(true)} disabled={savingRsvp || attending}>
                      {"Yes, I'll come"}
                    </button>
                    <button type="button" className={!attending ? 'yes' : ''} onClick={() => reply(false)} disabled={savingRsvp || !attending}>
                      {"Can't make it"}
                    </button>
                  </div>
                )}

                {attending && (
                  <>
                    {partySize > 1 && (
                      <div className="gp-step">
                        <div>
                          <b>How many of you?</b>
                          <small>Up to {partySize}</small>
                        </div>
                        <div className="gp-qty">
                          <button type="button" aria-label="One fewer" onClick={() => changeCount(-1)} disabled={preview || rsvpForm.guest_count <= 1}><Icon name="remove" /></button>
                          <span aria-live="polite">{rsvpForm.guest_count}</span>
                          <button type="button" aria-label="One more" onClick={() => changeCount(1)} disabled={preview || rsvpForm.guest_count >= partySize}><Icon name="add" /></button>
                        </div>
                      </div>
                    )}

                    {menu.length > 0 && (
                      <MealPicker
                        menu={menu}
                        choices={rsvpForm.meal_choices}
                        people={rsvpForm.guest_count}
                        disabled={preview || savingRsvp}
                        onChange={(meal_choices) => {
                          editRsvp((f) => ({ ...f, meal_choices }));
                        }}
                      />
                    )}

                    <button type="button" className="gp-more" aria-expanded={moreOpen} onClick={() => setMoreOpen((v) => !v)}>
                      {menu.length > 0 ? 'Allergies and a note for the host' : 'Food, allergies and a note for the host'}
                      <Icon name="expand_more" />
                    </button>
                    {moreOpen && (
                      <div className="gp-form">
                        {menu.length === 0 && (
                          <label>
                            Meal choice
                            <input type="text" value={rsvpForm.meal_preference} placeholder="e.g. Chicken, vegetarian" maxLength={120} disabled={preview}
                              onChange={(e) => editRsvp((f) => ({ ...f, meal_preference: e.target.value }))} />
                          </label>
                        )}
                        <label>
                          Allergies
                          <input type="text" value={rsvpForm.allergies} placeholder="Anything the kitchen should know" maxLength={500} disabled={preview}
                            onChange={(e) => editRsvp((f) => ({
                              ...f,
                              allergies: e.target.value,
                              allergies_consent: e.target.value.trim() ? f.allergies_consent : false,
                            }))} />
                        </label>
                        {rsvpForm.allergies.trim() && (
                          <label className="gp-check">
                            <input type="checkbox" checked={rsvpForm.allergies_consent} disabled={preview}
                              onChange={(e) => editRsvp((f) => ({ ...f, allergies_consent: e.target.checked }))} />
                            <span>
                              I agree to share my allergies with the host and their team so they can plan my food. This is
                              health information, and I can clear it here at any time.
                            </span>
                          </label>
                        )}
                        <label>
                          Note for the host
                          <textarea value={rsvpForm.note} placeholder="Optional" disabled={preview}
                            onChange={(e) => editRsvp((f) => ({ ...f, note: e.target.value }))} />
                        </label>
                        <label className="gp-check">
                          <input type="checkbox" checked={rsvpForm.needs_parking} disabled={preview}
                            onChange={(e) => editRsvp((f) => ({ ...f, needs_parking: e.target.checked }))} />
                          I need parking information
                        </label>
                        <label className="gp-check">
                          <input type="checkbox" checked={rsvpForm.needs_hotel_info} disabled={preview}
                            onChange={(e) => editRsvp((f) => ({ ...f, needs_hotel_info: e.target.checked }))} />
                          I need hotel information
                        </label>
                      </div>
                    )}
                    {(moreOpen || unsaved || mealsChanged || rsvpForm.guest_count !== (invitation.rsvp_guest_count || 1)) && (
                      <div className="gp-form">
                        <button type="button" className="gp-save" onClick={() => saveRsvp()} disabled={savingRsvp || preview || tooManyMeals}>
                          {savingRsvp ? 'Saving…' : 'Save'}
                        </button>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {rsvpSaved && !rsvpError && <p className="gp-p" role="status">Saved. The host can see your reply.</p>}
            {rsvpError && <p className="gp-err" role="alert">{rsvpError}</p>}
          </div>
        </section>
        {/* Right after replying only, so the entry pass stays at the top on later visits (C1). */}
        {rsvpSaved && !rsvpError && !remembrance && (
          <HostYourOwn place="guest_reply" guestId={invitation.id} eventId={invitation.event} />
        )}

        {/* ── Entry pass ── */}
        {qrUrl && (
          <section className="gp-sec" ref={set('pass')} data-sec="pass">
            <div className={`gp-pass${invitation.checked_in ? ' is-in' : ''}`}>
              <span className="gp-orn gp-orn-stripe" />
              <span className="gp-orn gp-orn-dots" />
              <div className="gp-pass-hd">
                <div>
                  <p className="gp-k">Entry pass{forEvent}</p>
                  <h2>{invitation.name}</h2>
                </div>
                <div className="gp-pass-admit">
                  Admits
                  <b>{partySize}</b>
                </div>
              </div>
              <div className="gp-pass-cut" />
              <div className="gp-pass-qr">
                <div className="gp-qr">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrUrl} alt="Your entry QR code" />
                </div>
                <div className="gp-pass-meta">
                  {invitation.table_number && <div>Table<b>{invitation.table_number}</b></div>}
                  {invitation.seat_number && <div>Seat<b>{invitation.seat_number}</b></div>}
                  {invitation.group_label && <div>Group<b>{invitation.group_label}</b></div>}
                  {invitation.tag && <div>Guest<b>{invitation.tag}</b></div>}
                  {!invitation.table_number && !invitation.seat_number && !invitation.group_label && !invitation.tag && (
                    <div>Date<b>{shortDate}</b></div>
                  )}
                </div>
                <span className="gp-orn gp-orn-mono">{initials}</span>
                <span className="gp-orn gp-orn-star"><Icon name="star" /></span>
              </div>
              {invitation.checked_in ? (
                <span className="gp-pass-in">
                  <Icon name="check_circle" />
                  Checked in{invitation.checked_in_at ? ` at ${new Date(invitation.checked_in_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}
                  {invitation.arrived_count ? ` · ${invitation.arrived_count} arrived` : ''}
                </span>
              ) : (
                <p className="gp-pass-ft">
                  <Icon name="info" />
                  Show this at the gate. Take a screenshot or keep this page open in case the signal is weak.
                </p>
              )}
            </div>
            {!invitation.checked_in && (
              <div className="gp-pass-save">
                <a href={qrUrl} target="_blank" rel="noreferrer" download><Icon name="download" />Save QR</a>
                <button type="button" onClick={() => { if (preview && rootRef.current) rootRef.current.scrollTop = 0; setFullQr(true); }}><Icon name="fullscreen" />Full screen</button>
              </div>
            )}
            {!invitation.checked_in && (wallets.apple || wallets.google) && (
              <div className={`gp-pass-save gp-pass-wallet${wallets.apple && wallets.google ? '' : ' is-one'}`}>
                {wallets.apple && (
                  <a href={invitationService.appleWalletUrl(invitation.id)}><Icon name="wallet" />Add to Apple Wallet</a>
                )}
                {wallets.google && (
                  <button type="button" onClick={addToGoogleWallet} disabled={walletBusy}>
                    <Icon name="wallet" />{walletBusy ? 'Opening…' : 'Add to Google Wallet'}
                  </button>
                )}
              </div>
            )}
            {walletError && <p className="gp-err" role="alert">{walletError}</p>}
          </section>
        )}
        </>)}

        </div>
        <div className="gp-right">
        {/* ── A note from the host (Joy's "our story") ── */}
        {!over && (note || scripture || secondImage) && (
          <section className="gp-sec">
            <div className="gp-box gp-note">
              <p className="gp-k">{remembrance ? 'From the family' : 'A note from the host'}</p>
              {note && <p className="gp-note-text">{note}</p>}
              {scripture && (
                <blockquote className="gp-quote">
                  “{scripture}”
                  {scriptureRef && <cite>{scriptureRef}</cite>}
                </blockquote>
              )}
              {secondImage && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img src={secondImage} alt="" className="gp-note-img" />
              )}
            </div>
          </section>
        )}

        {/* ── The day ── */}
        {!over && (
        <section className="gp-sec" ref={set('day')} data-sec="day">
          <div className="gp-box">
            <p className="gp-k">{celebration ? invitation.event_name : 'The day'}</p>
            <h2 className="gp-h">{remembrance ? 'Where and when' : 'Where to be'}</h2>
            <div className="gp-row">
              <Icon name="calendar_month" />
              <div>
                <b>{dateLabel}</b>
                {timeLabel && <span>{invitation.event_start_time ? `Starts ${timeLabel}` : timeLabel}</span>}
              </div>
            </div>
            {place && (
              <div className="gp-row">
                <Icon name="location_on" />
                <div>
                  <b>{venue || address}</b>
                  {venue && address && <span>{address}</span>}
                  <div className="gp-map">
                    {mapsUrl && <a className="dark" href={mapsUrl} target="_blank" rel="noreferrer"><Icon name="map" />Directions</a>}
                    <button type="button" onClick={() => copy('address', place)}>
                      <Icon name={copied === 'address' ? 'check' : 'content_copy'} />{copied === 'address' ? 'Copied' : 'Copy address'}
                    </button>
                  </div>
                </div>
              </div>
            )}
            {invitation.event_parking_info && (
              <div className="gp-row"><Icon name="local_parking" /><div><b>Parking</b><span>{invitation.event_parking_info}</span></div></div>
            )}
            {invitation.event_hotel_info && (
              <div className="gp-row"><Icon name="hotel" /><div><b>Where to stay</b><span>{invitation.event_hotel_info}</span></div></div>
            )}
            {invitation.event_travel_note && (
              <div className="gp-row"><Icon name="directions_car" /><div><b>Getting there</b><span>{invitation.event_travel_note}</span></div></div>
            )}
            {minister && (
              <div className="gp-row"><Icon name="church" /><div><b>Officiating</b><span>{minister}</span></div></div>
            )}
            {pickup && (
              <div className="gp-row"><Icon name="schedule" /><div><b>Pick-up</b><span>{pickup}</span></div></div>
            )}
            {reception && (
              <div className="gp-row"><Icon name="restaurant" /><div><b>Reception</b><span>{reception}</span></div></div>
            )}
            {music && (
              <div className="gp-row"><Icon name="music_note" /><div><b>Music</b><span>{music}</span></div></div>
            )}
            {(palette.length > 0 || dressCode) && (
              <div className="gp-row">
                <Icon name="checkroom" />
                <div>
                  <b>{palette.length > 0 ? `Colours of the day${themeText(themeData.colours) ? `: ${themeText(themeData.colours)}` : ''}` : 'What to wear'}</b>
                  {dressCode && <span>{dressCode}</span>}
                  {palette.length > 0 && (
                    <div className="gp-sw">{palette.map((hex) => <i key={hex} style={{ background: hex }} />)}</div>
                  )}
                </div>
              </div>
            )}
            {schedule.length === 0 && programme.length > 0 && (
              <>
                <div className="gp-row" style={{ paddingBottom: 0 }}>
                  <Icon name="schedule" />
                  <div><b>Order of events</b></div>
                </div>
                <ol className="gp-tl is-loose">
                  {programme.map((item, index) => (
                    <li key={`${item.title}-${index}`}>
                      <time>{item.when}</time>
                      <div>
                        <b>{item.title}</b>
                        {item.where && <span>{item.where}</span>}
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
            {schedule.length > 0 && (
              <>
                <div className="gp-row" style={{ paddingBottom: 0 }}>
                  <Icon name="schedule" />
                  <div><b>Order of the day</b></div>
                </div>
                <ol className="gp-tl">
                  {schedule.map((item) => (
                    <li key={`${item.time}-${item.title}`}>
                      <time>{clock(item.time)}</time>
                      <div>
                        <b>{item.title}</b>
                        {item.description && <span>{item.description}</span>}
                      </div>
                    </li>
                  ))}
                </ol>
              </>
            )}
          </div>
        </section>
        )}

        {/* ── Aso-ebi ── */}
        {!over && asoEbis.length > 0 && (
          <section className="gp-sec">
            <div className="gp-box">
              <p className="gp-k">Aso-ebi</p>
              <h2 className="gp-h">Order the fabric for the day</h2>
              {asoEbis.map((aso) => (
                <a key={aso.id} className="gp-gift" href={`/a/${aso.id}${shopRef ? `?ref=${shopRef}` : ''}`}>
                  <Icon name="checkroom" />
                  <div><b>{aso.title}</b></div>
                  <span className="go"><Icon name="arrow_forward" /></span>
                </a>
              ))}
            </div>
          </section>
        )}

        {/* ── Gifts ── */}
        {hasGifts && (
          <section className="gp-sec" ref={set('gifts')} data-sec="gifts">
            <div className="gp-box">
              <p className="gp-k">{remembrance ? 'Support the family' : 'Gifts'}</p>
              <h2 className="gp-h">
                {giftPage && giftLinks.length === 0 ? giftPage.title : remembrance ? 'Ways to support the family' : 'If you would like to give'}
              </h2>
              {giftPage && (
                <a className="gp-gift" href={`/g/${giftPage.id}${invitation.guest_ref ? `?ref=${invitation.guest_ref}` : ''}`}>
                  <Icon name={remembrance ? 'volunteer_activism' : 'redeem'} />
                  <div>
                    <b>{remembrance ? 'Support the family' : 'Send a gift'}</b>
                    <small>{remembrance ? 'A contribution, with a message for the family' : 'Cash or towards the wishlist, with a message'}</small>
                  </div>
                  <span className="go"><Icon name="arrow_forward" /></span>
                </a>
              )}
              {giftLinks.map((link) => (
                <a key={link.id ?? `${link.title}-${link.url}`} className="gp-gift" href={link.url} target="_blank" rel="noreferrer">
                  <Icon name="link" />
                  <div>
                    <b>{link.title}</b>
                    {link.description && <small>{link.description}</small>}
                  </div>
                  <span className="go"><Icon name="open_in_new" /></span>
                </a>
              ))}
            </div>
          </section>
        )}

        {(!over || galleryOn) && wishesSection}
        {!over && photosSection}

        </div>
        </div>

        <div className="gp-after">
        {over && !remembrance && (
          <HostYourOwn place="guest_thanks" guestId={invitation.id} eventId={invitation.event} preview={preview} />
        )}
        {/* ── Hashtag ── */}
        {hashtag && (
          <section className="gp-sec">
            <div className="gp-box" style={{ textAlign: 'center' }}>
              <p className="gp-k">Share your photos with</p>
              <p className="gp-tag">{hashtag}</p>
              <button type="button" className="gp-ghost" onClick={() => copy('hashtag', hashtag)}>
                <Icon name={copied === 'hashtag' ? 'check' : 'content_copy'} />{copied === 'hashtag' ? 'Copied' : 'Copy hashtag'}
              </button>
            </div>
          </section>
        )}

        {/* ── Your details (NDPA) ── */}
        <section className="gp-sec">
          <div className="gp-box">
            <p className="gp-k">Your details</p>
            <p className="gp-p">
              {celebration
                ? (celebration.detailsRemoved
                  ? 'You removed your details from every event. The host keeps your name for the gate. If you have added '
                    + 'anything since, you can remove that too. Gifts and aso-ebi orders can also be cleared from their own page.'
                  : 'The host added your name and phone number to send you this invitation. Your replies, meal choices, '
                    + `allergies and notes are shared only with the host and their team.${wishesPublic}`)
                : invitation.details_removed_at
                ? 'You removed your details. The host keeps your name for the gate. If you have added anything since, such '
                  + 'as a note, a photo or a wish, you can remove that too. Gifts and aso-ebi orders can also be cleared from their own page.'
                : 'The host added your name and phone number to send you this invitation. Your reply, meal choice, '
                  + `allergies and notes are shared only with the host and their team for this event.${wishesPublic}`}
            </p>
            <button type="button" className="gp-ghost" onClick={removeDetails} disabled={removing || preview}>
              <Icon name="person_remove" />
              {removing ? 'Removing…' : (celebration ? celebration.detailsRemoved : invitation.details_removed_at) ? 'Remove again' : 'Remove my details'}
            </button>
            <p className="gp-small">See our <Link href="/privacy">Privacy Policy</Link>.</p>
            {removeError && <p className="gp-err" role="alert">{removeError}</p>}
          </div>
        </section>
        </div>

        <footer className="gp-foot">
          <b>bidden</b>
          <Link href={signupHref('guest_page', invitation.event)}>
            Planning an event? Create your own
          </Link>
          {!preview && <LegalFooterLinks className="text-xs font-medium" />}
        </footer>
      </div>

      <nav className="gp-dock" aria-label="Sections">
        {navItems.map((item) => (
          <a key={item.key} href={`#${item.key}`} className={active === item.key ? 'on' : ''} onClick={goTo(item.key)}>
            <Icon name={item.icon} />{item.label}
          </a>
        ))}
      </nav>

      {fullQr && qrUrl && (
        <div className="gp-full" role="dialog" aria-modal="true" aria-label="Entry QR code">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qrUrl} alt="Your entry QR code" />
          <b>{invitation.name}</b>
          <small>Admits {partySize}{invitation.table_number ? ` · Table ${invitation.table_number}` : ''}</small>
          <button type="button" onClick={() => setFullQr(false)} autoFocus>Done</button>
        </div>
      )}
    </div>
  );
}
