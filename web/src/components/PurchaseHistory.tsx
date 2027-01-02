'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { billingService, formatNaira, type PaymentRecord } from '@/lib/api';

const DATE = new Intl.DateTimeFormat('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });

const STATUS_LABEL: Record<PaymentRecord['status'], { text: string; className: string }> = {
  success: { text: 'Paid', className: 'bg-brand-container/30 text-brand' },
  pending: { text: 'Not completed', className: 'bg-surface-container text-on-surface-variant' },
  failed: { text: 'Failed', className: 'bg-secondary-container/40 text-on-secondary-container' },
};

/** The organizer's event upgrades paid through Paystack, newest first. */
export default function PurchaseHistory({ onSettled }: { onSettled?: () => void }) {
  const [payments, setPayments] = useState<PaymentRecord[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    billingService
      .listPayments()
      .then(setPayments)
      .catch(() => setError('Could not load your purchases.'))
      .finally(() => onSettled?.());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <p className="text-sm text-on-secondary-container" role="alert">{error}</p>;
  if (!payments) return <p className="text-sm text-on-surface-variant" role="status">Loading purchases…</p>;
  if (payments.length === 0) {
    return (
      <p className="text-sm text-on-surface-variant">
        No purchases yet. Upgrade an event from its page when you need more guests or paid features.
      </p>
    );
  }

  return (
    <ul className="divide-y divide-outline-variant/15">
      {payments.map((payment) => {
        const status = STATUS_LABEL[payment.status];
        return (
          <li key={payment.id} className="py-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <div className="min-w-0">
              <p className="text-sm font-medium text-on-surface truncate">
                {payment.kind === 'planner_pass' ? (
                  <Link href="/planner" className="hover:text-brand">{payment.tier_name}</Link>
                ) : (
                  <>
                    {payment.event ? (
                      <Link href={`/events/${payment.event}`} className="hover:text-brand">{payment.event_name}</Link>
                    ) : (
                      <>{payment.event_name} <span className="text-on-surface-variant">(deleted)</span></>
                    )}
                    {' · '}{payment.tier_name}
                  </>
                )}
              </p>
              <p className="text-xs text-on-surface-variant">
                {DATE.format(new Date(payment.paid_at ?? payment.created_at))} · Ref {payment.reference}
              </p>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-sm font-semibold text-on-surface">
                {formatNaira(payment.amount_kobo)}
                {payment.credit_kobo > 0 && (
                  <span className="block text-xs font-normal text-on-surface-variant">after {formatNaira(payment.credit_kobo)} credit</span>
                )}
                {payment.refunded_kobo > 0 && (
                  <span className="ml-2 text-xs font-medium text-on-surface-variant">
                    {formatNaira(payment.refunded_kobo)} refunded
                  </span>
                )}
              </span>
              <span className={`rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-widest ${status.className}`}>
                {status.text}
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
