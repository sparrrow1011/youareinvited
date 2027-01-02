'use client';

import Link from 'next/link';
import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import {
  AccountSettings,
  Event,
  authService,
  eventService,
  resolveMediaUrl,
} from '@/lib/api';
import VerificationBanner from '@/components/VerificationBanner';
import ReferralCard from '@/components/ReferralCard';
import PurchaseHistory from '@/components/PurchaseHistory';
import AppTopBar from '@/components/bidden/AppTopBar';
import '@/components/bidden/home.css';
import '@/components/bidden/guestpage.css';
import '@/components/bidden/settings.css';

const getErrorMessage = (error: unknown, fallback: string) => {
  if (
    typeof error === 'object' &&
    error !== null &&
    'response' in error &&
    typeof (error as { response?: { data?: { detail?: string } } }).response?.data?.detail === 'string'
  ) {
    return (error as { response?: { data?: { detail?: string } } }).response?.data?.detail || fallback;
  }

  if (error instanceof Error && error.message) {
    return error.message;
  }

  return fallback;
};

const SECTIONS = [
  { id: 'brand', label: 'Brand', icon: 'palette' },
  { id: 'profile', label: 'Profile', icon: 'person' },
  { id: 'plan', label: 'Plan & billing', icon: 'receipt_long' },
  { id: 'refer', label: 'Refer a host', icon: 'redeem' },
  { id: 'security', label: 'Gate security', icon: 'shield_lock' },
  { id: 'ready', label: 'What’s ready', icon: 'task_alt' },
  { id: 'data', label: 'Your data', icon: 'database' },
];

export default function SettingsPage() {
  const [settings, setSettings] = useState<AccountSettings | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [historySettled, setHistorySettled] = useState(false);

  const [profileForm, setProfileForm] = useState({
    displayName: '',
    email: '',
    currentPassword: '',
    newPassword: '',
  });
  const [brandForm, setBrandForm] = useState({
    brandName: '',
    showEventBranding: false,
    defaultWhatsAppMessage: '',
  });
  const [brandLogoFile, setBrandLogoFile] = useState<File | null>(null);
  const [brandLogoPreview, setBrandLogoPreview] = useState('');
  const [clearBrandLogo, setClearBrandLogo] = useState(false);

  const [profileSaving, setProfileSaving] = useState(false);
  const [brandSaving, setBrandSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const [profileStatus, setProfileStatus] = useState('');
  const [brandStatus, setBrandStatus] = useState('');
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteEmail, setDeleteEmail] = useState('');
  const [deleteConfirmation, setDeleteConfirmation] = useState('');
  const [confirmSignOutAll, setConfirmSignOutAll] = useState(false);
  const [signingOutAll, setSigningOutAll] = useState(false);

  useEffect(() => {
    let isMounted = true;

    const loadData = async () => {
      try {
        const [settingsResult, eventsResult] = await Promise.allSettled([
          authService.getSettings(),
          eventService.getAll(),
        ]);

        if (settingsResult.status === 'rejected') {
          throw settingsResult.reason;
        }

        if (!isMounted) return;

        setSettings(settingsResult.value);
        setProfileForm({
          displayName: settingsResult.value.display_name,
          email: settingsResult.value.email,
          currentPassword: '',
          newPassword: '',
        });
        setBrandForm({
          brandName: settingsResult.value.brand_name,
          showEventBranding: settingsResult.value.show_event_branding,
          defaultWhatsAppMessage: settingsResult.value.default_whatsapp_message_template,
        });

        if (eventsResult.status === 'fulfilled') {
          setEvents(eventsResult.value);
        } else {
          setEvents([]);
        }
      } catch (error) {
        if (!isMounted) return;
        setPageError(getErrorMessage(error, 'Failed to load your settings.'));
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    };

    loadData();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => () => {
    if (brandLogoPreview) {
      URL.revokeObjectURL(brandLogoPreview);
    }
  }, [brandLogoPreview]);

  const protectedEvents = events.filter((event) => event.has_security_pin);
  const unprotectedEvents = events.filter((event) => !event.has_security_pin);
  const brandLogoUrl = clearBrandLogo
    ? ''
    : brandLogoPreview || resolveMediaUrl(settings?.brand_logo_url);
  const hasBrandIdentity = Boolean(brandForm.brandName.trim() || brandLogoUrl);
  const organizerBrandName = brandForm.brandName.trim() || settings?.brand_name || '';
  const organizerBrandLogoUrl = brandLogoUrl;
  const organizerDisplayName = settings?.display_name || 'Organizer';
  const organizerIdentityName = organizerBrandName || organizerDisplayName;
  const organizerIdentityMeta = organizerBrandName && organizerDisplayName !== 'Organizer'
    ? `${organizerDisplayName} · Organizer`
    : 'Organizer';
  const invitationAssetsReady = settings?.media_storage !== 'unconfigured';

  const handleBrandLogoChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (brandLogoPreview) {
      URL.revokeObjectURL(brandLogoPreview);
    }

    setBrandLogoFile(file);
    setBrandLogoPreview(URL.createObjectURL(file));
    setClearBrandLogo(false);
    setBrandStatus('');
  };

  const handleProfileSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setProfileSaving(true);
    setProfileStatus('');
    setPageError('');

    try {
      const updatedSettings = await authService.updateSettings({
        display_name: profileForm.displayName.trim(),
        email: profileForm.email.trim(),
        ...(profileForm.currentPassword || profileForm.newPassword
          ? {
            current_password: profileForm.currentPassword,
            new_password: profileForm.newPassword,
          }
          : {}),
      });

      setSettings(updatedSettings);
      setProfileForm((current) => ({
        ...current,
        displayName: updatedSettings.display_name,
        email: updatedSettings.email,
        currentPassword: '',
        newPassword: '',
      }));
      setProfileStatus('Profile updated.');
    } catch (error) {
      setPageError(getErrorMessage(error, 'Failed to update your profile.'));
    } finally {
      setProfileSaving(false);
    }
  };

  const handleBrandSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setBrandSaving(true);
    setBrandStatus('');
    setPageError('');

    try {
      const formData = new FormData();
      formData.append('brand_name', brandForm.brandName.trim());
      formData.append('show_event_branding', String(brandForm.showEventBranding));
      formData.append('default_whatsapp_message_template', brandForm.defaultWhatsAppMessage.trim());

      if (clearBrandLogo) {
        formData.append('clear_brand_logo', 'true');
      }

      if (brandLogoFile) {
        formData.append('brand_logo', brandLogoFile);
      }

      const updatedSettings = await authService.updateSettings(formData);
      setSettings(updatedSettings);
      setBrandForm({
        brandName: updatedSettings.brand_name,
        showEventBranding: updatedSettings.show_event_branding,
        defaultWhatsAppMessage: updatedSettings.default_whatsapp_message_template,
      });
      setBrandLogoFile(null);
      if (brandLogoPreview) {
        URL.revokeObjectURL(brandLogoPreview);
      }
      setBrandLogoPreview('');
      setClearBrandLogo(false);
      setBrandStatus('Brand settings saved.');
    } catch (error) {
      setPageError(getErrorMessage(error, 'Failed to save brand settings.'));
    } finally {
      setBrandSaving(false);
    }
  };

  const handleExport = async () => {
    setExporting(true);
    setPageError('');

    try {
      const blob = await authService.exportData();
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'bidden-account-export.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (error) {
      setPageError(getErrorMessage(error, 'Failed to export your account data.'));
    } finally {
      setExporting(false);
    }
  };

  const handleSignOutEverywhere = async () => {
    setSigningOutAll(true);
    setPageError('');
    try {
      await authService.logoutEverywhere();
      window.location.href = '/login?reason=signed-out-everywhere';
    } catch (error) {
      setPageError(getErrorMessage(error, 'Could not sign out your other devices. Try again.'));
      setSigningOutAll(false);
      setConfirmSignOutAll(false);
    }
  };

  const handleDeleteAccount = async (event: FormEvent) => {
    event.preventDefault();
    if (deleteConfirmation !== 'DELETE') {
      setPageError('Type DELETE to confirm account removal.');
      return;
    }

    setDeleting(true);
    setPageError('');

    try {
      await authService.deleteAccount(settings?.has_password === false ? { email: deleteEmail } : { password: deletePassword });
      await authService.logout();
      window.location.href = '/';
    } catch (error) {
      const fields = (error as { response?: { data?: { password?: string[]; email?: string[] } } }).response?.data;
      setPageError(fields?.password?.[0] || fields?.email?.[0] || getErrorMessage(error, 'Failed to delete your account.'));
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="ba-home min-h-screen">
        <AppTopBar user={settings} />
        <main className="ba-home-main">
          <div className="ba-st-skel" role="status" aria-label="Loading settings"><i /><i /><i /></div>
        </main>
      </div>
    );
  }

  if (!settings) {
    return (
      <div className="ba-home min-h-screen">
        <AppTopBar user={null} />
        <main className="ba-home-main">
          <div className="ba-card ba-st-sec ba-st-fail">
            <p className="ba-st-err" role="alert">{pageError || 'Unable to load settings.'}</p>
            <Link href="/dashboard" className="ba-ghost">
              <span className="material-symbols-outlined" aria-hidden="true">arrow_back</span>
              Back to home
            </Link>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="ba-home min-h-screen">
      <AppTopBar user={settings} />
      {!settings.email_verified && <VerificationBanner />}

      <main className="ba-home-main">
        <div className="ba-hello">
          <div>
            <p className="ba-kicker">Settings</p>
            <h1 className="ba-title">Your <em>workspace.</em></h1>
          </div>
          <div className="ba-st-id">
            {organizerBrandLogoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={organizerBrandLogoUrl} alt={`${organizerIdentityName} logo`} className="ba-st-id-logo" />
            ) : (
              <span className="ba-st-id-av" aria-hidden="true">{settings.avatar_initial}</span>
            )}
            <div className="ba-st-id-text">
              <p className="ba-st-id-name">{organizerIdentityName}</p>
              <p className="ba-st-id-meta">{organizerIdentityMeta}</p>
            </div>
          </div>
        </div>

        {pageError && <p className="ba-st-alert" role="alert">{pageError}</p>}

        <div className="ba-st-wrap">
          <nav className="ba-st-nav" aria-label="Settings sections">
            {SECTIONS.filter((s) => s.id !== 'refer' || settings.referral_max_kobo > 0).map((section) => (
              <a key={section.id} href={`#${section.id}`} className="ba-st-nav-link">
                <span className="material-symbols-outlined" aria-hidden="true">{section.icon}</span>
                {section.label}
              </a>
            ))}
            <Link href="/support" className="ba-st-nav-link is-muted">
              <span className="material-symbols-outlined" aria-hidden="true">support_agent</span>
              Support
            </Link>
          </nav>

          <div className="ba-st-body">
            {/* ── Brand ── */}
            <form id="brand" onSubmit={handleBrandSubmit} className="ba-card ba-st-sec" aria-labelledby="st-brand-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Brand identity</p>
                  <h2 id="st-brand-title" className="ba-st-h">Your <em>brand</em></h2>
                  <p className="ba-st-sub">
                    Your workspace always uses your brand. The switch below decides whether guest-facing pages, default
                    invite cards, security screens and the share message carry it too.
                  </p>
                </div>
                {brandStatus && <p className="ba-st-ok" role="status"><span className="material-symbols-outlined" aria-hidden="true">check_circle</span>{brandStatus}</p>}
              </header>

              <div className="ba-st-brand">
                <div>
                  <div className={`ba-st-logo${brandLogoUrl ? ' has-img' : ''}`}>
                    {brandLogoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={brandLogoUrl} alt="Brand logo preview" />
                    ) : (
                      <div className="ba-st-logo-empty">
                        <span className="ba-st-logo-mark" aria-hidden="true">{(brandForm.brandName || settings.display_name).charAt(0).toUpperCase()}</span>
                        <p className="ba-st-logo-name">{brandForm.brandName || settings.display_name}</p>
                        <p className="ba-st-logo-hint">Upload a logo, or keep a simple text brand.</p>
                      </div>
                    )}
                  </div>
                  <div className="ba-st-logo-acts">
                    <label className={`ba-ghost ba-st-upload${settings.can_upload_brand_logo ? '' : ' is-off'}`}>
                      <span className="material-symbols-outlined" aria-hidden="true">upload</span>
                      Upload logo
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        className="sr-only"
                        onChange={handleBrandLogoChange}
                        disabled={!settings.can_upload_brand_logo}
                      />
                    </label>
                    {(brandLogoUrl || settings.brand_logo_url) && (
                      <button
                        type="button"
                        onClick={() => {
                          setClearBrandLogo(true);
                          setBrandLogoFile(null);
                          if (brandLogoPreview) {
                            URL.revokeObjectURL(brandLogoPreview);
                          }
                          setBrandLogoPreview('');
                        }}
                        className="ba-st-text-btn"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                  {!settings.can_upload_brand_logo && (
                    <p className="ba-st-note">Logo uploads aren&apos;t on for this account yet. Contact support to turn them on.</p>
                  )}
                </div>

                <div className="ba-st-fields">
                  <label className="ba-st-field">
                    <span className="ba-gp-lbl">Brand name</span>
                    <input
                      value={brandForm.brandName}
                      onChange={(event) => setBrandForm((current) => ({ ...current, brandName: event.target.value }))}
                      className="ba-in"
                      placeholder="Your studio or event brand"
                    />
                  </label>

                  <label className="ba-st-field">
                    <span className="ba-gp-lbl">Default WhatsApp message</span>
                    <textarea
                      value={brandForm.defaultWhatsAppMessage}
                      onChange={(event) => setBrandForm((current) => ({ ...current, defaultWhatsAppMessage: event.target.value }))}
                      rows={8}
                      className="ba-in ba-in-area ba-st-area"
                      placeholder="Use {{brand_name}}, {{name}}, {{seat_number}}, {{tag}}, and {{link}} placeholders."
                    />
                    <span className="ba-st-note">New events use this message when their own is left blank.</span>
                  </label>

                  <div className="ba-st-switch-row">
                    <div>
                      <p className="ba-st-switch-title">Show my brand to guests</p>
                      <p className="ba-st-note">
                        {hasBrandIdentity
                          ? 'On invitation pages, security screens, default invite cards and the share message.'
                          : 'Add a brand name or logo first, then this applies across your events.'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setBrandForm((current) => ({ ...current, showEventBranding: !current.showEventBranding }))}
                      className="ba-rm-switch ba-st-switch"
                      role="switch"
                      aria-checked={brandForm.showEventBranding}
                      aria-label="Toggle guest-facing brand identity"
                    />
                  </div>

                  <div className="ba-st-save">
                    <button type="submit" disabled={brandSaving} className="fx-pill ba-st-btn">
                      {brandSaving ? 'Saving…' : 'Save brand'}
                    </button>
                  </div>
                </div>
              </div>
            </form>

            {/* ── Profile ── */}
            <form id="profile" onSubmit={handleProfileSubmit} className="ba-card ba-st-sec" aria-labelledby="st-profile-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Organizer profile</p>
                  <h2 id="st-profile-title" className="ba-st-h">About <em>you</em></h2>
                  <p className="ba-st-sub">Your name, sign-in email and password. With no logo set, your avatar uses the first letter of your name.</p>
                </div>
                {profileStatus && <p className="ba-st-ok" role="status"><span className="material-symbols-outlined" aria-hidden="true">check_circle</span>{profileStatus}</p>}
              </header>

              <div className="ba-st-grid2">
                <label className="ba-st-field">
                  <span className="ba-gp-lbl">Display name</span>
                  <input
                    value={profileForm.displayName}
                    onChange={(event) => setProfileForm((current) => ({ ...current, displayName: event.target.value }))}
                    className="ba-in"
                    placeholder="Your organizer name"
                  />
                </label>
                <label className="ba-st-field">
                  <span className="ba-gp-lbl">Email</span>
                  <input
                    type="email"
                    value={profileForm.email}
                    onChange={(event) => setProfileForm((current) => ({ ...current, email: event.target.value }))}
                    className="ba-in"
                    placeholder="name@example.com"
                  />
                </label>
              </div>

              <fieldset className="ba-st-pw">
                <legend className="ba-st-pw-legend">Change password <span>(optional)</span></legend>
                <div className="ba-st-grid2">
                  <label className="ba-st-field">
                    <span className="ba-gp-lbl">Current password</span>
                    <input
                      type="password"
                      autoComplete="current-password"
                      value={profileForm.currentPassword}
                      onChange={(event) => setProfileForm((current) => ({ ...current, currentPassword: event.target.value }))}
                      className="ba-in"
                      placeholder="Needed to change it"
                    />
                  </label>
                  <label className="ba-st-field">
                    <span className="ba-gp-lbl">New password</span>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={profileForm.newPassword}
                      onChange={(event) => setProfileForm((current) => ({ ...current, newPassword: event.target.value }))}
                      className="ba-in"
                      placeholder="Leave blank to keep it"
                    />
                  </label>
                </div>
              </fieldset>

              <div className="ba-st-save">
                <button type="submit" disabled={profileSaving} className="fx-pill ba-st-btn">
                  {profileSaving ? 'Saving…' : 'Save profile'}
                </button>
              </div>

              <div className="ba-st-out">
                <div>
                  <p className="ba-st-switch-title">Sign out of all devices</p>
                  <p className="ba-st-note">
                    Signs you out everywhere you use bidden, including phones, other browsers and this one. Changing your password does this too.
                  </p>
                </div>
                {confirmSignOutAll ? (
                  <div className="ba-st-out-acts" role="group" aria-label="Confirm signing out of all devices">
                    <button type="button" onClick={handleSignOutEverywhere} disabled={signingOutAll} className="fx-pill ba-st-btn">
                      {signingOutAll ? 'Signing out…' : 'Yes, sign out'}
                    </button>
                    <button type="button" onClick={() => setConfirmSignOutAll(false)} disabled={signingOutAll} className="ba-ghost">
                      Cancel
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => setConfirmSignOutAll(true)} className="ba-ghost">
                    <span className="material-symbols-outlined" aria-hidden="true">devices</span>
                    Sign out everywhere
                  </button>
                )}
              </div>
            </form>

            {/* ── Plan ── */}
            <section id="plan" className="ba-card ba-st-sec" aria-labelledby="st-plan-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Plan and billing</p>
                  <h2 id="st-plan-title" className="ba-st-h">Plan <em>&amp; purchases</em></h2>
                </div>
              </header>
              <div className="ba-st-plan">
                <div className="ba-st-plan-card">
                  <p className="ba-st-plan-k">How plans work</p>
                  <p className="ba-st-plan-name">Pay per event</p>
                  <p className="ba-st-plan-text">
                    Free events allow 50 guests and carry a watermark. Upgrade any event from its page. Planner plans are on the Planner page.
                  </p>
                </div>
                <div className="ba-st-tile">
                  <p className="ba-gp-lbl">Payment questions</p>
                  <p className="ba-st-tile-text">
                    Payments are processed by Paystack. For refunds or a problem with a payment, contact support with the reference below.
                  </p>
                  <Link href="/support" className="ba-st-link">
                    <span className="material-symbols-outlined" aria-hidden="true">support_agent</span>
                    Contact support about billing
                  </Link>
                </div>
              </div>
              <div className="ba-st-history">
                <h3 className="ba-gp-lbl">Purchase history</h3>
                <PurchaseHistory onSettled={() => setHistorySettled(true)} />
              </div>
            </section>

            {/* ── Bring another host ── */}
            <ReferralCard id="refer" ready={historySettled} className="ba-card ba-st-sec" />

            {/* ── Security ── */}
            <section id="security" className="ba-card ba-st-sec" aria-labelledby="st-security-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Gate security</p>
                  <h2 id="st-security-title" className="ba-st-h">Who gets <em>in</em></h2>
                  <p className="ba-st-sub">Guest QR codes always open the check-in flow. A gate PIN is set per event, on its Gate &amp; sharing tab.</p>
                </div>
                <p className="ba-st-bignum">
                  {settings.protected_events}<span>of {settings.total_events} event{settings.total_events === 1 ? '' : 's'} {settings.protected_events === 1 ? 'has' : 'have'} a PIN</span>
                </p>
              </header>

              <ul className="ba-st-list">
                {protectedEvents.slice(0, 3).map((event) => (
                  <li key={event.id}>
                    <Link href={`/events/${event.id}?tab=sharing`} className="ba-st-row">
                      <span className="ba-st-row-icon is-on" aria-hidden="true"><span className="material-symbols-outlined">lock</span></span>
                      <span className="ba-st-row-text">
                        <span className="ba-st-row-name">{event.name}</span>
                        <span className="ba-st-row-meta">{event.date} · PIN is on</span>
                      </span>
                      <span className="material-symbols-outlined ba-st-row-go" aria-hidden="true">north_east</span>
                    </Link>
                  </li>
                ))}
              </ul>
              {protectedEvents.length === 0 && (
                <p className="ba-st-empty">No events have a gate PIN yet. Open an event&apos;s Gate &amp; sharing tab to set one.</p>
              )}
              {unprotectedEvents.length > 0 && (
                <p className="ba-st-note ba-st-gap">
                  {unprotectedEvents.length} event{unprotectedEvents.length === 1 ? '' : 's'} still need a gate PIN.
                </p>
              )}
            </section>

            {/* ── Readiness ── */}
            <section id="ready" className="ba-card ba-st-sec" aria-labelledby="st-ready-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Workspace readiness</p>
                  <h2 id="st-ready-title" className="ba-st-h">What&apos;s <em>ready</em></h2>
                </div>
              </header>
              <ul className="ba-st-ready">
                <li>
                  <span className="ba-st-row-icon is-on" aria-hidden="true"><span className="material-symbols-outlined">check</span></span>
                  <div>
                    <p className="ba-st-row-name">Guest links · live and ready</p>
                    <p className="ba-st-note">Invitation pages, QR routes and staff check-in links follow your live event automatically.</p>
                  </div>
                </li>
                <li>
                  <span className={`ba-st-row-icon${settings.can_upload_brand_logo ? ' is-on' : ''}`} aria-hidden="true">
                    <span className="material-symbols-outlined">{settings.can_upload_brand_logo ? 'check' : 'schedule'}</span>
                  </span>
                  <div>
                    <p className="ba-st-row-name">Brand uploads · {settings.can_upload_brand_logo ? 'ready' : 'available on request'}</p>
                    <p className="ba-st-note">
                      {settings.can_upload_brand_logo
                        ? 'Upload and refresh your logo whenever your brand changes.'
                        : 'Logo uploads can be turned on for your account. Contact support to add a brand logo.'}
                    </p>
                  </div>
                </li>
                <li>
                  <span className={`ba-st-row-icon${invitationAssetsReady ? ' is-on' : ''}`} aria-hidden="true">
                    <span className="material-symbols-outlined">{invitationAssetsReady ? 'check' : 'schedule'}</span>
                  </span>
                  <div>
                    <p className="ba-st-row-name">Invitation designs · {invitationAssetsReady ? 'ready' : 'available on request'}</p>
                    <p className="ba-st-note">
                      {invitationAssetsReady
                        ? 'Card uploads, QR images and generated invites are available for active events.'
                        : 'Card uploads and generated invites can be turned on for your account. Contact support to turn this on.'}
                    </p>
                  </div>
                </li>
              </ul>
            </section>

            {/* ── Data ── */}
            <section id="data" className="ba-card ba-st-sec" aria-labelledby="st-data-title">
              <header className="ba-st-hd">
                <div>
                  <p className="ba-kicker">Data controls</p>
                  <h2 id="st-data-title" className="ba-st-h">Your <em>data</em></h2>
                  <p className="ba-st-sub">
                    Export your organizer data as JSON for backup or moving elsewhere. Deleting the account removes your
                    profile, events, guests and generated invitations.
                  </p>
                </div>
              </header>

              <div className="ba-st-data">
                <div className="ba-st-tile">
                  <p className="ba-gp-lbl">Export</p>
                  <p className="ba-st-tile-text">A copy of everything in your account, in one file.</p>
                  <div className="ba-st-tile-acts">
                    <button type="button" onClick={handleExport} disabled={exporting} className="fx-pill ba-st-btn">
                      <span className="material-symbols-outlined" aria-hidden="true">download</span>
                      {exporting ? 'Exporting…' : 'Export my data'}
                    </button>
                    <Link href="/support" className="ba-st-link">Need help first?</Link>
                  </div>
                </div>

                <form onSubmit={handleDeleteAccount} className="ba-st-danger">
                  <p className="ba-st-danger-k">Delete account</p>
                  <p className="ba-st-tile-text">
                    This is permanent. It deletes your events, guest lists, photos, gifts and aso-ebi orders. We keep
                    records of payments you made to us, without your name or email. Confirm with your{' '}
                    {settings.has_password ? 'password' : 'email address'} and type DELETE.
                  </p>
                  <div className="ba-st-grid2">
                    <label className="ba-st-field">
                      <span className="ba-gp-lbl">{settings.has_password ? 'Password' : 'Email address'}</span>
                      <input
                        type={settings.has_password ? 'password' : 'email'}
                        autoComplete={settings.has_password ? 'current-password' : 'email'}
                        value={settings.has_password ? deletePassword : deleteEmail}
                        onChange={(event) => (settings.has_password ? setDeletePassword : setDeleteEmail)(event.target.value)}
                        className="ba-in"
                        placeholder={settings.has_password ? 'Your current password' : 'The email you sign in with'}
                      />
                    </label>
                    <label className="ba-st-field">
                      <span className="ba-gp-lbl">Type DELETE</span>
                      <input
                        value={deleteConfirmation}
                        onChange={(event) => setDeleteConfirmation(event.target.value)}
                        className="ba-in"
                        placeholder="DELETE"
                      />
                    </label>
                  </div>
                  <button type="submit" disabled={deleting} className="ba-st-danger-btn">
                    <span className="material-symbols-outlined" aria-hidden="true">delete_forever</span>
                    {deleting ? 'Deleting…' : 'Delete account'}
                  </button>
                </form>
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  );
}
