'use client';

import { useEffect, useState } from 'react';
import { isAxiosError } from 'axios';
import Dialog from '@/components/Dialog';
import { billingService, formatNaira, type PlansResponse, type PlanTier } from '@/lib/api';

interface UpgradeDialogProps {
  open: boolean;
  eventId: string;
  onClose: () => void;
  /** Optional line explaining why the dialog opened, e.g. hitting the guest limit. */
  reason?: string;
}

const MAX_PACKS = 50;

const KINDS = [
  {
    autoSend: true,
    title: 'We send it for you',
    intro: 'bidden messages your guests on WhatsApp. You press send once.',
    perks: ['One WhatsApp invitation to each guest, sent by bidden'],
  },
  {
    autoSend: false,
    title: 'You send it yourself',
    intro: 'You send from your own WhatsApp, one tap per guest. The message and link are written for you.',
    perks: ['Each guest\'s message, ready to send from your WhatsApp'],
  },
];

const showError = (node: HTMLElement | null) => node?.scrollIntoView({ block: 'center' });

const guestLabel = (limit: number | null) => (limit === null ? 'Any number of guests' : `Up to ${limit.toLocaleString()} guests`);

/** What every plan in a group includes, so it is said once. */
const sharedPerks = (tiers: PlanTier[]) => [
  ...(tiers.every((t) => t.auto_reminders) ? ['One automatic reminder to each guest who hasn\'t replied'] : []),
  ...(tiers.every((t) => t.removes_watermark) ? ['No watermark on invite cards'] : []),
  ...(tiers.every((t) => t.gallery) ? ['Guest photo gallery'] : []),
  'Several gates for check-in',
];

const PROBLEM_LABELS = {
  already_unlocked: 'Included',
  already_on_tier: 'Included',
  loses_features: 'Smaller than your plan',
  too_small: 'Too few guests',
  not_ready: 'Coming soon',
};

/**
 * Lets an organizer pick a paid plan for one event and pay on Paystack.
 * Paystack sends them back to the event page with ?reference=…, where the
 * page confirms the payment.
 */
export default function UpgradeDialog({ open, eventId, onClose, reason }: UpgradeDialogProps) {
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [paying, setPaying] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [packs, setPacks] = useState(1);
  const [autoSend, setAutoSend] = useState(true);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    billingService
      .getPlans(eventId)
      .then((data) => {
        if (cancelled) return;
        setPlans(data);
        // Open on a choice they can buy.
        setAutoSend(data.tiers.some((tier) => tier.auto_send && !tier.problem));
      })
      .catch(() => { if (!cancelled) setError('Could not load plans. Please try again.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [open, eventId]);

  const handlePay = async (tier: PlanTier) => {
    setPaying(tier.code);
    setError('');
    try {
      const { authorization_url: url } = await billingService.checkout(eventId, tier.code);
      window.location.assign(url);
    } catch (err) {
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
      setError(typeof detail === 'string' ? detail : 'Could not start checkout. Please try again.');
      setPaying(null);
    }
  };

  const handleBuyGuests = async () => {
    setPaying('guests');
    setError('');
    try {
      const { authorization_url: url } = await billingService.buyGuests(eventId, packs);
      window.location.assign(url);
    } catch (err) {
      const detail = isAxiosError(err) ? err.response?.data?.detail : undefined;
      setError(typeof detail === 'string' ? detail : 'Could not start checkout. Please try again.');
      setPaying(null);
    }
  };

  const currentPlan = plans?.event_plan;
  const packPrice = currentPlan?.pack_price_kobo ?? null;
  const packSize = currentPlan?.pack_size ?? 100;
  const kind = KINDS.find((k) => k.autoSend === autoSend) ?? KINDS[0];
  const tiers = plans?.tiers.filter((tier) => tier.auto_send === autoSend) ?? [];

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="upgrade-dialog-title"
      busy={paying !== null}
      backdropClassName="ba-dlg-back"
      panelClassName="bidden fx ba-app ba-dlg is-wide"
    >
      <div className="ba-dlg-hd">
        <div>
          <p className="ba-kicker">Event plan</p>
          <h2 id="upgrade-dialog-title" className="ba-dlg-h">Upgrade this <em>event</em></h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={paying !== null}
          aria-label="Close upgrade dialog"
          className="ba-icon-btn"
        >
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>
      <p className="ba-dlg-sub">One payment for this event. Upgrading later only costs the difference.</p>

      {reason && (
        <p className="ba-dlg-note" role="status">
          {reason}
        </p>
      )}

      {currentPlan && (
        <p className="ba-up-now">
          <span>Current plan</span>{' '}
          <strong>{currentPlan.tier_name}</strong>{' '}
          <span>
            {currentPlan.guest_limit === null
              ? `${currentPlan.guest_count.toLocaleString()} guests`
              : `${currentPlan.guest_count.toLocaleString()} of ${currentPlan.guest_limit.toLocaleString()} guests`}
          </span>
        </p>
      )}

      {/* The Pay buttons sit further down, so a new message is scrolled into view. */}
      {error && (
        <p ref={showError} className="ba-dlg-err" role="alert">
          {error}
        </p>
      )}

      {loading && <p className="ba-dlg-sub" role="status">Loading plans…</p>}

      {plans && !plans.payments_enabled && (
        <p className="ba-dlg-sub" role="status">
          Online payment isn&apos;t available right now. Please contact support to upgrade.
        </p>
      )}

      {plans && plans.payments_enabled && packPrice !== null && (
        <section
          aria-labelledby="more-guests-title"
          className="ba-up-more"
        >
          <h3 id="more-guests-title" className="ba-up-h">Add more guests</h3>
          <p>
            {formatNaira(packPrice)} for every {packSize.toLocaleString()} more guests on this event.
            {currentPlan?.auto_send ? ' You message these guests from your own WhatsApp.' : ''}
            {currentPlan && currentPlan.extra_guests > 0
              ? ` You've added ${currentPlan.extra_guests.toLocaleString()} so far.`
              : ''}
          </p>
          <div className="ba-up-more-acts">
            <div className="ba-up-step">
              <button
                type="button"
                onClick={() => setPacks((n) => Math.max(1, n - 1))}
                disabled={packs <= 1 || paying !== null}
                aria-label="Fewer guests"
              >
                −
              </button>
              <span aria-live="polite">
                {(packs * packSize).toLocaleString()} guests
              </span>
              <button
                type="button"
                onClick={() => setPacks((n) => Math.min(MAX_PACKS, n + 1))}
                disabled={packs >= MAX_PACKS || paying !== null}
                aria-label="More guests"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={handleBuyGuests}
              disabled={paying !== null}
              className="fx-pill"
            >
              {paying === 'guests' ? 'Opening Paystack…' : `Pay ${formatNaira(packs * packPrice)}`}
            </button>
          </div>
        </section>
      )}

      {plans && plans.payments_enabled && (
        <>
          <fieldset className="ba-up-kinds">
            <legend className="sr-only">Who sends the invitations</legend>
            {KINDS.map((option) => (
              <label
                key={option.title}
                className={`ba-up-kind ${option.autoSend === autoSend ? 'is-on' : ''}`}
              >
                <input
                  type="radio"
                  name="plan-kind"
                  checked={option.autoSend === autoSend}
                  disabled={paying !== null}
                  onChange={() => setAutoSend(option.autoSend)}
                />
                <span>
                  <b>{option.title}</b>
                  <small>{option.intro}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <ul className="ba-up-perks">
            {[...kind.perks, ...sharedPerks(tiers)].map((perk) => (
              <li key={perk}>
                <span className="material-symbols-outlined" aria-hidden="true">check</span>
                {perk}
              </li>
            ))}
          </ul>

          <ul className="ba-up-tiers">
            {tiers.map((tier) => {
              const price = tier.upgrade_price_kobo ?? tier.price_kobo;
              const credit = tier.credit_kobo ?? 0;
              const isCurrent = currentPlan?.tier === tier.code;
              return (
                <li key={tier.code}>
                  <div>
                    <h3>{guestLabel(tier.guest_limit)}</h3>
                    {!tier.problem && price < tier.price_kobo && (
                      <p>
                        {formatNaira(tier.price_kobo)}, less what you already paid
                      </p>
                    )}
                    {!tier.problem && credit > 0 && (
                      <p className="is-credit">{formatNaira(credit)} credit comes off this</p>
                    )}
                  </div>
                  {tier.problem ? (
                    <p className={`ba-up-off ${isCurrent ? 'is-now' : ''}`}>
                      {isCurrent ? 'Current plan' : PROBLEM_LABELS[tier.problem.code]}
                      {(tier.problem.code === 'not_ready' || tier.problem.code === 'too_small') && ` · ${formatNaira(price)}`}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handlePay(tier)}
                      disabled={paying !== null}
                      aria-label={`Pay ${formatNaira(price - credit)} for ${guestLabel(tier.guest_limit).toLowerCase()}`}
                      className="fx-pill"
                    >
                      {paying === tier.code ? 'Opening Paystack…' : `Pay ${formatNaira(price - credit)}`}
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <p className="ba-dlg-fine">
        Secure payment by Paystack: card, bank transfer or USSD. You&apos;ll come back here when it&apos;s done.
      </p>
    </Dialog>
  );
}
