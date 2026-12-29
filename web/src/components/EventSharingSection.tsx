'use client';

import { useRef } from 'react';
import type { Event, InvitationStats } from '@/lib/api';
import './bidden/guestpage.css';
import './bidden/sharing.css';

type PinSaveStatus = 'idle' | 'saved' | 'cleared' | 'error';

export interface EventSharingSectionProps {
  event?: Event | null;
  stats?: InvitationStats | null;
  securityPinSet: boolean;
  securityPin: string;
  savingPin: boolean;
  pinSaveStatus: PinSaveStatus;
  onSecurityPinChange: (value: string) => void;
  onSavePin: () => void;
  onClearPin: () => void;
  onCopyStaffLink: () => void;
  waTemplate: string;
  savingWaTemplate: boolean;
  waTemplateSaved: boolean;
  waTemplateError: string | null;
  onWaTemplateChange: (value: string) => void;
  onSaveWaTemplate: () => void;
}

const PLACEHOLDERS: { token: string; label: string; sample: string }[] = [
  { token: '{{name}}', label: 'Guest name', sample: 'Ada Obi' },
  { token: '{{event}}', label: 'Event name', sample: 'Ada & Tunde' },
  { token: '{{seat_number}}', label: 'Seat', sample: '12' },
  { token: '{{tag}}', label: 'Tag', sample: 'Family' },
  { token: '{{link}}', label: 'Invite link', sample: 'bidden.app/i/7Kq2' },
  { token: '{{brand_name}}', label: 'Your brand', sample: 'Your brand' },
];

const DEFAULT_TEMPLATE = `{{brand_name}} invited you! 🎉\n\nName: {{name}}\nSeat: {{seat_number}}\n\nView your invitation: {{link}}`;

const fillSample = (template: string) =>
  PLACEHOLDERS.reduce((text, p) => text.split(p.token).join(p.sample), template);

/**
 * Organizer Gate & sharing tab: staff access (PIN + staff link) and the
 * WhatsApp message template.
 */
export default function EventSharingSection({
  stats,
  securityPinSet,
  securityPin,
  savingPin,
  pinSaveStatus,
  onSecurityPinChange,
  onSavePin,
  onClearPin,
  onCopyStaffLink,
  waTemplate,
  savingWaTemplate,
  waTemplateSaved,
  waTemplateError,
  onWaTemplateChange,
  onSaveWaTemplate,
}: EventSharingSectionProps) {
  const areaRef = useRef<HTMLTextAreaElement>(null);

  const insertToken = (token: string) => {
    const area = areaRef.current;
    const start = area?.selectionStart ?? waTemplate.length;
    const end = area?.selectionEnd ?? waTemplate.length;
    onWaTemplateChange(waTemplate.slice(0, start) + token + waTemplate.slice(end));
    requestAnimationFrame(() => {
      if (!area) return;
      area.focus();
      area.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const preview = fillSample(waTemplate.trim() ? waTemplate : DEFAULT_TEMPLATE);

  return (
    <div className="ba-sh">
      <section aria-labelledby="staff-access-title" className="ba-card ba-sh-sec ba-sh-access">
        <header className="ba-sh-hd">
          <p className="ba-kicker">For your ushers</p>
          <h2 id="staff-access-title" className="ba-sh-h">
            Staff <em>access</em>
          </h2>
          <p className="ba-sh-sub">
            Ushers open the staff link on their phone, type the PIN, then scan guests in. Share both only with your gate team.
          </p>
        </header>

        <ol className="ba-sh-steps">
          <li className="ba-sh-step">
            <span className={`ba-sh-num${securityPinSet ? ' is-done' : ''}`} aria-hidden="true">
              {securityPinSet ? <span className="material-symbols-outlined">check</span> : '1'}
            </span>
            <div className="ba-sh-step-body">
              <p className="ba-sh-step-title">Set a gate PIN</p>
              {securityPinSet ? (
                <div className="ba-sh-pin-on">
                  <span className="ba-sh-chip">
                    <span className="material-symbols-outlined" aria-hidden="true">lock</span>
                    PIN is on
                  </span>
                  <span className="ba-sh-dots" aria-hidden="true">••••</span>
                  <button type="button" onClick={onClearPin} disabled={savingPin} className="ba-sh-text-btn">
                    {savingPin ? 'Clearing…' : 'Clear PIN'}
                  </button>
                </div>
              ) : (
                <div className="ba-sh-pin-row">
                  <label htmlFor="organizer-security-pin" className="sr-only">New security PIN</label>
                  <input
                    id="organizer-security-pin"
                    name="security-pin"
                    type="password"
                    inputMode="numeric"
                    autoComplete="new-password"
                    spellCheck={false}
                    pattern="\d{4,6}"
                    minLength={4}
                    maxLength={6}
                    value={securityPin}
                    onChange={(e) => onSecurityPinChange(e.target.value.replace(/\D/g, ''))}
                    aria-invalid={pinSaveStatus === 'error' ? true : undefined}
                    aria-describedby="organizer-security-pin-hint organizer-security-pin-status"
                    placeholder="4–6 digits"
                    className="ba-in ba-sh-pin"
                    disabled={savingPin}
                  />
                  <button
                    type="button"
                    onClick={onSavePin}
                    disabled={savingPin || securityPin.length < 4}
                    className="fx-pill ba-sh-btn"
                  >
                    {savingPin ? 'Saving…' : 'Save PIN'}
                  </button>
                </div>
              )}
              <p id="organizer-security-pin-hint" className="sr-only">Enter a 4 to 6 digit PIN to share with your security team.</p>
              <div id="organizer-security-pin-status" aria-live="polite" aria-atomic="true">
                {pinSaveStatus === 'saved' && (
                  <p className="ba-sh-ok">
                    <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                    PIN saved
                  </p>
                )}
                {pinSaveStatus === 'cleared' && <p className="ba-sh-note">PIN cleared</p>}
                {pinSaveStatus === 'error' && (
                  <p className="ba-sh-err" role="alert">Something went wrong. Please try again.</p>
                )}
              </div>
            </div>
          </li>

          <li className="ba-sh-step">
            <span className="ba-sh-num" aria-hidden="true">2</span>
            <div className="ba-sh-step-body">
              <p className="ba-sh-step-title">Send the staff link</p>
              <p className="ba-sh-note">Send it with the PIN in a private message, not the guest group.</p>
              <button type="button" onClick={onCopyStaffLink} className="ba-ghost ba-sh-copy">
                <span className="material-symbols-outlined" aria-hidden="true">link</span>
                Copy staff link
              </button>
            </div>
          </li>

          <li className="ba-sh-step">
            <span className="ba-sh-num" aria-hidden="true">3</span>
            <div className="ba-sh-step-body">
              <p className="ba-sh-step-title">Scan on the day</p>
              <p className="ba-sh-note">
                Each usher picks their gate. The page keeps working if the venue network drops
                {stats ? ` · ${stats.checked_in ?? 0} of ${stats.total_invitations ?? 0} checked in so far` : ''}.
              </p>
            </div>
          </li>
        </ol>
      </section>

      <section aria-labelledby="wa-title" className="ba-card ba-sh-sec ba-sh-wa">
        <header className="ba-sh-hd">
          <p className="ba-kicker">When you share on WhatsApp</p>
          <h2 id="wa-title" className="ba-sh-h">
            Invite <em>message</em>
          </h2>
          <p className="ba-sh-sub">The text each guest gets with their link. Tap a detail to drop it in where your cursor is.</p>
        </header>

        <div className="ba-sh-wa-grid">
          <div>
            <div className="ba-sh-tokens" role="group" aria-label="Insert a guest detail">
              {PLACEHOLDERS.map((p) => (
                <button key={p.token} type="button" className="ba-sh-token" onClick={() => insertToken(p.token)}>
                  <span className="material-symbols-outlined" aria-hidden="true">add</span>
                  {p.label}
                  <code>{p.token}</code>
                </button>
              ))}
            </div>
            <label htmlFor="wa-template" className="ba-gp-lbl">Message</label>
            <textarea
              id="wa-template"
              ref={areaRef}
              value={waTemplate}
              onChange={(e) => onWaTemplateChange(e.target.value)}
              rows={12}
              placeholder={DEFAULT_TEMPLATE}
              className="ba-in ba-in-area ba-sh-area"
            />
            <div className="ba-sh-save">
              <button type="button" onClick={onSaveWaTemplate} disabled={savingWaTemplate} className="fx-pill ba-sh-btn">
                {savingWaTemplate ? 'Saving…' : 'Save message'}
              </button>
              <div aria-live="polite">
                {waTemplateSaved && (
                  <p className="ba-sh-ok">
                    <span className="material-symbols-outlined" aria-hidden="true">check_circle</span>
                    Saved
                  </p>
                )}
                {waTemplateError && (
                  <p className="ba-sh-err" role="alert">
                    <span className="material-symbols-outlined" aria-hidden="true">error</span>
                    {waTemplateError}
                  </p>
                )}
              </div>
            </div>
          </div>

          <figure className="ba-sh-phone" aria-label="Preview with sample details">
            <figcaption className="ba-sh-phone-cap">Preview · sample guest</figcaption>
            <div className="ba-sh-chat">
              <p className="ba-sh-bubble">{preview}</p>
            </div>
          </figure>
        </div>
      </section>
    </div>
  );
}
