'use client';

import { Fragment, useCallback, useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { AdminPayment, AdminPaymentList, moneyApi, naira, PaymentFilters } from '@/lib/api';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

const FIELD = 'h-10 rounded-md border border-gray-200 bg-white px-3 text-sm focus:border-[#e94560] focus:outline-none focus:ring-2 focus:ring-[#e94560]/30';

function StatusBadge({ payment }: { payment: AdminPayment }) {
  if (payment.status === 'success' && payment.refunded_kobo >= payment.amount_kobo) {
    return <Badge className="bg-gray-200 text-gray-700 hover:bg-gray-200">Refunded</Badge>;
  }
  if (payment.status === 'success' && payment.refunded_kobo > 0) {
    return <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">Part refunded</Badge>;
  }
  if (payment.status === 'success') return <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Paid</Badge>;
  if (payment.status === 'failed') return <Badge variant="destructive">Failed</Badge>;
  return <Badge variant="secondary">Pending</Badge>;
}

function Total({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-bold text-gray-900">{value}</p>
      {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
    </div>
  );
}

function RefundDialog({
  payment, onClose, onDone,
}: {
  payment: AdminPayment | null;
  onClose: () => void;
  onDone: (updated: AdminPayment) => void;
}) {
  const [full, setFull] = useState(true);
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setFull(true);
    setAmount('');
    setReason('');
    setConfirming(false);
    setError('');
  }, [payment?.id]);

  if (!payment) return null;
  const left = payment.refundable_kobo;
  const amountKobo = full ? left : Math.round(Number(amount) * 100);
  const valid = reason.trim().length > 0 && amountKobo > 0 && amountKobo <= left;
  const undoes = full && payment.refunded_kobo === 0;

  const submit = async () => {
    setSaving(true);
    setError('');
    try {
      const updated = await moneyApi.refund(payment.id, {
        reason: reason.trim(),
        ...(full ? {} : { amount_kobo: amountKobo }),
      });
      toast.success(`Refund of ${naira(amountKobo)} sent to Paystack.`);
      onDone(updated);
    } catch (err) {
      const detail = (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setError(detail || 'Could not start the refund.');
      setConfirming(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Refund {payment.label}</DialogTitle>
          <DialogDescription>
            {payment.user.email} · {payment.event_name || 'Planner plan'} · paid {naira(payment.amount_kobo)}
            {payment.refunded_kobo > 0 && `, ${naira(payment.refunded_kobo)} already refunded`}
          </DialogDescription>
        </DialogHeader>

        {!confirming ? (
          <div className="space-y-4 text-sm">
            <fieldset className="space-y-2">
              <legend className="mb-1 font-medium text-gray-700">Amount</legend>
              <label className="flex items-center gap-2">
                <input type="radio" checked={full} onChange={() => setFull(true)} />
                Everything left ({naira(left)})
              </label>
              <label className="flex items-center gap-2">
                <input type="radio" checked={!full} onChange={() => setFull(false)} />
                Part of it
              </label>
              {!full && (
                <input
                  type="number"
                  min="1"
                  step="0.01"
                  max={left / 100}
                  placeholder="Amount in naira"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  className={`${FIELD} w-full`}
                  aria-label="Refund amount in naira"
                />
              )}
            </fieldset>
            <label className="block">
              <span className="mb-1 block font-medium text-gray-700">Reason</span>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                className="min-h-[80px] w-full rounded-md border border-gray-200 p-3 text-sm focus:border-[#e94560] focus:outline-none"
                placeholder="Shown on the Paystack refund"
              />
            </label>
            {undoes && (
              <p className="rounded-md bg-amber-50 p-3 text-amber-800">
                A full refund also takes back what was bought:{' '}
                {payment.kind === 'planner_pass'
                  ? 'the planner plan loses the days this payment added.'
                  : payment.kind === 'guest_pack'
                    ? 'the extra guests are taken off the limit (a planner\'s only within the month they were for).'
                    : 'the event goes back to the plan it had before.'}
              </p>
            )}
          </div>
        ) : (
          <p className="text-sm text-gray-700">
            Send a refund of <strong>{naira(amountKobo)}</strong> to {payment.user.email} through Paystack?
            {' '}This can&apos;t be undone from here.
          </p>
        )}

        {error && <p className="text-sm text-red-600" role="alert">{error}</p>}

        <DialogFooter>
          <Button variant="ghost" onClick={confirming ? () => setConfirming(false) : onClose} disabled={saving}>
            {confirming ? 'Back' : 'Cancel'}
          </Button>
          {confirming ? (
            <Button onClick={submit} disabled={saving} className="bg-[#e94560] hover:bg-[#d63a54]">
              {saving ? 'Refunding…' : `Refund ${naira(amountKobo)}`}
            </Button>
          ) : (
            <Button onClick={() => setConfirming(true)} disabled={!valid} className="bg-[#e94560] hover:bg-[#d63a54]">
              Continue
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export default function PaymentsPage() {
  const [filters, setFilters] = useState<PaymentFilters>({ page: 1 });
  const [search, setSearch] = useState('');
  const [data, setData] = useState<AdminPaymentList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [refunding, setRefunding] = useState<AdminPayment | null>(null);
  const [open, setOpen] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    setError('');
    moneyApi
      .payments(filters)
      .then(setData)
      .catch(() => setError('Failed to load payments.'))
      .finally(() => setLoading(false));
  }, [filters]);

  useEffect(() => {
    load();
  }, [load]);

  const setFilter = (key: keyof PaymentFilters, value: string) =>
    setFilters((current) => ({ ...current, [key]: value || undefined, page: 1 }));

  const replace = (updated: AdminPayment) => {
    setRefunding(null);
    setData((current) => current && {
      ...current,
      results: current.results.map((p) => (p.id === updated.id ? updated : p)),
    });
    moneyApi.payments(filters).then(setData).catch(() => undefined);
  };

  const pages = data ? Math.max(Math.ceil(data.count / data.page_size), 1) : 1;

  return (
    <div className="min-w-0">
      <h1 className="mb-1 text-xl font-bold text-gray-900 sm:text-2xl">Payments</h1>
      <p className="mb-6 text-sm text-gray-500">Event plans and planner plans paid through Paystack.</p>

      {data && (
        <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Total label="Paid" value={naira(data.totals.gross_kobo)} note={`${data.totals.paid_count} payment${data.totals.paid_count === 1 ? '' : 's'}`} />
          <Total label="Refunded" value={naira(data.totals.refunded_kobo)} note={`${data.totals.pending_refunds} pending at Paystack`} />
          <Total label="Net" value={naira(data.totals.net_kobo)} />
          <Total label="Refunds" value={data.can_refund ? 'You can refund' : 'View only'} note={data.can_refund ? undefined : 'Superusers refund'} />
        </div>
      )}

      <form
        className="mb-4 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center"
        onSubmit={(e) => {
          e.preventDefault();
          setFilter('q', search.trim());
        }}
      >
        <input
          type="search"
          placeholder="Reference, email or event…"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className={`${FIELD} sm:w-72`}
        />
        <select className={FIELD} value={filters.status ?? ''} onChange={(e) => setFilter('status', e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          <option value="success">Paid</option>
          <option value="pending">Pending</option>
          <option value="failed">Failed</option>
          <option value="refunded">Refunded</option>
        </select>
        <select className={FIELD} value={filters.kind ?? ''} onChange={(e) => setFilter('kind', e.target.value)} aria-label="Type">
          <option value="">Everything</option>
          <option value="event_plan">Event plans</option>
          <option value="planner_pass">Planner plans</option>
          <option value="guest_pack">Extra guests</option>
        </select>
        <Button type="submit" variant="outline">Search</Button>
      </form>

      {error && (
        <div className="mb-6 flex items-center justify-between rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button onClick={load} className="font-medium underline underline-offset-2">Retry</button>
        </div>
      )}

      {loading && !data ? (
        <div className="space-y-3 rounded-lg border border-gray-200 bg-white p-6">
          {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-5 w-full" />)}
        </div>
      ) : data && (
        <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Customer</TableHead>
                <TableHead>For</TableHead>
                <TableHead className="text-right">Amount</TableHead>
                <TableHead>Status</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.results.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-12 text-center text-sm text-gray-400">No payments found.</TableCell>
                </TableRow>
              ) : data.results.map((payment) => (
                <Fragment key={payment.id}>
                  <TableRow className="cursor-pointer" onClick={() => setOpen(open === payment.id ? '' : payment.id)}>
                    <TableCell className="whitespace-nowrap text-sm">
                      {DATE.format(new Date(payment.paid_at ?? payment.created_at))}
                    </TableCell>
                    <TableCell className="text-sm">{payment.user.email}</TableCell>
                    <TableCell className="text-sm">
                      <span className="font-medium">{payment.label}</span>
                      {payment.event_name && <span className="text-gray-500"> · {payment.event_name}</span>}
                    </TableCell>
                    <TableCell className="whitespace-nowrap text-right text-sm font-semibold">
                      {naira(payment.amount_kobo)}
                      {payment.refunded_kobo > 0 && (
                        <span className="block text-xs font-normal text-gray-500">−{naira(payment.refunded_kobo)}</span>
                      )}
                    </TableCell>
                    <TableCell><StatusBadge payment={payment} /></TableCell>
                    <TableCell className="text-right">
                      {data.can_refund && payment.refundable_kobo > 0 && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={(e) => {
                            e.stopPropagation();
                            setRefunding(payment);
                          }}
                        >
                          Refund
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                  {open === payment.id && (
                    <TableRow className="bg-gray-50 hover:bg-gray-50">
                      <TableCell colSpan={6} className="text-xs text-gray-600">
                        <p>
                          Ref {payment.reference} · {payment.channel || 'no channel'}
                          {payment.failure_reason && ` · ${payment.failure_reason}`}
                        </p>
                        {payment.refunds.length > 0 && (
                          <ul className="mt-2 space-y-1">
                            {payment.refunds.map((refund) => (
                              <li key={refund.id}>
                                {naira(refund.amount_kobo)} refund, {refund.status}
                                {refund.failure_reason && ` (${refund.failure_reason})`}
                                {' '}· {refund.reason} · by {refund.requested_by || 'unknown'} on{' '}
                                {DATE.format(new Date(refund.created_at))}
                                {refund.undid_purchase && ' · purchase taken back'}
                              </li>
                            ))}
                          </ul>
                        )}
                      </TableCell>
                    </TableRow>
                  )}
                </Fragment>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      {data && pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-3 text-sm">
          <Button
            variant="outline"
            size="sm"
            disabled={data.page <= 1}
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) - 1 }))}
          >
            Previous
          </Button>
          <span className="text-gray-500">Page {data.page} of {pages}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={data.page >= pages}
            onClick={() => setFilters((f) => ({ ...f, page: (f.page ?? 1) + 1 }))}
          >
            Next
          </Button>
        </div>
      )}

      <RefundDialog payment={refunding} onClose={() => setRefunding(null)} onDone={replace} />
    </div>
  );
}
