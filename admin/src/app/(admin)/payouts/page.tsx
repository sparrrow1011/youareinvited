'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { GuestPaymentList, moneyApi, naira, PayoutList } from '@/lib/api';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const FIELD = 'h-10 rounded-md border border-gray-200 bg-white px-3 text-sm focus:border-[#e94560] focus:outline-none focus:ring-2 focus:ring-[#e94560]/30';

const STATUS_TEXT: Record<string, string> = {
  paid: 'Paid', pending: 'Waiting', cancelled: 'Cancelled', received: 'Received',
};

function Total({ label, value, note }: { label: string; value: string; note?: string }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-bold text-gray-900">{value}</p>
      {note && <p className="mt-1 text-xs text-gray-500">{note}</p>}
    </div>
  );
}

export default function PayoutsPage() {
  const [payouts, setPayouts] = useState<PayoutList | null>(null);
  const [guest, setGuest] = useState<GuestPaymentList | null>(null);
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [query, setQuery] = useState('');
  const [error, setError] = useState('');

  const loadGuest = useCallback(() => {
    moneyApi.guestPayments({ type, q: query }).then(setGuest).catch(() => setError('Failed to load guest payments.'));
  }, [type, query]);

  useEffect(() => {
    moneyApi.payouts().then(setPayouts).catch(() => setError('Failed to load payout accounts.'));
  }, []);

  useEffect(() => {
    loadGuest();
  }, [loadGuest]);

  return (
    <div className="min-w-0 space-y-10">
      <div>
        <h1 className="mb-1 text-xl font-bold text-gray-900 sm:text-2xl">Payouts</h1>
        <p className="text-sm text-gray-500">
          Aso-ebi and gift money paid in the app goes straight to the host&apos;s bank through Paystack.
          bidden never holds it, so there is nothing to pay out by hand; this shows where it went.
        </p>
        {payouts && !payouts.online_payments_on && (
          <p className="mt-3 rounded-md bg-amber-50 p-3 text-sm text-amber-800">
            In-app payments for hosts are switched off (HOST_PAYMENTS_ONLINE), so guests can only pay by transfer or cash.
          </p>
        )}
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>
      )}

      <section>
        {payouts && (
          <div className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Total label="Payout accounts" value={String(payouts.totals.accounts)} note={`${payouts.totals.ready} ready at Paystack`} />
            <Total label="Sent to hosts" value={naira(payouts.totals.to_hosts_kobo)} />
            <Total label="bidden fees" value={naira(payouts.totals.fees_kobo)} note="Before Paystack's own charges" />
          </div>
        )}
        <h2 className="mb-3 text-lg font-semibold text-gray-900">Host payout accounts</h2>
        {!payouts ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Host</TableHead>
                  <TableHead>Bank account</TableHead>
                  <TableHead>Paystack</TableHead>
                  <TableHead className="text-right">Payments</TableHead>
                  <TableHead className="text-right">To host</TableHead>
                  <TableHead className="text-right">bidden fees</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {payouts.results.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-10 text-center text-sm text-gray-400">
                      No host has added a payout account yet.
                    </TableCell>
                  </TableRow>
                ) : payouts.results.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className="text-sm">{row.host.email}</TableCell>
                    <TableCell className="text-sm">
                      {row.account_name}
                      <span className="block text-xs text-gray-500">{row.bank_name} · {row.account_number}</span>
                    </TableCell>
                    <TableCell>
                      {row.ready
                        ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">Ready</Badge>
                        : <Badge variant="secondary">Not set up</Badge>}
                    </TableCell>
                    <TableCell className="text-right text-sm">{row.count}</TableCell>
                    <TableCell className="text-right text-sm font-semibold">{naira(row.to_host_kobo)}</TableCell>
                    <TableCell className="text-right text-sm">{naira(row.fees_kobo)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-3 text-lg font-semibold text-gray-900">Guest payments in the app</h2>
        <form
          className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center"
          onSubmit={(e) => {
            e.preventDefault();
            setQuery(search.trim());
          }}
        >
          <input
            type="search"
            placeholder="Payer, host email or reference…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className={`${FIELD} sm:w-72`}
          />
          <select className={FIELD} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type">
            <option value="">Aso-ebi and gifts</option>
            <option value="asoebi">Aso-ebi only</option>
            <option value="gift">Gifts only</option>
          </select>
          <Button type="submit" variant="outline">Search</Button>
        </form>

        {guest && (
          <p className="mb-3 text-sm text-gray-500">
            {guest.totals.paid_count} paid · {naira(guest.totals.to_hosts_kobo)} to hosts · {naira(guest.totals.fees_kobo)} in fees
          </p>
        )}

        {!guest ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Date</TableHead>
                  <TableHead>Type</TableHead>
                  <TableHead>Payer</TableHead>
                  <TableHead>Host · for</TableHead>
                  <TableHead className="text-right">To host</TableHead>
                  <TableHead className="text-right">Fee</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {guest.results.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} className="py-10 text-center text-sm text-gray-400">
                      No in-app guest payments yet.
                    </TableCell>
                  </TableRow>
                ) : guest.results.map((row) => (
                  <TableRow key={`${row.type}-${row.id}`}>
                    <TableCell className="whitespace-nowrap text-sm">{DATE.format(new Date(row.date))}</TableCell>
                    <TableCell className="text-sm">{row.type === 'asoebi' ? 'Aso-ebi' : 'Gift'}</TableCell>
                    <TableCell className="text-sm">
                      {row.payer}
                      <span className="block text-xs text-gray-500">{row.reference}</span>
                    </TableCell>
                    <TableCell className="text-sm">
                      {row.host}
                      <span className="block text-xs text-gray-500">{row.for}</span>
                    </TableCell>
                    <TableCell className="text-right text-sm font-semibold">{naira(row.amount_kobo)}</TableCell>
                    <TableCell className="text-right text-sm">{naira(row.fee_kobo)}</TableCell>
                    <TableCell>
                      {row.paid
                        ? <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">{STATUS_TEXT[row.status] ?? row.status}</Badge>
                        : <Badge variant="secondary">{STATUS_TEXT[row.status] ?? row.status}</Badge>}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
      </section>
    </div>
  );
}
