'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { isAxiosError } from 'axios';
import { eventService, invitationService, authService, billingService, isGuestLimitError, api, type SendChannel, type ChecklistTab, type EventChecklist, canManageEvent, ROLE_LABELS, Event, Invitation, InvitationStats, AuthUser, EventPhoto, EventGiftLink } from '@/lib/api';
import AppTopBar from '@/components/bidden/AppTopBar';
import '@/components/bidden/solo.css';
import '@/components/bidden/event.css';
import ZoneEditor, { Zones } from '@/components/ZoneEditor';
import VerificationBanner from '@/components/VerificationBanner';
import { resolveMediaUrl } from '@/lib/api';
import ThemePicker from '@/components/ThemePicker';
import InvitationPreviewModal from '@/components/InvitationPreviewModal';
import BulkWhatsAppModal from '@/components/BulkWhatsAppModal';
import Dialog from '@/components/Dialog';
import EventDesignSection from '@/components/EventDesignSection';
import PrintCardsPanel from '@/components/PrintCardsPanel';
import FormField from '@/components/FormField';
import EventGuestAppSection from '@/components/EventGuestAppSection';
import EventMealsSection from '@/components/EventMealsSection';
import EventGuestsSection from '@/components/EventGuestsSection';
import EventPhotosSection from '@/components/EventPhotosSection';
import EventWishesSection from '@/components/EventWishesSection';
import EventSharingSection from '@/components/EventSharingSection';
import EventPlanCard from '@/components/EventPlanCard';
import UpgradeDialog from '@/components/UpgradeDialog';
import EventTeamSection from '@/components/EventTeamSection';
import EventRemindersSection from '@/components/EventRemindersSection';
import EventGatesSection from '@/components/EventGatesSection';
import EventHomeSection from '@/components/EventHomeSection';
import AsoEbiList from '@/components/AsoEbiList';
import GiftPageCard from '@/components/GiftPageCard';
import GuestConsentDialog from '@/components/GuestConsentDialog';

/** Tabs in the order an event is planned. `step` is the checklist step that ticks the tab. */
const EVENT_TABS = [
  { id: 'home', label: 'Overview', step: null, description: 'Where this event stands and the next thing to do.' },
  { id: 'design', label: 'Design', step: 'design', description: 'Template uploads, zones, and guest-facing styling.' },
  { id: 'guest_app', label: 'Guest page', step: 'details', description: 'Venue, schedule and travel details on each guest\'s page.' },
  { id: 'guests', label: 'Guests', step: 'send', description: 'Guest list, imports, sending and invitation previews.' },
  { id: 'reminders', label: 'Reminders', step: 'reminders', description: "One automatic WhatsApp or SMS reminder to guests who haven't replied." },
  { id: 'sharing', label: 'Gate & sharing', step: 'gate', description: 'Gate PIN, gates and arrivals, and the WhatsApp message.' },
  { id: 'meals', label: 'Meals', step: null, description: 'The menu guests choose from, and the counts for your caterer.' },
  { id: 'photos', label: 'Photos', step: null, description: 'Guest photo gallery, venue QR, and album download.' },
  { id: 'wishes', label: 'Wishes', step: null, description: 'The guestbook: messages your guests leave on their page.' },
  { id: 'aso_ebi', label: 'Aso-ebi', step: null, description: 'Fabric orders, payments and the collection list.' },
  { id: 'gifts', label: 'Gifts', step: null, description: 'Cash gifts, the wishlist and your thank-you list.' },
  { id: 'team', label: 'Team', step: 'team', description: 'Co-hosts, planners and ushers who help run this event.' },
] as const;

const formatEventDay = (date?: string) => {
  const parsed = date ? new Date(`${date}T00:00:00`) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return date || 'Date to be set';
  return new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' }).format(parsed);
};

const formatStartTime = (time?: string | null) => {
  if (!time) return '';
  const [h, m] = time.split(':').map(Number);
  if (Number.isNaN(h)) return time;
  const d = new Date();
  d.setHours(h, m || 0, 0, 0);
  return new Intl.DateTimeFormat('en-GB', { hour: 'numeric', minute: '2-digit', hour12: true }).format(d).replace(' ', '').toLowerCase();
};

const countdownText = (date?: string) => {
  const parsed = date ? new Date(`${date}T00:00:00`) : null;
  if (!parsed || Number.isNaN(parsed.getTime())) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const days = Math.round((parsed.getTime() - today.getTime()) / 86_400_000);
  if (days < 0) return 'Past event';
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `${days} days to go`;
};

type EventTab = (typeof EVENT_TABS)[number]['id'];
const INVITATIONS_PAGE_SIZE = 20;
type RSVPFilter = '' | 'attending' | 'not_attending' | 'no_response';
type CheckInStatusFilter = '' | 'checked_in' | 'pending';
type OpenStatusFilter = '' | 'opened' | 'not_opened';
type GuestAppTemplate = 'classic' | 'spotlight';

export default function EventPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [event, setEvent] = useState<Event | null>(null);
  const [invitations, setInvitations] = useState<Invitation[]>([]);
  const [stats, setStats] = useState<InvitationStats | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [formData, setFormData] = useState({ name: '', seat_number: '', tag: '', phone_number: '', party_size: '1' });
  const [guestFormError, setGuestFormError] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [previewingInvitation, setPreviewingInvitation] = useState<Pick<Invitation, 'id' | 'name'> | null>(null);
  const [error, setError] = useState('');
  const [savingGuest, setSavingGuest] = useState(false);

  const [showCsvModal, setShowCsvModal] = useState(false);
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [csvPreview, setCsvPreview] = useState<{ name: string; seat_number: string; tag: string }[]>([]);
  const [csvRowCount, setCsvRowCount] = useState(0);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvResult, setCsvResult] = useState<{ created: number; errors: string[]; warnings?: string[] } | null>(null);
  const [generatingImages, setGeneratingImages] = useState(false);
  const [imageProgress, setImageProgress] = useState({ done: 0, total: 0 });
  const [imageFailures, setImageFailures] = useState(0);
  const [showUpgrade, setShowUpgrade] = useState(false);
  const [upgradeReason, setUpgradeReason] = useState<string | undefined>();
  const [paymentNotice, setPaymentNotice] = useState<{ tone: 'success' | 'info' | 'error'; text: string } | null>(null);
  // Reference already being confirmed, so a re-run of the effect (React dev mode
  // mounts twice) doesn't confirm the same payment twice.
  const verifyingReferenceRef = useRef<string | null>(null);

  const [showZoneEditor, setShowZoneEditor] = useState(false);
  const [templateFile, setTemplateFile] = useState<File | null>(null);
  const [templatePreviewUrl, setTemplatePreviewUrl] = useState<string | null>(null);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateSuccess, setTemplateSuccess] = useState('');

  const [securityPinSet, setSecurityPinSet] = useState(false);
  const [securityPin, setSecurityPin] = useState('');
  const [savingPin, setSavingPin] = useState(false);
  const [pinSaveStatus, setPinSaveStatus] = useState<'idle' | 'saved' | 'cleared' | 'error'>('idle');

  const [waTemplate, setWaTemplate] = useState('');
  const [savingWaTemplate, setSavingWaTemplate] = useState(false);
  const [waTemplateSaved, setWaTemplateSaved] = useState(false);
  const [waTemplateError, setWaTemplateError] = useState<string | null>(null);

  const [selectedTheme, setSelectedTheme] = useState('');
  const [themeData, setThemeData] = useState<Record<string, unknown>>({});
  const [savingTheme, setSavingTheme] = useState(false);
  const [themeSaved, setThemeSaved] = useState(false);
  const [savingThemeImageField, setSavingThemeImageField] = useState<'theme_hero_image' | 'theme_secondary_image' | null>(null);
  const [activeTab, setActiveTab] = useState<EventTab>('home');
  const [checklist, setChecklist] = useState<EventChecklist | null>(null);
  const [checklistError, setChecklistError] = useState('');
  const [replies, setReplies] = useState<{ coming: number; notComing: number } | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);

  // Links from the dashboard open a tab directly: /events/<id>?tab=guests
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab && EVENT_TABS.some((t) => t.id === tab)) setActiveTab(tab as EventTab);
  }, []);

  // Keep the open tab visible in the scrolling tab strip on small screens.
  useEffect(() => {
    const strip = tabsRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !tab) return;
    const left = tab.offsetLeft; // the strip is the offset parent (position: relative)
    if (left < strip.scrollLeft || left + tab.offsetWidth > strip.scrollLeft + strip.clientWidth) {
      strip.scrollLeft = Math.max(left - 16, 0);
    }
  }, [activeTab, loading]);

  // The checklist ticks the tabs and drives the overview. Reload when the event or its guests change.
  useEffect(() => {
    if (!event?.id || !canManageEvent(event)) return;
    let live = true;
    eventService.checklist(event.id)
      .then((data) => { if (live) { setChecklist(data); setChecklistError(''); } })
      .catch(() => { if (live) setChecklistError('Could not load the checklist.'); });
    Promise.all([
      invitationService.getForEvent(event.id, { rsvp: 'attending', pageSize: 1 }),
      invitationService.getForEvent(event.id, { rsvp: 'not_attending', pageSize: 1 }),
    ])
      .then(([yes, no]) => { if (live) setReplies({ coming: yes.count, notComing: no.count }); })
      .catch(() => undefined);
    return () => { live = false; };
  }, [event, stats]);
  const [guestAppForm, setGuestAppForm] = useState({
    guest_app_template: 'classic' as GuestAppTemplate,
    start_time: '',
    venue_name: '',
    venue_address: '',
    google_maps_url: '',
    parking_info: '',
    hotel_info: '',
    travel_note: '',
    dress_code: '',
    hashtag: '',
    thank_you_message: '',
    schedule_items: [
      { time: '14:00', title: 'Guest arrival', description: '', sort_order: 0 },
    ],
    gift_links: [
      { title: '', url: '', description: '', is_active: true, sort_order: 0 },
    ] as EventGiftLink[],
  });
  const [savingGuestApp, setSavingGuestApp] = useState(false);
  const [guestAppSaved, setGuestAppSaved] = useState(false);

  const [eventPhotos, setEventPhotos] = useState<EventPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const [photosError, setPhotosError] = useState('');
  const [showVenueQr, setShowVenueQr] = useState(false);
  const templatePreviewCleanupRef = useRef<string | null>(null);
  const [venueQrBlobUrl, setVenueQrBlobUrl] = useState<string | null>(null);

  // Ticked guests, kept while the host moves between pages of the list.
  const [selectedGuests, setSelectedGuests] = useState<Map<string, Invitation>>(new Map());
  const selectedInvitationIds = useMemo(() => new Set(selectedGuests.keys()), [selectedGuests]);
  const selectedInvitations = useMemo(() => Array.from(selectedGuests.values()), [selectedGuests]);
  const [selectingEveryone, setSelectingEveryone] = useState(false);
  const listVersion = useRef(0);  // goes up when the list or its messages change
  /** Ticked guests are copies: take on any change to them (a corrected number, say). */
  const refreshSelection = (loaded: Invitation[]) => setSelectedGuests((prev) => {
    const updated = new Map(prev);
    loaded.forEach((guest) => { if (updated.has(guest.id)) updated.set(guest.id, guest); });
    return updated;
  });
  const [showBulkWhatsAppModal, setShowBulkWhatsAppModal] = useState(false);
  const [bulkSendLoading, setBulkSendLoading] = useState(false);
  const [bulkDeleteLoading, setBulkDeleteLoading] = useState(false);
  const [invitationSearch, setInvitationSearch] = useState('');
  const [debouncedInvitationSearch, setDebouncedInvitationSearch] = useState('');
  const [invitationPage, setInvitationPage] = useState(1);
  const [invitationCount, setInvitationCount] = useState(0);
  const [invitationTotalPages, setInvitationTotalPages] = useState(1);
  const [invitationsLoading, setInvitationsLoading] = useState(false);
  const [rsvpFilter, setRsvpFilter] = useState<RSVPFilter>('');
  const [checkInStatusFilter, setCheckInStatusFilter] = useState<CheckInStatusFilter>('');
  const [openStatusFilter, setOpenStatusFilter] = useState<OpenStatusFilter>('');

  const loadInvitations = async (
    page = invitationPage,
    search = debouncedInvitationSearch,
    rsvp = rsvpFilter,
    checkInStatus = checkInStatusFilter,
    openStatus = openStatusFilter
  ) => {
    setInvitationsLoading(true);
    try {
      const result = await invitationService.getForEvent(id, {
        page,
        pageSize: INVITATIONS_PAGE_SIZE,
        search,
        rsvp,
        checkInStatus,
        openStatus,
      });
      setInvitations(result.results);
      refreshSelection(result.results);
      setInvitationCount(result.count);
      setInvitationPage(result.page);
      setInvitationTotalPages(Math.max(result.total_pages, 1));
      if (result.stats) {
        setStats(result.stats);
      }
    } catch {
      setError('Failed to load guests.');
    } finally {
      setInvitationsLoading(false);
    }
  };

  const loadData = async () => {
    try {
      const [me, ev, invs] = await Promise.all([
        authService.me(),
        eventService.getById(id),
        invitationService.getForEvent(id, {
          page: invitationPage,
          pageSize: INVITATIONS_PAGE_SIZE,
          search: debouncedInvitationSearch,
          rsvp: rsvpFilter,
          checkInStatus: checkInStatusFilter,
          openStatus: openStatusFilter,
        }),
      ]);
      if (ev.my_role === 'usher') {
        // Ushers only check guests in; send them to the gate.
        router.replace(`/security/event/${ev.id}`);
        return;
      }
      setUser(me);
      setEvent(ev);
      setSecurityPinSet(Boolean(ev.has_security_pin));
      setWaTemplate(ev.whatsapp_message_template ?? '');
      setSelectedTheme(ev.theme ?? '');
      setThemeData(ev.theme_data ?? {});
      setGuestAppForm({
        guest_app_template: (ev.guest_app_template ?? 'classic') as GuestAppTemplate,
        start_time: ev.start_time ? ev.start_time.slice(0, 5) : '',
        venue_name: ev.venue_name ?? '',
        venue_address: ev.venue_address ?? '',
        google_maps_url: ev.google_maps_url ?? '',
        parking_info: ev.parking_info ?? '',
        hotel_info: ev.hotel_info ?? '',
        travel_note: ev.travel_note ?? '',
        dress_code: ev.dress_code ?? '',
        hashtag: ev.hashtag ?? '',
        thank_you_message: ev.thank_you_message ?? '',
        schedule_items: ev.schedule_items.length > 0
          ? ev.schedule_items.map((item, index) => ({
              time: item.time.slice(0, 5),
              title: item.title,
              description: item.description,
              sort_order: item.sort_order ?? index,
            }))
          : [{ time: '14:00', title: 'Guest arrival', description: '', sort_order: 0 }],
        gift_links: ev.gift_links?.length > 0
          ? ev.gift_links.map((link, index) => ({
              id: link.id,
              title: link.title,
              url: link.url,
              description: link.description,
              is_active: link.is_active,
              sort_order: link.sort_order ?? index,
            }))
          : [{ title: '', url: '', description: '', is_active: true, sort_order: 0 }],
      });
      setInvitations(invs.results);
      refreshSelection(invs.results);
      setInvitationCount(invs.count);
      setInvitationPage(invs.page);
      setInvitationTotalPages(Math.max(invs.total_pages, 1));
      if (invs.stats) {
        setStats(invs.stats);
      }
    } catch {
      setError('Failed to load event.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { loadData(); }, [id]);

  // Coming back from Paystack: confirm the payment, then tidy the URL.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const reference = params.get('reference') || params.get('trxref');
    const cancelled = params.get('payment') === 'cancelled';
    if (!reference && !cancelled) return;
    if (reference && verifyingReferenceRef.current === reference) return;
    verifyingReferenceRef.current = reference;

    router.replace(`/events/${id}`, { scroll: false });
    if (cancelled) {
      setPaymentNotice({ tone: 'info', text: 'Checkout was cancelled. Your event is unchanged.' });
      return;
    }

    setPaymentNotice({ tone: 'info', text: 'Confirming your payment…' });
    billingService
      .verify(reference as string)
      .then(({ payment }) => {
        if (payment.status === 'success') {
          setPaymentNotice({
            tone: 'success',
            text: payment.kind === 'guest_pack'
              ? `Payment received. ${payment.guests.toLocaleString()} more guests can now be added to this event.`
              : `Payment received. This event is now on the ${payment.tier_name} plan. Invite cards are being updated.`,
          });
          loadData();
        } else if (payment.status === 'pending') {
          setPaymentNotice({
            tone: 'info',
            text: "We haven't received confirmation from Paystack yet. If you paid by transfer, refresh in a minute.",
          });
        } else {
          setPaymentNotice({ tone: 'error', text: 'The payment did not go through. You have not been charged for an upgrade.' });
        }
      })
      .catch(() => {
        setPaymentNotice({ tone: 'error', text: 'Could not confirm your payment yet. Refresh this page in a minute.' });
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const openUpgrade = (reason?: string) => {
    setUpgradeReason(reason);
    setShowUpgrade(true);
  };

  /** Checklist and dashboard links: open a tab (or checkout) and bring the tabs into view. */
  const goToTab = (tab: ChecklistTab) => {
    if (tab === 'upgrade') {
      openUpgrade();
      return;
    }
    setActiveTab(tab);
    tabsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  /** True if the error was a guest limit. The event's own limit opens the upgrade dialog;
   * a planner's monthly guests are bought on the Planner page, so that one just says so. */
  const handleGuestLimit = (err: unknown): boolean => {
    if (!isAxiosError(err) || err.response?.status !== 402 || !isGuestLimitError(err.response.data)) return false;
    if (err.response.data.code === 'planner_guest_limit_reached') setError(err.response.data.detail);
    else openUpgrade(err.response.data.detail);
    return true;
  };

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedInvitationSearch(invitationSearch.trim());
      setInvitationPage(1);
    }, 300);

    return () => window.clearTimeout(timeout);
  }, [invitationSearch]);

  useEffect(() => {
    if (!event) return;
    loadInvitations(invitationPage, debouncedInvitationSearch, rsvpFilter, checkInStatusFilter, openStatusFilter);
  }, [invitationPage, debouncedInvitationSearch, rsvpFilter, checkInStatusFilter, openStatusFilter]);

  // A new search or filter is a new list: start the selection again.
  useEffect(() => {
    listVersion.current += 1;
    setSelectedGuests(new Map());
  }, [debouncedInvitationSearch, rsvpFilter, checkInStatusFilter, openStatusFilter]);

  useEffect(() => {
    if (activeTab !== 'photos' || !event || !event.features?.gallery) return;
    setPhotosLoading(true);
    setPhotosError('');
    eventService
      .listPhotosAsOwner(event.id)
      .then(setEventPhotos)
      .catch(() => setPhotosError('Failed to load photos.'))
      .finally(() => setPhotosLoading(false));
  }, [activeTab, event]);

  // Fetch venue QR via axios (carries JWT) when the modal opens; revoke blob URL on close.
  useEffect(() => {
    if (!showVenueQr || !event) {
      if (venueQrBlobUrl) {
        URL.revokeObjectURL(venueQrBlobUrl);
        setVenueQrBlobUrl(null);
      }
      return;
    }

    let cancelled = false;
    eventService.fetchPhotoQrBlob(event.id)
      .then((url) => { if (!cancelled) setVenueQrBlobUrl(url); else URL.revokeObjectURL(url); })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (venueQrBlobUrl) {
        URL.revokeObjectURL(venueQrBlobUrl);
        setVenueQrBlobUrl(null);
      }
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showVenueQr, event]);

  // Revoke template preview blob URL on unmount.
  useEffect(() => {
    return () => {
      if (templatePreviewCleanupRef.current) {
        URL.revokeObjectURL(templatePreviewCleanupRef.current);
        templatePreviewCleanupRef.current = null;
      }
    };
  }, []);

  // Poll for pending image generation after bulk import
  useEffect(() => {
    if (!generatingImages || !event) return;

    const pollInterval = setInterval(async () => {
      try {
        const response = await api.post(`/invitations/generate_pending_images/`, {
          event: event.id,
          batch_size: 10,
        });
        const { remaining, in_progress: inProgress } = response.data as {
          remaining: number;
          in_progress?: boolean;
        };
        // Progress comes from what's left, so it's right whether a background
        // worker or this polling loop is doing the work.
        setImageProgress((prev) => ({
          done: Math.max(0, Math.min(prev.total - remaining, prev.total)),
          total: prev.total,
        }));

        if (remaining === 0) {
          setImageProgress((prev) => ({ done: prev.total, total: prev.total }));
          setGeneratingImages(false);
          await loadData();
        } else if (inProgress === false) {
          // Nothing is working on the rest any more: generation failed for them.
          setImageFailures(remaining);
          setGeneratingImages(false);
          await loadData();
        }
      } catch (err) {
        console.error('Error polling for image generation', err);
        // Continue polling on error
      }
    }, 2000);

    return () => clearInterval(pollInterval);
  }, [generatingImages, event?.id]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingGuest(true);
    setGuestFormError(null);
    try {
      if (editingId) {
        const saved = await invitationService.update(editingId, formData);
        listVersion.current += 1;
        refreshSelection([saved]);
      } else {
        await invitationService.create({ ...formData, event: id } as any);
      }
      setShowForm(false);
      setFormData({ name: '', seat_number: '', tag: '', phone_number: '', party_size: '1' });
      setEditingId(null);
      await loadData();
    } catch (err) {
      if (handleGuestLimit(err)) {
        setShowForm(false);
        return;
      }
      const fieldErrors = isAxiosError(err)
        ? (err.response?.data as { phone_number?: string[]; party_size?: string[] } | undefined)
        : undefined;
      const partyError = fieldErrors?.party_size?.[0] && `Admits: ${fieldErrors.party_size[0]}`;
      setGuestFormError(fieldErrors?.phone_number?.[0] ?? partyError ?? 'Could not save this guest. Try again.');
    } finally {
      setSavingGuest(false);
    }
  };

  const handleDelete = async (invId: string) => {
    if (!confirm('Delete this invitation?')) return;
    await invitationService.delete(invId);
    listVersion.current += 1;
    setSelectedGuests((prev) => {
      const updated = new Map(prev);
      updated.delete(invId);
      return updated;
    });
    await loadData();
  };

  const handleBulkDelete = async () => {
    const count = selectedInvitationIds.size;
    if (!event || count === 0) return;
    if (!confirm(`Delete ${count} selected guest${count !== 1 ? 's' : ''}? This cannot be undone.`)) return;

    setBulkDeleteLoading(true);
    try {
      await invitationService.bulkDelete(event.id, Array.from(selectedInvitationIds));
      setSelectedGuests(new Map());
      await loadData();
    } catch {
      setError('Failed to delete selected guests.');
    } finally {
      setBulkDeleteLoading(false);
    }
  };

  const handleUndoCheckIn = async (invId: string) => {
    await invitationService.undoCheckIn(invId);
    await loadData();
  };

  const handleSelectInvitation = (invId: string) => {
    const guest = invitations.find((inv) => inv.id === invId);
    setSelectedGuests((prev) => {
      const updated = new Map(prev);
      if (!updated.delete(invId) && guest) updated.set(invId, guest);
      return updated;
    });
  };

  const handleSelectAll = () => {
    setSelectedGuests((prev) => {
      const updated = new Map(prev);
      const everyone = invitations.every((inv) => updated.has(inv.id));
      invitations.forEach((inv) => (everyone ? updated.delete(inv.id) : updated.set(inv.id, inv)));
      return updated;
    });
  };

  const handleSelectEveryone = async () => {
    setSelectingEveryone(true);
    const version = listVersion.current;
    try {
      const everyone = new Map<string, Invitation>();
      let page = 1;
      let pages = 1;
      do {
        const result = await invitationService.getForEvent(id, {
          page,
          pageSize: 100,
          search: debouncedInvitationSearch,
          rsvp: rsvpFilter,
          checkInStatus: checkInStatusFilter,
          openStatus: openStatusFilter,
        });
        result.results.forEach((inv) => everyone.set(inv.id, inv));
        pages = result.total_pages;
        page += 1;
      } while (page <= pages);
      if (version === listVersion.current) setSelectedGuests(everyone);
    } catch {
      setError('Could not select every guest. Try again.');
    } finally {
      setSelectingEveryone(false);
    }
  };

  const handleBulkSendWhatsApp = async (channel?: SendChannel) => {
    if (!event || selectedInvitationIds.size === 0) {
      throw new Error('No event or invitations selected');
    }

    setBulkSendLoading(true);
    try {
      return await invitationService.bulkSendWhatsApp(
        event.id,
        Array.from(selectedInvitationIds),
        channel,
      );
    } finally {
      setBulkSendLoading(false);
    }
  };

  const closeBulkWhatsApp = (sent: boolean) => {
    setShowBulkWhatsAppModal(false);
    if (!sent) return;
    setSelectedGuests(new Map());
    loadData();
  };

  // NDPA: before the first guest goes in, the host confirms they have permission.
  const [consentAction, setConsentAction] = useState<(() => void) | null>(null);
  const [savingConsent, setSavingConsent] = useState(false);
  const [consentError, setConsentError] = useState('');

  const withGuestConsent = (run: () => void) => {
    if (event?.guest_consent_at) {
      run();
      return;
    }
    setConsentError('');
    setConsentAction(() => run);
  };

  const confirmGuestConsent = async () => {
    if (!event || !consentAction) return;
    setSavingConsent(true);
    setConsentError('');
    try {
      const { guest_consent_at } = await eventService.giveGuestConsent(event.id);
      setEvent((current) => (current ? { ...current, guest_consent_at } : current));
      const run = consentAction;
      setConsentAction(null);
      run();
    } catch {
      setConsentError('Could not save that. Please try again.');
    } finally {
      setSavingConsent(false);
    }
  };

  const handleCsvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';  // lets the same file be picked again
    if (!file) return;
    withGuestConsent(() => openCsvPreview(file));
  };

  const openCsvPreview = (file: File) => {
    setCsvFile(file);
    setCsvResult(null);
    setCsvRowCount(0);
    const reader = new FileReader();
    reader.onload = (ev) => {
      const text = ev.target?.result as string;
      const lines = text.split(/\r?\n/).filter(Boolean);
      const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
      const ni = headers.indexOf('name');
      const si = headers.indexOf('seat_number');
      const ti = headers.indexOf('tag');
      if (ni === -1 || si === -1 || ti === -1) return;
      const rows = lines.slice(1).map((line) => {
        const cols = line.split(',');
        return { name: cols[ni]?.trim() ?? '', seat_number: cols[si]?.trim() ?? '', tag: cols[ti]?.trim() ?? '' };
      }).filter((r) => r.name);
      setCsvRowCount(rows.length);
      setCsvPreview(rows.slice(0, 5));
    };
    reader.readAsText(file);
    setShowCsvModal(true);
  };

  const closeCsvImport = () => {
    if (csvImporting || generatingImages) return;
    setShowCsvModal(false);
    setCsvFile(null);
    setCsvPreview([]);
    setCsvResult(null);
    setCsvRowCount(0);
  };

  const handleCsvImport = async () => {
    if (!csvFile) return;
    setCsvImporting(true);
    try {
      const result = await invitationService.bulkImport(id, csvFile);
      setCsvResult(result);
      setCsvFile(null);
      setCsvPreview([]);
      setCsvRowCount(0);

      // If pending images, start polling for generation
      if (result.pending_images && result.pending_images > 0) {
        setImageFailures(0);
        setGeneratingImages(true);
        setImageProgress({ done: 0, total: result.pending_images });
      } else {
        await loadData();
      }
    } catch (err) {
      if (handleGuestLimit(err)) {
        setShowCsvModal(false);
        setCsvFile(null);
        setCsvPreview([]);
        setCsvRowCount(0);
        return;
      }
      setError('CSV import failed.');
    } finally {
      setCsvImporting(false);
    }
  };

  const handleTemplateFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (templatePreviewCleanupRef.current) {
      URL.revokeObjectURL(templatePreviewCleanupRef.current);
    }
    const url = URL.createObjectURL(file);
    templatePreviewCleanupRef.current = url;
    setTemplateFile(file);
    setTemplatePreviewUrl(url);
    setShowZoneEditor(true);
  };

  const handleZoneSave = async (zones: Zones) => {
    if (!templateFile) return;
    setSavingTemplate(true);
    setTemplateSuccess('');
    try {
      const fd = new FormData();
      fd.append('background_image', templateFile);
      fd.append('qr_zone', JSON.stringify(zones.qr_zone));
      fd.append('name_zone', JSON.stringify(zones.name_zone));
      fd.append('tag_zone', JSON.stringify(zones.tag_zone));
      await api.patch(`/events/${id}/`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setTemplateSuccess('Template saved! New e-invites will use your design.');
      setShowZoneEditor(false);
      await loadData();
    } catch {
      setError('Failed to save template.');
    } finally {
      setSavingTemplate(false);
    }
  };

  const handleSavePin = async () => {
    if (!event || securityPin.length < 4) return;
    setSavingPin(true);
    setPinSaveStatus('idle');
    try {
      await eventService.setSecurityPin(event.id, securityPin);
      setSecurityPinSet(true);
      setSecurityPin('');
      setPinSaveStatus('saved');
    } catch {
      setPinSaveStatus('error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleClearPin = async () => {
    if (!event) return;
    setSavingPin(true);
    setPinSaveStatus('idle');
    try {
      await eventService.setSecurityPin(event.id, null);
      setSecurityPinSet(false);
      setPinSaveStatus('cleared');
    } catch {
      setPinSaveStatus('error');
    } finally {
      setSavingPin(false);
    }
  };

  const handleCopyStaffLink = () => {
    const url = `${window.location.origin}/security/event/${event?.id}`;
    navigator.clipboard.writeText(url);
    setPinSaveStatus('idle'); // just reuse for feedback if needed
  };

  const handleSaveWaTemplate = async () => {
    if (!event) return;
    setSavingWaTemplate(true);
    setWaTemplateSaved(false);
    setWaTemplateError(null);
    try {
      const response = await api.patch<Event>(`/events/${event.id}/`, { whatsapp_message_template: waTemplate });
      setEvent(response.data);
      setWaTemplate(response.data.whatsapp_message_template ?? '');
      setWaTemplateSaved(true);
      listVersion.current += 1;
      setSelectedGuests(new Map());  // their messages were written with the old text
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { whatsapp_message_template?: string[]; detail?: string } } };
      const msg =
        axiosErr?.response?.data?.whatsapp_message_template?.[0] ||
        axiosErr?.response?.data?.detail ||
        'Failed to save. Please try again.';
      setWaTemplateError(msg);
    } finally {
      setSavingWaTemplate(false);
    }
  };

  const handleSaveTheme = async (theme: string, data: Record<string, unknown>) => {
    // Optimistic update so the ThemePicker shows the selection immediately
    setSelectedTheme(theme);
    setThemeData(data);
    setSavingTheme(true);
    setThemeSaved(false);
    try {
      const updated = await eventService.update(id, { theme, theme_data: data });
      // Sync local state from server-confirmed response
      setEvent(updated);
      setSelectedTheme(updated.theme ?? '');
      setThemeData(updated.theme_data ?? {});
      setThemeSaved(true);
      window.setTimeout(() => setThemeSaved(false), 2000);
    } catch {
      setError('Failed to save theme.');
      // Revert optimistic update to last confirmed values
      setSelectedTheme(event?.theme ?? '');
      setThemeData(event?.theme_data ?? {});
    } finally {
      setSavingTheme(false);
    }
  };

  const handleUploadThemeImage = async (
    field: 'theme_hero_image' | 'theme_secondary_image',
    file: File
  ) => {
    setSavingThemeImageField(field);
    try {
      const payload = new FormData();
      payload.append(field, file);
      const updated = await eventService.update(id, payload);
      setEvent(updated);
      setThemeSaved(true);
      window.setTimeout(() => setThemeSaved(false), 2000);
    } catch {
      setError('Failed to upload theme image.');
    } finally {
      setSavingThemeImageField(null);
    }
  };

  const handleClearThemeImage = async (field: 'theme_hero_image' | 'theme_secondary_image') => {
    setSavingThemeImageField(field);
    try {
      const updated = await eventService.update(id, { [field]: null });
      setEvent(updated);
      setThemeSaved(true);
      window.setTimeout(() => setThemeSaved(false), 2000);
    } catch {
      setError('Failed to clear theme image.');
    } finally {
      setSavingThemeImageField(null);
    }
  };

  const handleSaveGuestApp = async () => {
    setSavingGuestApp(true);
    setGuestAppSaved(false);
    try {
      const cleanedSchedule = guestAppForm.schedule_items
        .map((item, index) => ({
          time: item.time,
          title: item.title.trim(),
          description: item.description.trim(),
          sort_order: index,
        }))
        .filter((item) => item.time && item.title);
      const cleanedGiftLinks = guestAppForm.gift_links
        .map((link, index) => ({
          title: link.title.trim(),
          url: link.url.trim(),
          description: link.description.trim(),
          is_active: link.is_active,
          sort_order: index,
        }))
        .filter((link) => link.title && link.url);

      const updated = await eventService.update(id, {
        guest_app_template: guestAppForm.guest_app_template,
        start_time: guestAppForm.start_time || null,
        venue_name: guestAppForm.venue_name.trim(),
        venue_address: guestAppForm.venue_address.trim(),
        google_maps_url: guestAppForm.google_maps_url.trim(),
        parking_info: guestAppForm.parking_info.trim(),
        hotel_info: guestAppForm.hotel_info.trim(),
        travel_note: guestAppForm.travel_note.trim(),
        dress_code: guestAppForm.dress_code.trim(),
        hashtag: guestAppForm.hashtag.trim(),
        thank_you_message: guestAppForm.thank_you_message.trim(),
        schedule_items: cleanedSchedule,
        gift_links: cleanedGiftLinks,
      });
      setEvent(updated);
      setGuestAppForm((current) => ({ ...current, hashtag: updated.hashtag ?? '' }));
      setGuestAppSaved(true);
      window.setTimeout(() => setGuestAppSaved(false), 2000);
    } catch (err) {
      const hashtagError = (err as { response?: { data?: { hashtag?: string[] } } })?.response?.data?.hashtag?.[0];
      setError(hashtagError ? `Hashtag: ${hashtagError}` : 'Failed to save guest app details.');
    } finally {
      setSavingGuestApp(false);
    }
  };

  const openAddForm = () => withGuestConsent(() => {
    setEditingId(null);
    setFormData({ name: '', seat_number: '', tag: '', phone_number: '', party_size: '1' });
    setGuestFormError(null);
    setShowForm(true);
  });

  const openEditForm = (inv: Invitation) => {
    setEditingId(inv.id);
    setFormData({
      name: inv.name,
      seat_number: inv.seat_number ?? '',
      tag: inv.tag ?? '',
      phone_number: inv.phone_number ?? '',
      party_size: String(inv.party_size ?? 1),
    });
    setGuestFormError(null);
    setShowForm(true);
  };

  const openInvitationPreview = (inv: Invitation) => {
    setPreviewingInvitation({ id: inv.id, name: inv.name });
  };

  const activeEventTab = EVENT_TABS.find((tab) => tab.id === activeTab) ?? EVENT_TABS[0];

  if (loading) {
    return (
      <div className="ba-ev min-h-screen">
        <AppTopBar user={user} currentEventId={id} />
        <main className="ba-solo-main">
          <div role="status" className="ba-ev-wait">
            <span className="ba-solo-spin" aria-hidden="true" />
            <p className="ba-solo-sub">Loading event…</p>
          </div>
        </main>
      </div>
    );
  }

  if (error && !event) {
    return (
      <div className="ba-ev min-h-screen">
        <AppTopBar user={user} />
        <main className="ba-solo-main">
          <div className="ba-card ba-solo-card">
            <span className="ba-solo-icon is-bad" aria-hidden="true"><span className="material-symbols-outlined">event_busy</span></span>
            <h1 className="ba-solo-h">Can&apos;t open <em>this event</em></h1>
            <p className="ba-solo-err" role="alert">{error}</p>
            <div className="ba-solo-acts">
              <button type="button" onClick={() => window.location.reload()} className="fx-pill">Try again</button>
              <Link href="/dashboard" className="ba-ghost">Back to all events</Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="ba-ev min-h-screen">
      <AppTopBar user={user} currentEventId={event?.id} />

      {user && !user.email_verified && <VerificationBanner />}

      <main className="ba-ev-main">
        {/* ── Event header ── */}
        <div className="ba-ev-hd">
          <div className="min-w-0">
            <p className="ba-kicker ba-ev-kicker">
              <Link href="/dashboard" className="ba-ev-back">
                <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
                All events
              </Link>
              {countdownText(event?.date) && <span>{countdownText(event?.date)}</span>}
              {event?.my_role && event.my_role !== 'owner' && <span>{ROLE_LABELS[event.my_role]}</span>}
            </p>
            {event?.celebration && (
              <Link href={`/celebrations/${event.celebration.id}`} className="ba-ev-celeb">
                <span className="material-symbols-outlined" aria-hidden="true">celebration</span>
                Part of {event.celebration.name}
              </Link>
            )}
            <h1 className="ba-ev-title">{event?.name}</h1>
            <p className="ba-ev-meta">
              <span>
                <span className="material-symbols-outlined" aria-hidden="true">calendar_today</span>
                {formatEventDay(event?.date)}{event?.start_time ? `, ${formatStartTime(event.start_time)}` : ''}
              </span>
              {event?.venue_name && (
                <span>
                  <span className="material-symbols-outlined" aria-hidden="true">location_on</span>
                  {event.venue_name}
                </span>
              )}
            </p>
          </div>

          <div className="ba-ev-actions">
            {activeTab === 'guests' && (
              <>
                <a href="/guest-import-template.csv" download="guest-import-template.csv" className="ba-ghost">
                  <span className="material-symbols-outlined" aria-hidden="true">download</span>
                  CSV template
                </a>
                <label className="ba-ghost cursor-pointer">
                  <span className="material-symbols-outlined" aria-hidden="true">upload_file</span>
                  Import CSV
                  <input type="file" accept=".csv" onChange={handleCsvFileChange} className="hidden" />
                </label>
              </>
            )}
            {activeTab === 'sharing' && (
              <button type="button" onClick={handleCopyStaffLink} className="ba-ghost">
                <span className="material-symbols-outlined" aria-hidden="true">link</span>
                Copy staff link
              </button>
            )}
            {(activeTab === 'home' || activeTab === 'guests') && (
              <button type="button" onClick={openAddForm} className="fx-pill ba-ev-pill">
                Add guest
                <span className="material-symbols-outlined" aria-hidden="true">person_add</span>
              </button>
            )}
          </div>
        </div>

        {/* ── Stage tabs ── */}
        <div ref={tabsRef} className="ba-stages-wrap scroll-mt-24">
          <nav className="ba-stages" aria-label="Event sections">
            {EVENT_TABS.map((tab, i) => {
              const done = !!tab.step && !!checklist?.steps.find((st) => st.key === tab.step)?.done;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  aria-current={activeTab === tab.id ? 'page' : undefined}
                  className="ba-stage-tab"
                >
                  <span className="ba-stage-n" aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  {tab.label}
                  {done && (
                    <span className="ba-stage-ok" title="Done">
                      <span className="material-symbols-outlined" aria-hidden="true">check</span>
                      <span className="sr-only">(done)</span>
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>
        <p className="ba-stage-desc">{activeEventTab.description}</p>

        {paymentNotice && (
          <div
            role={paymentNotice.tone === 'error' ? 'alert' : 'status'}
            className={`mb-6 p-4 rounded-2xl text-sm flex items-start justify-between gap-4 ${
              paymentNotice.tone === 'success'
                ? 'bg-brand-container/20 text-brand'
                : paymentNotice.tone === 'error'
                  ? 'bg-secondary-container/30 text-on-secondary-container'
                  : 'bg-surface-container text-on-surface'
            }`}
          >
            <p>{paymentNotice.text}</p>
            <button type="button" onClick={() => setPaymentNotice(null)} aria-label="Dismiss" className="opacity-70 hover:opacity-100">
              <span className="material-symbols-outlined text-base" aria-hidden="true">close</span>
            </button>
          </div>
        )}

        {event?.plan && activeTab === 'home' && <EventPlanCard plan={event.plan} onUpgrade={() => openUpgrade()} />}

          {activeTab === 'home' && event && (
            <EventHomeSection
              event={event}
              checklist={checklist}
              checklistError={checklistError}
              onChecklistChange={setChecklist}
              replies={replies}
              arrived={stats?.checked_in ?? 0}
              onGoTo={goToTab}
              onEditDesign={() => setActiveTab('design')}
            />
          )}

          {activeTab === 'guests' && (
            <>
            <EventGuestsSection
              invitations={invitations}
              invitationsLoading={invitationsLoading}
              invitationCount={invitationCount}
              totalGuests={stats?.total_invitations ?? invitationCount}
              rsvpCounts={replies && {
                coming: replies.coming,
                notComing: replies.notComing,
                noReply: Math.max((checklist?.guests ?? stats?.total_invitations ?? invitationCount) - replies.coming - replies.notComing, 0),
              }}
              invitationPage={invitationPage}
              invitationTotalPages={invitationTotalPages}
              pageSize={INVITATIONS_PAGE_SIZE}
              search={invitationSearch}
              debouncedSearch={debouncedInvitationSearch}
              rsvpFilter={rsvpFilter}
              checkInStatusFilter={checkInStatusFilter}
              openStatusFilter={openStatusFilter}
              selectedIds={selectedInvitationIds}
              bulkSendLoading={bulkSendLoading}
              bulkDeleteLoading={bulkDeleteLoading}
              onSearchChange={setInvitationSearch}
              onRsvpFilterChange={(value) => { setRsvpFilter(value); setInvitationPage(1); }}
              onCheckInStatusFilterChange={(value) => { setCheckInStatusFilter(value); setInvitationPage(1); }}
              onOpenStatusFilterChange={(value) => { setOpenStatusFilter(value); setInvitationPage(1); }}
              onPageChange={setInvitationPage}
              onSelect={handleSelectInvitation}
              onSelectAll={handleSelectAll}
              onSelectEveryone={handleSelectEveryone}
              selectingEveryone={selectingEveryone}
              onAddGuest={openAddForm}
              onPreview={openInvitationPreview}
              onEdit={openEditForm}
              onUndoCheckIn={handleUndoCheckIn}
              onDelete={handleDelete}
              onSendWhatsApp={() => setShowBulkWhatsAppModal(true)}
              onBulkDelete={handleBulkDelete}
            />
            <PrintCardsPanel eventId={id} eventName={event?.name ?? ''} guestsVersion={invitations} />
            </>
          )}

          {activeTab === 'design' && (
            <EventDesignSection
              hasBackgroundImage={Boolean(event?.background_image)}
              backgroundImageUrl={event?.background_image ? resolveMediaUrl(event.background_image) : null}
              templateSuccess={templateSuccess}
              onTemplateFileChange={handleTemplateFileChange}
              occasion={event?.occasion}
              selectedTheme={selectedTheme}
              themeData={themeData}
              onThemeSave={handleSaveTheme}
              onThemeImageUpload={handleUploadThemeImage}
              onThemeImageClear={handleClearThemeImage}
              savingTheme={savingTheme}
              themeSaved={themeSaved}
              themeImageSavingField={savingThemeImageField}
              eventName={event?.name}
              eventDate={event?.date}
              themeHeroImage={event?.theme_hero_image ? resolveMediaUrl(event.theme_hero_image) : null}
              themeSecondaryImage={event?.theme_secondary_image ? resolveMediaUrl(event.theme_secondary_image) : null}
            />
          )}

          {activeTab === 'photos' && event && (
            <EventPhotosSection
              event={event}
              onUpgrade={() => openUpgrade()}
              photos={eventPhotos}
              loading={photosLoading}
              error={photosError}
              showVenueQr={showVenueQr}
              venueQrBlobUrl={venueQrBlobUrl}
              onToggleVenueQr={setShowVenueQr}
              onDeletePhoto={async (photoId) => {
                if (!confirm('Delete this photo?')) return;
                try {
                  await eventService.deletePhoto(event.id, photoId);
                  setEventPhotos((prev) => prev.filter((p) => p.id !== photoId));
                } catch {
                  alert('Could not delete the photo. Please try again.');
                }
              }}
              downloadAllUrl={eventService.photosDownloadUrl(event.id)}
              onRefresh={() => { eventService.listPhotosAsOwner(event.id).then(setEventPhotos).catch(() => undefined); }}
              onPhotoChange={(photo) => setEventPhotos((prev) => prev.map((p) => (p.id === photo.id ? photo : p)))}
            />
          )}

          {activeTab === 'wishes' && event && (
            <EventWishesSection event={event} onEventChange={setEvent} />
          )}

          {activeTab === 'reminders' && event && (
            <EventRemindersSection event={event} onUpgrade={() => openUpgrade('Automatic RSVP reminders come with a paid plan.')} />
          )}

          {activeTab === 'meals' && event && (
            <EventMealsSection event={event} onSaved={setEvent} />
          )}

          {activeTab === 'aso_ebi' && event && (
            <div>
              {event.celebration && (
                <p className="ba-card ba-ev-note">
                  This event is part of{' '}
                  <Link href={`/celebrations/${event.celebration.id}`}>{event.celebration.name}</Link>
                  . Aso-ebi for the whole celebration lives there.
                </p>
              )}
              <AsoEbiList
                target={{ event: event.id }}
                intro={event.celebration ? 'Aso-ebi just for this event.' : undefined}
              />
            </div>
          )}

          {activeTab === 'gifts' && event && (
            <div>
              {event.celebration && (
                <p className="ba-card ba-ev-note">
                  This event is part of{' '}
                  <Link href={`/celebrations/${event.celebration.id}`}>{event.celebration.name}</Link>
                  . Gifts for the whole celebration live there, and guests of this event see them.
                </p>
              )}
              <GiftPageCard
                target={{ event: event.id }}
                intro={event.celebration ? 'A separate gift page just for this event. Guests see this one instead of the celebration\'s.' : undefined}
              />
            </div>
          )}

          {activeTab === 'team' && event && (
            <EventTeamSection
              event={event}
              currentUserId={user?.id}
              onLeft={() => router.push('/dashboard')}
            />
          )}

          {activeTab === 'guest_app' && (
            <EventGuestAppSection
              form={guestAppForm}
              onChange={setGuestAppForm}
              saving={savingGuestApp}
              saved={guestAppSaved}
              onSave={handleSaveGuestApp}
            />
          )}

          {activeTab === 'sharing' && (
            <EventSharingSection
              event={event}
              stats={stats}
              securityPinSet={securityPinSet}
              securityPin={securityPin}
              savingPin={savingPin}
              pinSaveStatus={pinSaveStatus}
              onSecurityPinChange={(value) => { setSecurityPin(value); setPinSaveStatus('idle'); }}
              onSavePin={handleSavePin}
              onClearPin={handleClearPin}
              onCopyStaffLink={handleCopyStaffLink}
              waTemplate={waTemplate}
              savingWaTemplate={savingWaTemplate}
              waTemplateSaved={waTemplateSaved}
              waTemplateError={waTemplateError}
              onWaTemplateChange={(value) => { setWaTemplate(value); setWaTemplateSaved(false); }}
              onSaveWaTemplate={handleSaveWaTemplate}
            />
          )}
          {activeTab === 'sharing' && event && (
            <EventGatesSection event={event} onUpgrade={() => openUpgrade('Several gates come with a paid plan.')} />
          )}
      </main>

      <GuestConsentDialog
        open={consentAction !== null}
        busy={savingConsent}
        error={consentError}
        onCancel={() => setConsentAction(null)}
        onConfirm={confirmGuestConsent}
      />

      {/* ── Add / Edit Guest Modal ── */}
      {showForm && (
        <Dialog
        open={showForm}
        onClose={() => setShowForm(false)}
        labelledBy="guest-dialog-title"
        busy={savingGuest}
        backdropClassName="z-50 flex items-center justify-center bg-on-lp-background/40 p-4 backdrop-blur-sm"
        panelClassName="w-full max-w-md rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-8"
      >
        <div className="flex items-center justify-between mb-6">
          <h2 id="guest-dialog-title" className="font-headline text-2xl font-light">{editingId ? 'Edit Guest' : 'Add Guest'}</h2>
          <button
            type="button"
            onClick={() => setShowForm(false)}
            disabled={savingGuest}
            aria-label={`Close ${editingId ? 'edit' : 'add'} guest dialog`}
            className="text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        <form onSubmit={handleSave} className="space-y-4">
          {[
            { label: 'Full Name', key: 'name', placeholder: 'e.g. Sarah Al-Rashid', required: true, type: 'text' },
            { label: 'Seat Number', key: 'seat_number', placeholder: 'e.g. A-12', required: false, type: 'text' },
            { label: 'Tag', key: 'tag', placeholder: 'e.g. VIP, Family, Friend', required: false, type: 'text' },
            { label: 'Phone Number', key: 'phone_number', placeholder: 'e.g. 0803 123 4567', required: false, type: 'tel' },
            { label: 'Admits (people)', key: 'party_size', placeholder: '1', required: true, type: 'number' },
          ].map(({ label, key, placeholder, required, type }) => (
            <FormField key={key} id={`guest-${key}`} label={label} required={required}>
              {(fieldProps) => (
                <input
                  {...fieldProps}
                  value={(formData as any)[key]}
                  onChange={(e) => setFormData({ ...formData, [key]: e.target.value })}
                  required={required}
                  type={type}
                  disabled={savingGuest}
                  placeholder={placeholder}
                  className="w-full px-4 py-3 rounded-2xl bg-surface-container border border-outline-variant/20 text-on-surface placeholder:text-on-surface-variant/50 outline-none focus:ring-2 focus:ring-brand/30 focus:border-brand/40 transition-all text-sm"
                />
              )}
            </FormField>
          ))}
          {guestFormError && (
            <p className="text-sm text-tertiary" role="alert">{guestFormError}</p>
          )}
          <div className="flex flex-col sm:flex-row gap-3 pt-2">
            <button
              type="submit"
              disabled={savingGuest}
              className="flex-1 py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim disabled:opacity-50 disabled:cursor-not-allowed transition-colors shadow-md shadow-brand/20"
            >
              {savingGuest ? (editingId ? 'Saving…' : 'Adding…') : (editingId ? 'Save Changes' : 'Add Guest')}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              disabled={savingGuest}
              className="flex-1 py-3 bg-surface-container rounded-full text-sm font-medium text-on-surface hover:bg-surface-container-high disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              Cancel
            </button>
          </div>
          <p className="sr-only" role="status" aria-live="polite">
            {savingGuest ? (editingId ? 'Saving guest changes.' : 'Adding guest.') : ''}
          </p>
        </form>
        </Dialog>
      )}

      {/* ── CSV Import Modal ── */}
      {showCsvModal && (
        <Dialog
        open={showCsvModal}
        onClose={closeCsvImport}
        labelledBy="csv-import-dialog-title"
        busy={csvImporting || generatingImages}
        backdropClassName="z-50 flex items-center justify-center bg-on-lp-background/40 p-4 backdrop-blur-sm"
        panelClassName="w-full max-w-lg rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-8"
      >
        <div className="flex items-center justify-between mb-6">
          <h2 id="csv-import-dialog-title" className="font-headline text-2xl font-light">Import Guests</h2>
          <button
            type="button"
            onClick={closeCsvImport}
            disabled={csvImporting || generatingImages}
            aria-label="Close CSV import dialog"
            className="text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>

        {csvResult ? (
          <div className="space-y-4">
            <div className="flex items-center gap-3 p-4 bg-brand-container/20 rounded-2xl" role="status" aria-live="polite">
              <span className="material-symbols-outlined text-brand" aria-hidden="true" style={{ fontVariationSettings: "'FILL' 1" }}>check_circle</span>
              <p className="text-brand font-semibold text-sm">{csvResult.created} guests imported successfully</p>
            </div>

            {generatingImages && (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <p id="image-generation-label" className="text-on-surface font-medium">Generating invitation cards</p>
                  <p className="text-on-surface-variant text-xs" aria-hidden="true">{imageProgress.done} / {imageProgress.total}</p>
                </div>
                <div
                  className="w-full bg-surface-container rounded-full h-2 overflow-hidden"
                  role="progressbar"
                  aria-labelledby="image-generation-label"
                  aria-valuemin={0}
                  aria-valuemax={imageProgress.total}
                  aria-valuenow={imageProgress.done}
                  aria-valuetext={`${imageProgress.done} of ${imageProgress.total} invitation cards generated`}
                >
                  <div
                    className="h-full bg-brand transition-all duration-300"
                    style={{ width: `${imageProgress.total > 0 ? (imageProgress.done / imageProgress.total) * 100 : 0}%` }}
                  />
                </div>
              </div>
            )}

            {imageFailures > 0 && (
              <div className="p-4 bg-secondary-container/30 rounded-2xl text-sm text-on-secondary-container" role="alert">
                {imageFailures} invitation card{imageFailures === 1 ? '' : 's'} couldn&apos;t be generated. Open those guests and regenerate their cards, or try the import again.
              </div>
            )}

            {csvResult.errors.length > 0 && (
              <div className="p-4 bg-secondary-container/30 rounded-2xl text-sm text-on-secondary-container space-y-1" role="alert" aria-live="assertive">
                {csvResult.errors.map((e, i) => <p key={i}>{e}</p>)}
              </div>
            )}

            {(csvResult.warnings?.length ?? 0) > 0 && (
              <div className="p-4 bg-surface-container rounded-2xl text-sm text-on-surface-variant space-y-1" role="status">
                {csvResult.warnings?.map((w, i) => <p key={i}>{w}</p>)}
              </div>
            )}

            <button
              type="button"
              onClick={closeCsvImport}
              disabled={generatingImages}
              className="w-full py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {generatingImages ? 'Generating…' : 'Done'}
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="p-4 bg-surface-container rounded-2xl text-xs text-on-surface-variant">
              CSV must have columns: <code className="bg-surface-container-high px-1.5 py-0.5 rounded-md font-mono">name</code>, <code className="bg-surface-container-high px-1.5 py-0.5 rounded-md font-mono">seat_number</code>, <code className="bg-surface-container-high px-1.5 py-0.5 rounded-md font-mono">tag</code>. Optional: <code className="bg-surface-container-high px-1.5 py-0.5 rounded-md font-mono">phone_number</code>, <code className="bg-surface-container-high px-1.5 py-0.5 rounded-md font-mono">party_size</code>
            </div>

            {csvFile && (
              <div className="flex items-center justify-between rounded-2xl bg-surface-container-low px-4 py-3 text-sm">
                <span className="truncate text-on-surface">{csvFile.name}</span>
                <span className="shrink-0 text-on-surface-variant">
                  {csvRowCount} guest{csvRowCount !== 1 ? 's' : ''} ready
                </span>
              </div>
            )}

            {csvPreview.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-widest text-on-surface-variant mb-3">Preview — first {csvPreview.length} rows</p>
                <div className="rounded-2xl overflow-hidden border border-outline-variant/20 overflow-x-auto overscroll-contain">
                  <table className="w-full min-w-[360px] text-xs">
                    <thead>
                      <tr className="bg-surface-container">
                        {['Name', 'Seat', 'Tag'].map((h) => (
                          <th key={h} className="text-left px-4 py-3 text-on-surface-variant font-semibold uppercase tracking-widest">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-outline-variant/10">
                      {csvPreview.map((row, i) => (
                        <tr key={i}>
                          <td className="px-4 py-3 text-on-surface">{row.name}</td>
                          <td className="px-4 py-3 text-on-surface-variant">{row.seat_number}</td>
                          <td className="px-4 py-3">
                            <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary-container">{row.tag}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={handleCsvImport}
                disabled={!csvFile || csvImporting}
                className="flex-1 inline-flex items-center justify-center gap-2 py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {csvImporting && <span className="material-symbols-outlined text-[18px] animate-spin" aria-hidden="true">progress_activity</span>}
                {csvImporting
                  ? `Importing ${csvRowCount} guest${csvRowCount !== 1 ? 's' : ''}...`
                  : 'Import All'}
              </button>
              <button
                type="button"
                onClick={closeCsvImport}
                disabled={csvImporting}
                className="flex-1 py-3 bg-surface-container rounded-full text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
            </div>
            <p className="sr-only" role="status" aria-live="polite">
              {csvImporting ? `Importing ${csvRowCount} guests.` : ''}
            </p>
          </div>
        )}
        </Dialog>
      )}

      {/* ── Zone Editor Modal ── */}
      {showZoneEditor && templatePreviewUrl && (
        <Dialog
        open={showZoneEditor}
        onClose={() => setShowZoneEditor(false)}
        labelledBy="zone-editor-dialog-title"
        busy={savingTemplate}
        backdropClassName="z-50 flex items-start justify-center bg-on-lp-background/60 p-4 backdrop-blur-sm sm:p-8"
        panelClassName="w-full max-w-4xl rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-8"
      >
        <div className="flex items-center justify-between mb-6">
          <h2 id="zone-editor-dialog-title" className="font-headline text-2xl font-light">Mark Template Zones</h2>
          <button
            type="button"
            onClick={() => setShowZoneEditor(false)}
            disabled={savingTemplate}
            aria-label="Close template zone editor"
            className="text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50"
          >
            <span className="material-symbols-outlined" aria-hidden="true">close</span>
          </button>
        </div>
        {templatePreviewUrl && (
          <ZoneEditor
            imageUrl={templatePreviewUrl}
            initialZones={{
              qr_zone: event?.qr_zone as any,
              name_zone: event?.name_zone as any,
              tag_zone: event?.tag_zone as any,
            }}
            onSave={handleZoneSave}
          />
        )}
        {savingTemplate && (
          <p className="text-brand text-sm mt-3 flex items-center gap-2" role="status" aria-live="polite">
            <span className="w-4 h-4 rounded-full border-2 border-brand border-t-transparent animate-spin" aria-hidden="true" />
            Saving template…
          </p>
        )}
        </Dialog>
      )}

      <InvitationPreviewModal
        invitationId={previewingInvitation?.id ?? null}
        invitationName={previewingInvitation?.name}
        onClose={() => setPreviewingInvitation(null)}
      />

      <BulkWhatsAppModal
        isOpen={showBulkWhatsAppModal}
        selectedInvitations={selectedInvitations}
        eventId={id}
        automatic={Boolean(event?.plan?.auto_send)}
        invitesLeft={event?.plan?.invites_left ?? null}
        onConfirm={handleBulkSendWhatsApp}
        onClose={closeBulkWhatsApp}
        onUpgrade={() => openUpgrade('With “We send it for you”, bidden messages every guest in one go.')}
      />

      {event && (
        <UpgradeDialog
          open={showUpgrade}
          eventId={event.id}
          reason={upgradeReason}
          onClose={() => setShowUpgrade(false)}
        />
      )}

      {/* FAB */}
      {activeTab === 'guests' && (
        <button
          onClick={openAddForm}
          aria-label="Add guest"
          className="ba-ev-fab"
        >
          <span className="material-symbols-outlined">person_add</span>
        </button>
      )}
    </div>
  );
}
