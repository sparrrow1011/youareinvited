'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { isAxiosError } from 'axios';
import { eventService, invitationService, authService, billingService, isGuestLimitError, api, type SendChannel, type ChecklistTab, Event, Invitation, InvitationStats, AuthUser, EventPhoto, EventGiftLink } from '@/lib/api';
import OrganizerWorkspaceHeader from '@/components/OrganizerWorkspaceHeader';
import OrganizerWorkspaceSidebar from '@/components/OrganizerWorkspaceSidebar';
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
import EventGuestsSection from '@/components/EventGuestsSection';
import EventPhotosSection from '@/components/EventPhotosSection';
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

const NAV_LINKS = [
  { icon: 'dashboard', label: 'Dashboard', href: '/dashboard' },
  { icon: 'work', label: 'Planner', href: '/planner' },
  { icon: 'group', label: 'Guest List', href: '#', active: true },
  // { icon: 'brush', label: 'Design Studio', href: '#' },
  // { icon: 'card_giftcard', label: 'Registry', href: '#' },
  { icon: 'leaderboard', label: 'Analytics', href: '/analytics' },
];

const EVENT_TABS = [
  {
    id: 'home',
    label: 'Home',
    icon: 'home',
    description: 'Your checklist to a ready event, and the next thing to do.',
  },
  {
    id: 'guests',
    label: 'Guests',
    icon: 'group',
    description: 'Guest list, imports, and invitation previews.',
  },
  {
    id: 'reminders',
    label: 'Reminders',
    icon: 'notifications_active',
    description: "Automatic WhatsApp and SMS reminders to guests who haven't RSVP'd.",
  },
  {
    id: 'design',
    label: 'Design',
    icon: 'brush',
    description: 'Template uploads, zones, and guest-facing styling.',
  },
  {
    id: 'guest_app',
    label: 'Guest App',
    icon: 'app_shortcut',
    description: 'Itinerary, location, and travel details for private guest portals.',
  },
  {
    id: 'sharing',
    label: 'Sharing',
    icon: 'share',
    description: 'Gate access, gates and arrivals, and WhatsApp copy.',
  },
  {
    id: 'photos',
    label: 'Photos',
    icon: 'photo_camera',
    description: 'Guest photo gallery, venue QR, and album download.',
  },
  {
    id: 'aso_ebi',
    label: 'Aso-ebi',
    icon: 'checkroom',
    description: 'Fabric orders, payments and the collection list.',
  },
  {
    id: 'gifts',
    label: 'Gifts',
    icon: 'redeem',
    description: 'Cash gifts, the wishlist and your thank-you list.',
  },
  {
    id: 'team',
    label: 'Team',
    icon: 'groups',
    description: 'Co-hosts, planners and ushers who help run this event.',
  },
] as const;

type EventTab = (typeof EVENT_TABS)[number]['id'];
const INVITATIONS_PAGE_SIZE = 20;
type RSVPFilter = '' | 'attending' | 'not_attending' | 'no_response';
type CheckInStatusFilter = '' | 'checked_in' | 'pending';
type OpenStatusFilter = '' | 'opened' | 'not_opened';
type GuestAppTemplate = 'classic' | 'spotlight';

const getPlanLabel = (plan?: AuthUser['plan']) => (
  plan === 'pro' ? 'Pro Organizer' : 'Free Organizer'
);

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
  const tabsRef = useRef<HTMLDivElement>(null);

  // Links from the dashboard open a tab directly: /events/<id>?tab=guests
  useEffect(() => {
    const tab = new URLSearchParams(window.location.search).get('tab');
    if (tab && EVENT_TABS.some((t) => t.id === tab)) setActiveTab(tab as EventTab);
  }, []);
  const [guestAppForm, setGuestAppForm] = useState({
    guest_app_template: 'classic' as GuestAppTemplate,
    start_time: '',
    venue_name: '',
    venue_address: '',
    google_maps_url: '',
    parking_info: '',
    hotel_info: '',
    travel_note: '',
    hashtag: '',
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

  const [selectedInvitationIds, setSelectedInvitationIds] = useState<Set<string>>(new Set());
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
      setInvitationCount(result.count);
      setInvitationPage(result.page);
      setInvitationTotalPages(Math.max(result.total_pages, 1));
      if (result.stats) {
        setStats(result.stats);
      }
      setSelectedInvitationIds((prev) => new Set(
        Array.from(prev).filter((invId) => result.results.some((inv) => inv.id === invId))
      ));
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
        hashtag: ev.hashtag ?? '',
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
      setInvitationCount(invs.count);
      setInvitationPage(invs.page);
      setInvitationTotalPages(Math.max(invs.total_pages, 1));
      setSelectedInvitationIds((prev) => new Set(
        Array.from(prev).filter((invId) => invs.results.some((inv) => inv.id === invId))
      ));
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
            text: `Payment received. This event is now on the ${payment.tier_name} plan. Invite cards are being updated.`,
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

  /** True if the error was an event at its guest limit; opens the upgrade dialog. */
  const handleGuestLimit = (err: unknown): boolean => {
    if (!isAxiosError(err) || err.response?.status !== 402 || !isGuestLimitError(err.response.data)) return false;
    openUpgrade(err.response.data.detail);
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
        await invitationService.update(editingId, formData);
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
    await loadData();
  };

  const handleBulkDelete = async () => {
    const count = selectedInvitationIds.size;
    if (!event || count === 0) return;
    if (!confirm(`Delete ${count} selected guest${count !== 1 ? 's' : ''}? This cannot be undone.`)) return;

    setBulkDeleteLoading(true);
    try {
      await invitationService.bulkDelete(event.id, Array.from(selectedInvitationIds));
      setSelectedInvitationIds(new Set());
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
    setSelectedInvitationIds((prev) => {
      const updated = new Set(prev);
      if (updated.has(invId)) {
        updated.delete(invId);
      } else {
        updated.add(invId);
      }
      return updated;
    });
  };

  const handleSelectAll = () => {
    if (selectedInvitationIds.size === invitations.length) {
      setSelectedInvitationIds(new Set());
    } else {
      setSelectedInvitationIds(new Set(invitations.map((inv) => inv.id)));
    }
  };

  const handleBulkSendWhatsApp = async (channel?: SendChannel) => {
    if (!event || selectedInvitationIds.size === 0) {
      throw new Error('No event or invitations selected');
    }

    setBulkSendLoading(true);
    try {
      const result = await invitationService.bulkSendWhatsApp(
        event.id,
        Array.from(selectedInvitationIds),
        channel,
      );
      // Close modal after 2 seconds and reload data
      setTimeout(() => {
        setShowBulkWhatsAppModal(false);
        setSelectedInvitationIds(new Set());
        loadData();
      }, 2000);
      return {
        invitation_count: result.invitation_count,
        failed_count: result.failed_count,
        link_preview: result.link_preview,
        queued: result.queued,
        channel: result.channel,
      };
    } catch (err) {
      throw err;
    } finally {
      setBulkSendLoading(false);
    }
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
        hashtag: guestAppForm.hashtag.trim(),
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

  const displayName = user?.display_name || 'Organizer';
  const avatarInitial = user?.avatar_initial || displayName.charAt(0).toUpperCase() || 'O';
  const planLabel = getPlanLabel(user?.plan);
  const workspaceBrandName = user?.brand_name?.trim() || '';
  const workspaceIdentityName = workspaceBrandName || displayName;
  const workspaceIdentityMeta = workspaceBrandName
    ? `${displayName} · ${planLabel}`
    : planLabel;
  const workspaceBrandLogoUrl = resolveMediaUrl(user?.brand_logo_url);
  const activeEventTab = EVENT_TABS.find((tab) => tab.id === activeTab) ?? EVENT_TABS[0];
  const selectedInvitations = useMemo(
    () => invitations.filter((invitation) => selectedInvitationIds.has(invitation.id)),
    [invitations, selectedInvitationIds],
  );

  if (loading) {
    return (
      <div className="min-h-screen bg-lp-background flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-8 h-8 rounded-full border-2 border-brand border-t-transparent animate-spin" />
          <p className="text-on-surface-variant text-sm">Loading event…</p>
        </div>
      </div>
    );
  }

  if (error && !event) {
    return (
      <div className="min-h-screen bg-lp-background flex items-center justify-center">
        <p className="text-tertiary">{error}</p>
      </div>
    );
  }

  return (
    <div className="bg-lp-background font-body text-on-surface min-h-screen">
      {/* Aurora background */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none z-0">
        <div className="absolute top-0 left-0 w-[600px] h-[600px] rounded-full bg-brand/10 blur-[150px]" />
        <div className="absolute bottom-0 right-0 w-[600px] h-[600px] rounded-full bg-tertiary/10 blur-[150px]" />
      </div>

      <OrganizerWorkspaceSidebar
        identityName={workspaceIdentityName}
        identityMeta={workspaceIdentityMeta}
        avatarInitial={avatarInitial}
        brandLogoUrl={workspaceBrandLogoUrl}
        navLinks={NAV_LINKS}
        primaryAction={(
          <button
            onClick={openAddForm}
            className="w-full bg-brand text-white py-3 rounded-full font-medium shadow-lg shadow-brand/20 hover:scale-[1.02] active:scale-[0.98] transition-all text-sm"
          >
            + Add Guest
          </button>
        )}
        secondaryActions={[
          { icon: 'settings', label: 'Settings', href: '/settings' },
          { icon: 'help', label: 'Support', href: '/support' },
          { icon: 'arrow_back', label: 'Dashboard', href: '/dashboard' },
        ]}
      />

      {/* ── Main ── */}
      <main className="ml-0 lg:ml-64 min-h-screen relative z-10">
        <OrganizerWorkspaceHeader>
          <div className="px-4 sm:px-6 lg:px-12 py-4 flex flex-col gap-4 lg:h-20 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-start gap-3 min-w-0">
              <button onClick={() => router.push('/dashboard')} className="shrink-0 text-on-surface-variant hover:text-brand transition-colors">
                <span className="material-symbols-outlined">arrow_back</span>
              </button>
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-on-surface-variant text-xs sm:text-sm overflow-x-auto whitespace-nowrap">
                  <Link href="/dashboard" className="hover:text-brand transition-colors">Dashboard</Link>
                  <span className="material-symbols-outlined text-xs">chevron_right</span>
                  <span className="text-on-surface font-medium truncate">{event?.name}</span>
                </div>
                <p className="lg:hidden text-xs text-on-surface-variant mt-1">
                  {activeEventTab.description}
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 sm:gap-3">
              {activeTab === 'guests' && (
                <>
                  <button
                    onClick={openAddForm}
                    className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-brand text-white rounded-full text-xs sm:text-sm font-medium hover:bg-brand-dim transition-colors shadow-md shadow-brand/20"
                  >
                    <span className="material-symbols-outlined text-sm">person_add</span>
                    Add Guest
                  </button>
                  <a
                    href="/guest-import-template.csv"
                    download="guest-import-template.csv"
                    className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-surface-container rounded-full text-xs sm:text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors border border-outline-variant/20"
                  >
                    <span className="material-symbols-outlined text-sm">download</span>
                    CSV Template
                  </a>
                  <label className="cursor-pointer inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-surface-container rounded-full text-xs sm:text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors border border-outline-variant/20">
                    <span className="material-symbols-outlined text-sm">upload_file</span>
                    Import CSV
                    <input type="file" accept=".csv" onChange={handleCsvFileChange} className="hidden" />
                  </label>
                </>
              )}
              {activeTab === 'design' && (
                <label className="cursor-pointer inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-brand text-white rounded-full text-xs sm:text-sm font-medium hover:bg-brand-dim transition-colors shadow-md shadow-brand/20">
                  <span className="material-symbols-outlined text-sm">{event?.background_image ? 'upload' : 'upload_file'}</span>
                  {event?.background_image ? 'Replace Template' : 'Upload Graphic'}
                  <input type="file" accept="image/*" onChange={handleTemplateFileChange} className="hidden" />
                </label>
              )}
              {activeTab === 'sharing' && (
                <button
                  onClick={handleCopyStaffLink}
                  className="inline-flex items-center gap-2 px-3 sm:px-4 py-2 bg-surface-container rounded-full text-xs sm:text-sm font-medium text-on-surface hover:bg-surface-container-high transition-colors border border-outline-variant/20"
                >
                  <span className="material-symbols-outlined text-sm">link</span>
                  Copy Staff Link
                </button>
              )}
            </div>
          </div>
        </OrganizerWorkspaceHeader>

        {user && !user.email_verified && <VerificationBanner />}

        <section className="px-4 sm:px-6 lg:px-12 py-8 lg:py-10 max-w-7xl mx-auto pb-24">
          {/* Event header */}
          <div className="mb-8 lg:mb-10">
            <div className="flex flex-col gap-4">
              <div>
                {event?.celebration && (
                  <Link
                    href={`/celebrations/${event.celebration.id}`}
                    className="mb-2 inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-xs font-semibold text-brand hover:bg-brand/15"
                  >
                    <span className="material-symbols-outlined text-sm" aria-hidden="true">celebration</span>
                    Part of {event.celebration.name}
                  </Link>
                )}
                <h1 className="font-headline text-3xl sm:text-4xl font-light tracking-tight text-on-surface mb-2">
                  {event?.name}
                </h1>
                <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-3">
                  <span className="flex items-center gap-1.5 text-on-surface-variant text-sm">
                    <span className="material-symbols-outlined text-sm">calendar_today</span>
                    {event?.date}
                  </span>
                  {event?.description && (
                    <span className="text-on-surface-variant text-sm">{event.description}</span>
                  )}
                </div>
              </div>
            </div>
          </div>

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

          {event?.plan && <EventPlanCard plan={event.plan} onUpgrade={() => openUpgrade()} />}

          <div ref={tabsRef} className="mb-8 lg:mb-10 scroll-mt-24">
            <div className="inline-flex flex-wrap gap-2 rounded-[2rem] border border-white/50 bg-white/70 p-2 shadow-sm backdrop-blur-xl">
              {EVENT_TABS.map((tab) => {
                const isActive = activeTab === tab.id;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-2.5 text-sm font-medium transition-all ${isActive
                      ? 'bg-brand text-white shadow-md shadow-brand/20'
                      : 'text-on-surface-variant hover:bg-surface-container hover:text-on-surface'
                      }`}
                  >
                    <span className="material-symbols-outlined text-[18px]" style={isActive ? { fontVariationSettings: "'FILL' 1" } : undefined}>
                      {tab.icon}
                    </span>
                    {tab.label}
                  </button>
                );
              })}
            </div>
            <p className="text-sm text-on-surface-variant mt-4">{activeEventTab.description}</p>
          </div>

          {activeTab === 'home' && event && (
            <EventHomeSection event={event} stats={stats} onGoTo={goToTab} />
          )}

          {activeTab === 'guests' && (
            <>
            <EventGuestsSection
              invitations={invitations}
              invitationsLoading={invitationsLoading}
              invitationCount={invitationCount}
              totalGuests={stats?.total_invitations ?? invitationCount}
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
            />
          )}

          {activeTab === 'reminders' && event && (
            <EventRemindersSection event={event} onUpgrade={() => openUpgrade('Automatic RSVP reminders come with a paid plan.')} />
          )}

          {activeTab === 'aso_ebi' && event && (
            <div className="-mt-12">
              {event.celebration && (
                <p className="mt-12 rounded-3xl border border-white/50 bg-white/70 px-5 py-4 text-sm text-on-surface-variant">
                  This event is part of{' '}
                  <Link href={`/celebrations/${event.celebration.id}`} className="font-semibold text-brand hover:underline">
                    {event.celebration.name}
                  </Link>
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
            <div className="-mt-12">
              {event.celebration && (
                <p className="mt-12 rounded-3xl border border-white/50 bg-white/70 px-5 py-4 text-sm text-on-surface-variant">
                  This event is part of{' '}
                  <Link href={`/celebrations/${event.celebration.id}`} className="font-semibold text-brand hover:underline">
                    {event.celebration.name}
                  </Link>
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
        </section>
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
        automatic={Boolean(event?.plan?.auto_send)}
        onConfirm={handleBulkSendWhatsApp}
        onCancel={() => setShowBulkWhatsAppModal(false)}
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
          className="fixed bottom-6 right-4 sm:bottom-8 sm:right-8 bg-on-lp-background text-lp-background w-14 h-14 rounded-full flex items-center justify-center shadow-2xl hover:scale-110 active:scale-95 transition-all z-50"
        >
          <span className="material-symbols-outlined">person_add</span>
        </button>
      )}
    </div>
  );
}
