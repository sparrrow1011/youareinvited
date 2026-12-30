'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import Dialog from '@/components/Dialog';
import GuestPage from '@/components/guest/GuestPage';
import { invitationService, resolveMediaUrl, type Invitation } from '@/lib/api';
import { THEMES } from '@/themes';
import './guest/preview.css';

type InvitationPreviewModalProps = {
  invitationId: string | null;
  invitationName?: string;
  onClose: () => void;
};

type View = 'now' | 'open' | 'replied' | 'day' | 'after';

const VIEWS: { id: View; label: string }[] = [
  { id: 'now', label: 'As it is now' },
  { id: 'open', label: 'Before reply' },
  { id: 'replied', label: 'Replied' },
  { id: 'day', label: 'On the day' },
  { id: 'after', label: 'After the event' },
];

/** Show the guest page as it would look in each state, without saving anything. */
function patched(inv: Invitation, view: View): Invitation {
  const now = new Date().toISOString();
  if (view === 'now') return inv;
  if (view === 'open') {
    return { ...inv, rsvp_responded_at: null, rsvp_attending: false, checked_in: false, checked_in_at: null } as Invitation;
  }
  const count = inv.rsvp_guest_count || inv.party_size || 1;
  const replied = { ...inv, rsvp_responded_at: inv.rsvp_responded_at || now, rsvp_attending: true, rsvp_guest_count: count };
  if (view === 'replied') return { ...replied, checked_in: false, checked_in_at: null } as Invitation;
  if (view === 'after') return { ...replied, event_is_over: true } as Invitation;
  return { ...replied, checked_in: true, checked_in_at: inv.checked_in_at || now, arrived_count: inv.arrived_count || count } as Invitation;
}

function when(iso?: string | null) {
  if (!iso) return '';
  return new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
}

export default function InvitationPreviewModal({ invitationId, invitationName, onClose }: InvitationPreviewModalProps) {
  const titleId = useId();
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [error, setError] = useState('');
  const [view, setView] = useState<View>('now');
  const [copied, setCopied] = useState(false);
  const [replay, setReplay] = useState(0);

  useEffect(() => {
    if (!invitationId) return;
    setInvitation(null);
    setError('');
    setView('now');
    invitationService.getById(invitationId)
      .then(setInvitation)
      .catch(() => setError('Could not load this invitation.'));
  }, [invitationId]);

  const shown = useMemo(() => (invitation ? patched(invitation, view) : null), [invitation, view]);
  const theme = invitation?.event_theme ? THEMES.find((t) => t.id === invitation.event_theme) : undefined;
  const link = invitation?.invitation_url || (invitationId && typeof window !== 'undefined' ? `${window.location.origin}/invite/${invitationId}` : '');

  const copyLink = async () => {
    if (!invitation || !link) return;
    try {
      await navigator.clipboard.writeText(link);
      invitationService.trackShare(invitation.id, 'link').catch(() => undefined);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard can be blocked; the link is still on screen.
    }
  };

  const sendWhatsApp = () => {
    if (!invitation?.whatsapp_share_url) return;
    invitationService.trackShare(invitation.id, 'whatsapp').catch(() => undefined);
    window.open(invitation.whatsapp_share_url, '_blank', 'noopener');
  };

  const reply = !invitation?.rsvp_responded_at
    ? { text: 'No reply yet', tone: 'wait' }
    : invitation.rsvp_attending
      ? { text: `Coming · ${invitation.rsvp_guest_count || 1} of ${invitation.party_size || 1}`, tone: 'yes' }
      : { text: "Can't make it", tone: 'no' };
  const gate = invitation?.checked_in
    ? { text: `Checked in${invitation.checked_in_at ? ` · ${when(invitation.checked_in_at)}` : ''}`, tone: 'yes' }
    : { text: 'Not at the gate yet', tone: 'wait' };

  const timeline = invitation
    ? ([
        invitation.first_viewed_at && { icon: 'visibility', text: 'Opened their invitation', at: invitation.first_viewed_at },
        invitation.view_count > 1 && invitation.last_viewed_at && { icon: 'history', text: `Opened it ${invitation.view_count} times`, at: invitation.last_viewed_at },
        invitation.rsvp_responded_at && {
          icon: invitation.rsvp_attending ? 'event_available' : 'event_busy',
          text: invitation.rsvp_attending ? 'Said they are coming' : "Said they can't make it",
          at: invitation.rsvp_responded_at,
        },
        invitation.checked_in_at && { icon: 'qr_code_scanner', text: 'Checked in at the gate', at: invitation.checked_in_at },
      ].filter(Boolean) as { icon: string; text: string; at: string }[])
        .sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime())
    : [];

  return (
    <Dialog
      open={Boolean(invitationId)}
      onClose={onClose}
      labelledBy={titleId}
      initialFocusRef={closeButtonRef}
      backdropClassName="z-[105] bg-black/60 p-3 sm:p-6"
      panelClassName="bidden fx ba-app ba-pv"
      renderBackdrop={(props, panel) => (
        <motion.div className={props.className} onMouseDown={props.onMouseDown} initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          {panel}
        </motion.div>
      )}
      renderPanel={(props) => (
        <motion.div
          ref={props.ref}
          role={props.role}
          aria-modal={props['aria-modal']}
          aria-labelledby={props['aria-labelledby']}
          aria-describedby={props['aria-describedby']}
          aria-label={props['aria-label']}
          tabIndex={props.tabIndex}
          className={props.className}
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.18, ease: 'easeOut' }}
        >
          {props.children}
        </motion.div>
      )}
    >
      {() => (
        <div className="ba-pv-grid">
          <div className="ba-pv-stage">
            <div className="ba-pv-views" role="tablist" aria-label="Show the guest page">
              {VIEWS.map((v) => (
                <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={view === v.id ? 'on' : ''} onClick={() => setView(v.id)}>
                  {v.label}
                </button>
              ))}
            </div>
            <div className="ba-pv-phone">
              <div className="ba-pv-screen">
                {shown ? (
                  <GuestPage key={`${shown.id}-${view}`} invitation={shown} preview replayReveal={replay} />
                ) : (
                  <div className="ba-pv-loading" role="status">{error || 'Loading…'}</div>
                )}
              </div>
            </div>
            <p className="ba-pv-note">This is what {invitationName || 'your guest'} sees. Nothing you tap here is saved.</p>
            {shown && (shown.event_theme_data?.reveal === false ? (
              <p className="ba-pv-note">The opening is switched off in Design.</p>
            ) : (
              <button type="button" className="ba-pv-replay" onClick={() => setReplay((n) => n + 1)}>
                <span className="material-symbols-outlined" aria-hidden="true">play_circle</span>
                Play opening
              </button>
            ))}
          </div>

          <aside className="ba-pv-side">
            <div className="ba-pv-hd">
              <div className="min-w-0">
                <p className="ba-kicker">Guest page</p>
                <h2 id={titleId} className="ba-pv-name">{invitation?.name || invitationName || 'Invitation'}</h2>
                {invitation && (
                  <p className="ba-pv-meta">
                    {[invitation.tag, invitation.table_number && `Table ${invitation.table_number}`, invitation.seat_number && `Seat ${invitation.seat_number}`, `Admits ${invitation.party_size || 1}`]
                      .filter(Boolean).join(' · ')}
                  </p>
                )}
              </div>
              <button ref={closeButtonRef} type="button" onClick={onClose} className="ba-icon-btn" aria-label="Close preview">
                <span className="material-symbols-outlined" aria-hidden="true">close</span>
              </button>
            </div>

            {invitation && (
              <>
                <div className="ba-pv-status">
                  <div><span>Reply</span><b className={`is-${reply.tone}`}>{reply.text}</b></div>
                  <div><span>Gate</span><b className={`is-${gate.tone}`}>{gate.text}</b></div>
                  <div><span>Their page</span><b>{theme ? theme.name : 'bidden'} look</b></div>
                </div>

                <div className="ba-pv-block">
                  <p className="ba-kicker">What happened</p>
                  {timeline.length > 0 ? (
                    <ol className="ba-pv-tl">
                      {timeline.map((item) => (
                        <li key={item.text}>
                          <span className="material-symbols-outlined" aria-hidden="true">{item.icon}</span>
                          <div><b>{item.text}</b><small>{when(item.at)}</small></div>
                        </li>
                      ))}
                    </ol>
                  ) : (
                    <p className="ba-pv-empty">They have not opened their invitation yet.</p>
                  )}
                </div>

                <div className="ba-pv-block">
                  <p className="ba-kicker">Their personal link</p>
                  <div className="ba-pv-link">
                    <span>{link}</span>
                    <button type="button" onClick={copyLink}>
                      <span className="material-symbols-outlined" aria-hidden="true">{copied ? 'check' : 'content_copy'}</span>
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="ba-pv-acts">
                    {invitation.whatsapp_share_url && (
                      <button type="button" className="is-dark" onClick={sendWhatsApp}>
                        <span className="material-symbols-outlined" aria-hidden="true">send</span>Send on WhatsApp
                      </button>
                    )}
                    {invitation.e_invite_image && (
                      <a href={resolveMediaUrl(invitation.e_invite_image)} target="_blank" rel="noreferrer" download>
                        <span className="material-symbols-outlined" aria-hidden="true">image</span>Card image
                      </a>
                    )}
                    <a href={`/invite/${invitation.id}`} target="_blank" rel="noreferrer">
                      <span className="material-symbols-outlined" aria-hidden="true">open_in_new</span>Open page
                    </a>
                  </div>
                  <p className="ba-pv-empty">Opening the page yourself counts as a view.</p>
                </div>
              </>
            )}
            {error && <p className="ba-pv-empty">{error}</p>}
          </aside>
        </div>
      )}
    </Dialog>
  );
}
