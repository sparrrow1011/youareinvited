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

const guestLabel = (limit: number | null) => (limit === null ? 'Unlimited guests' : `Up to ${limit.toLocaleString()} guests`);

const MAX_PACKS = 50;

const tierPerks = (tier: PlanTier) => [
  guestLabel(tier.guest_limit),
  ...(tier.extra_pack_price_kobo ? [`Then ${formatNaira(tier.extra_pack_price_kobo)} per 100 more`] : []),
  ...(tier.removes_watermark ? ['No watermark on invite cards'] : []),
  ...(tier.auto_send ? ['WhatsApp invites sent for you'] : []),
  ...(tier.gallery ? ['Guest photo gallery'] : []),
  'QR gate check-in',
];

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

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setLoading(true);
    setError('');
    billingService
      .getPlans(eventId)
      .then((data) => { if (!cancelled) setPlans(data); })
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

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="upgrade-dialog-title"
      busy={paying !== null}
      backdropClassName="z-50 flex items-center justify-center bg-on-lp-background/40 p-4 backdrop-blur-sm"
      panelClassName="w-full max-w-3xl max-h-[90vh] overflow-y-auto overscroll-contain rounded-3xl border border-white/60 bg-surface-container-lowest p-5 shadow-2xl sm:p-8"
    >
      <div className="flex items-start justify-between gap-4 mb-2">
        <div>
          <h2 id="upgrade-dialog-title" className="font-headline text-2xl font-light">Upgrade this event</h2>
          <p className="text-sm text-on-surface-variant mt-1">
            One payment for this event. Upgrading later only costs the difference.
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          disabled={paying !== null}
          aria-label="Close upgrade dialog"
          className="text-on-surface-variant hover:text-on-surface transition-colors disabled:opacity-50"
        >
          <span className="material-symbols-outlined" aria-hidden="true">close</span>
        </button>
      </div>

      {reason && (
        <p className="mt-4 p-4 bg-secondary-container/30 rounded-2xl text-sm text-on-secondary-container" role="status">
          {reason}
        </p>
      )}

      {currentPlan && (
        <p className="mt-4 text-sm text-on-surface-variant">
          Current plan: <strong className="text-on-surface">{currentPlan.tier_name}</strong>
          {' · '}
          {currentPlan.guest_limit === null
            ? `${currentPlan.guest_count.toLocaleString()} guests`
            : `${currentPlan.guest_count.toLocaleString()} of ${currentPlan.guest_limit.toLocaleString()} guests`}
        </p>
      )}

      {error && (
        <p className="mt-4 p-4 bg-secondary-container/30 rounded-2xl text-sm text-on-secondary-container" role="alert">
          {error}
        </p>
      )}

      {loading && <p className="mt-6 text-sm text-on-surface-variant" role="status">Loading plans…</p>}

      {plans && !plans.payments_enabled && (
        <p className="mt-6 text-sm text-on-surface-variant" role="status">
          Online payment isn&apos;t available right now. Please contact support to upgrade.
        </p>
      )}

      {plans && plans.payments_enabled && packPrice !== null && (
        <section
          aria-labelledby="more-guests-title"
          className="mt-6 rounded-2xl border border-brand/40 bg-brand-container/10 p-5"
        >
          <h3 id="more-guests-title" className="font-headline text-xl">Add more guests</h3>
          <p className="mt-1 text-sm text-on-surface-variant">
            {formatNaira(packPrice)} for every {packSize.toLocaleString()} more guests on this event.
            {currentPlan && currentPlan.extra_guests > 0
              ? ` You've added ${currentPlan.extra_guests.toLocaleString()} so far.`
              : ''}
          </p>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <div className="flex items-center rounded-full border border-outline-variant/40 bg-white/70">
              <button
                type="button"
                onClick={() => setPacks((n) => Math.max(1, n - 1))}
                disabled={packs <= 1 || paying !== null}
                aria-label="Fewer guests"
                className="h-10 w-10 rounded-full text-lg disabled:opacity-40"
              >
                −
              </button>
              <span className="min-w-24 text-center text-sm font-semibold" aria-live="polite">
                {(packs * packSize).toLocaleString()} guests
              </span>
              <button
                type="button"
                onClick={() => setPacks((n) => Math.min(MAX_PACKS, n + 1))}
                disabled={packs >= MAX_PACKS || paying !== null}
                aria-label="More guests"
                className="h-10 w-10 rounded-full text-lg disabled:opacity-40"
              >
                +
              </button>
            </div>
            <button
              type="button"
              onClick={handleBuyGuests}
              disabled={paying !== null}
              className="px-6 py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim disabled:opacity-50 transition-colors"
            >
              {paying === 'guests' ? 'Opening Paystack…' : `Pay ${formatNaira(packs * packPrice)}`}
            </button>
          </div>
        </section>
      )}

      {plans && plans.payments_enabled && (
        <ul className="mt-6 grid gap-4 sm:grid-cols-3">
          {plans.tiers.map((tier) => {
            const price = tier.upgrade_price_kobo ?? tier.price_kobo;
            const credit = tier.credit_kobo ?? 0;
            const included = price === 0;
            const isUpgradeFromPaid = !included && price < tier.price_kobo;
            return (
              <li
                key={tier.code}
                className={`flex flex-col rounded-2xl border p-5 ${
                  currentPlan?.tier === tier.code ? 'border-brand bg-brand-container/10' : 'border-outline-variant/30 bg-white/60'
                }`}
              >
                <h3 className="font-headline text-xl">{tier.name}</h3>
                <p className="mt-2 text-2xl font-semibold text-on-surface">
                  {included ? 'Included' : formatNaira(price)}
                </p>
                {isUpgradeFromPaid && (
                  <p className="text-xs text-on-surface-variant">Difference from your current plan</p>
                )}
                {!included && credit > 0 && (
                  <p className="text-xs text-brand">{formatNaira(credit)} credit comes off this</p>
                )}
                <ul className="mt-4 space-y-2 text-sm text-on-surface-variant flex-1">
                  {tierPerks(tier).map((perk) => (
                    <li key={perk} className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-base text-brand" aria-hidden="true">check</span>
                      {perk}
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  onClick={() => handlePay(tier)}
                  disabled={included || paying !== null}
                  className="mt-5 w-full py-3 bg-brand text-white rounded-full font-semibold text-sm hover:bg-brand-dim disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
                >
                  {included
                    ? currentPlan?.tier === tier.code ? 'Current plan' : 'Included'
                    : paying === tier.code ? 'Opening Paystack…' : `Pay ${formatNaira(price - credit)}`}
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-6 text-xs text-on-surface-variant">
        Secure payment by Paystack: card, bank transfer or USSD. You&apos;ll come back here when it&apos;s done.
      </p>
    </Dialog>
  );
}
