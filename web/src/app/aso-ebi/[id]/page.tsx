'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import {
  asoEbiService,
  formatNaira,
  type AsoEbi,
  type AsoEbiOption,
  type AsoEbiOrder,
  type AsoEbiSettings,
  type PayoutAccountInfo,
} from '@/lib/api';
import { usePageTitle } from '@/lib/usePageTitle';
import Select from '@/components/Select';

const errorText = (err: unknown, fallback: string): string => {
  if (isAxiosError(err)) {
    const data = err.response?.data as Record<string, unknown> | undefined;
    if (typeof data?.detail === 'string') return data.detail;
    const first = data && Object.values(data).find((value) => Array.isArray(value) && typeof value[0] === 'string');
    if (Array.isArray(first)) return first[0] as string;
  }
  return fallback;
};

const nairaToKobo = (value: string): number => Math.round((Number(value.replace(/[^\d.]/g, '')) || 0) * 100);
const koboToNaira = (kobo: number): string => String(kobo / 100);

const shareLink = (id: string): string =>
  typeof window === 'undefined' ? `/a/${id}` : `${window.location.origin}/a/${id}`;

const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

type OrderFilter = 'all' | 'to_confirm' | 'pending' | 'paid' | 'not_collected' | 'cancelled';

const FILTERS: { id: OrderFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'to_confirm', label: 'Transfers to confirm' },
  { id: 'pending', label: 'Waiting for payment' },
  { id: 'paid', label: 'Paid' },
  { id: 'not_collected', label: 'Paid, not collected' },
  { id: 'cancelled', label: 'Cancelled' },
];

const matches = (order: AsoEbiOrder, filter: OrderFilter): boolean => {
  switch (filter) {
    case 'to_confirm': return order.status === 'pending' && Boolean(order.transfer_claimed_at);
    case 'pending': return order.status === 'pending';
    case 'paid': return order.status === 'paid';
    case 'not_collected': return order.status === 'paid' && !order.collected_at;
    case 'cancelled': return order.status === 'cancelled';
    default: return order.status !== 'cancelled';
  }
};

const METHOD_LABEL: Record<string, string> = { transfer: 'Transfer', cash: 'Cash', online: 'In the app' };

const inputClass = 'w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand/50';
const labelClass = 'mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant';
const cardClass = 'rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm';

const emptyOption = { name: '', colour: '', description: '', price: '', limit: '' };

export default function AsoEbiPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [aso, setAso] = useState<AsoEbi | null>(null);
  const [orders, setOrders] = useState<AsoEbiOrder[]>([]);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [optionForm, setOptionForm] = useState(emptyOption);
  const [optionImage, setOptionImage] = useState<File | null>(null);
  const [editingOption, setEditingOption] = useState<string | null>(null);
  const [savingOption, setSavingOption] = useState(false);

  const [filter, setFilter] = useState<OrderFilter>('all');
  const [search, setSearch] = useState('');
  const [busyOrder, setBusyOrder] = useState<string | null>(null);
  const [addingOrder, setAddingOrder] = useState(false);
  const [newOrder, setNewOrder] = useState<{ name: string; phone: string; note: string; method: '' | 'transfer' | 'cash'; qty: Record<string, number> }>(
    { name: '', phone: '', note: '', method: '', qty: {} },
  );

  const [settings, setSettings] = useState<AsoEbiSettings>({});
  const [savingSettings, setSavingSettings] = useState(false);

  const [payout, setPayout] = useState<PayoutAccountInfo | null>(null);
  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [payoutForm, setPayoutForm] = useState({ bank_code: '', account_number: '' });
  const [savingPayout, setSavingPayout] = useState(false);

  const load = useCallback(async () => {
    try {
      const [loaded, loadedOrders] = await Promise.all([asoEbiService.get(id), asoEbiService.orders(id)]);
      setAso(loaded);
      setOrders(loadedOrders);
      setSettings({
        title: loaded.title,
        description: loaded.description,
        order_deadline: loaded.order_deadline,
        collection_note: loaded.collection_note,
        bank_name: loaded.bank_name,
        account_number: loaded.account_number,
        account_name: loaded.account_name,
      });
      if (loaded.is_owner && loaded.online?.switched_on) {
        asoEbiService.payoutAccount().then(setPayout).catch(() => undefined);
        asoEbiService.banks().then(setBanks).catch(() => undefined);
      }
    } catch (err) {
      setLoadError(isAxiosError(err) && err.response?.status === 404
        ? 'This aso-ebi does not exist, or you are not on its team.'
        : 'Could not load this aso-ebi.');
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    const [loaded, loadedOrders] = await Promise.all([asoEbiService.get(id), asoEbiService.orders(id)]);
    setAso(loaded);
    setOrders(loadedOrders);
  };

  const run = async (action: () => Promise<unknown>, fallback: string, ok?: string) => {
    setNotice(null);
    try {
      await action();
      await refresh();
      if (ok) setNotice({ kind: 'ok', text: ok });
      return true;
    } catch (err) {
      setNotice({ kind: 'error', text: errorText(err, fallback) });
      return false;
    }
  };

  const options = useMemo(() => aso?.options ?? [], [aso]);
  const activeOptions = options.filter((o) => o.is_active);
  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => matches(o, filter) && (!q
      || o.buyer_name.toLowerCase().includes(q)
      || o.buyer_phone.includes(q)
      || o.note.toLowerCase().includes(q)));
  }, [orders, filter, search]);

  if (loadError) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-on-surface-variant">{loadError}</p>
        <Link href="/dashboard" className="mt-4 inline-block font-semibold text-brand">Back to dashboard</Link>
      </main>
    );
  }
  usePageTitle(aso ? 'Aso-ebi' : null, aso?.target.name);

  if (!aso) {
    return <main className="mx-auto max-w-5xl px-4 py-16 text-on-surface-variant">Loading…</main>;
  }

  const backHref = aso.target.type === 'celebration' ? `/celebrations/${aso.target.id}` : `/events/${aso.target.id}?tab=aso_ebi`;
  const whatsappText = `${aso.title} for ${aso.target.name}: see the fabric, order and pay here ${shareLink(aso.id)}`;

  // Items -------------------------------------------------------------------

  const startEdit = (option: AsoEbiOption) => {
    setEditingOption(option.id);
    setOptionImage(null);
    setOptionForm({
      name: option.name,
      colour: option.colour,
      description: option.description,
      price: koboToNaira(option.price_kobo),
      limit: option.quantity_available == null ? '' : String(option.quantity_available),
    });
  };

  const saveOption = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingOption(true);
    const limit = optionForm.limit.trim();
    const data: Record<string, unknown> = {
      name: optionForm.name.trim(),
      colour: optionForm.colour.trim(),
      description: optionForm.description.trim(),
      price_kobo: nairaToKobo(optionForm.price),
      quantity_available: limit === '' ? null : Math.max(0, Number(limit) || 0),
    };
    const ok = await run(
      () => (editingOption
        ? asoEbiService.updateOption(id, editingOption, data, optionImage)
        : asoEbiService.addOption(id, data, optionImage)),
      'Could not save the item.',
    );
    setSavingOption(false);
    if (ok) {
      setOptionForm(emptyOption);
      setOptionImage(null);
      setEditingOption(null);
    }
  };

  const removeOption = (option: AsoEbiOption) => {
    if (!confirm(`Remove ${option.name}? If people already ordered it, it is hidden from buyers instead.`)) return;
    run(() => asoEbiService.removeOption(id, option.id), 'Could not remove the item.');
  };

  const showOption = (option: AsoEbiOption) =>
    run(() => asoEbiService.updateOption(id, option.id, { is_active: true }), 'Could not show the item.');

  // Orders ------------------------------------------------------------------

  const updateOrder = async (order: AsoEbiOrder, data: Parameters<typeof asoEbiService.updateOrder>[2]) => {
    setBusyOrder(order.id);
    await run(() => asoEbiService.updateOrder(id, order.id, data), 'Could not update the order.');
    setBusyOrder(null);
  };

  const cancelOrder = (order: AsoEbiOrder) => {
    if (!confirm(`Cancel ${order.buyer_name}'s order? Their items go back on sale.`)) return;
    updateOrder(order, { status: 'cancelled' });
  };

  const saveNewOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = Object.entries(newOrder.qty).filter(([, q]) => q > 0).map(([option, quantity]) => ({ option, quantity }));
    if (!newOrder.name.trim() || items.length === 0) {
      setNotice({ kind: 'error', text: 'Add a name and at least one item.' });
      return;
    }
    const ok = await run(
      () => asoEbiService.addOrder(id, {
        buyer_name: newOrder.name.trim(),
        buyer_phone: newOrder.phone.trim(),
        note: newOrder.note.trim(),
        items,
        payment_method: newOrder.method,
      }),
      'Could not add the order.',
      'Order added.',
    );
    if (ok) {
      setNewOrder({ name: '', phone: '', note: '', method: '', qty: {} });
      setAddingOrder(false);
    }
  };

  const exportCsv = async () => {
    try {
      const blob = await asoEbiService.exportOrders(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${aso.title.replace(/[^\w-]+/g, '-').toLowerCase() || 'aso-ebi'}-orders.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setNotice({ kind: 'error', text: 'Could not download the orders.' });
    }
  };

  // Settings ------------------------------------------------------------------

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    await run(
      () => asoEbiService.update(id, { ...settings, order_deadline: settings.order_deadline || null }),
      'Could not save the details.',
      'Saved.',
    );
    setSavingSettings(false);
  };

  const toggleOpen = () => run(
    () => asoEbiService.update(id, { is_open: !aso.is_open }),
    'Could not change that.',
    aso.is_open ? 'Closed. Buyers can still see their orders.' : 'Open for orders again.',
  );

  const toggleOnline = () => run(
    () => asoEbiService.update(id, { online_payments: !aso.online_payments }),
    'Could not change that.',
  );

  const savePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPayout(true);
    setNotice(null);
    try {
      setPayout(await asoEbiService.savePayoutAccount(payoutForm.bank_code, payoutForm.account_number.trim()));
      await refresh();
      setNotice({ kind: 'ok', text: 'Bank account saved.' });
    } catch (err) {
      setNotice({ kind: 'error', text: errorText(err, 'Could not save the bank account.') });
    }
    setSavingPayout(false);
  };

  const remove = async () => {
    if (!confirm(`Delete ${aso.title}? This cannot be undone.`)) return;
    try {
      await asoEbiService.remove(id);
      router.push(backHref);
    } catch (err) {
      setNotice({ kind: 'error', text: errorText(err, 'Could not delete it.') });
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(shareLink(aso.id));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const { summary } = aso;

  return (
    <main className="min-h-screen bg-lp-background px-4 py-8 sm:px-6 lg:px-12">
      <div className="mx-auto max-w-6xl">
        <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-on-surface-variant hover:text-on-surface">
          <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
          {aso.target.name}
        </Link>

        <header className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-tertiary">Aso-ebi</p>
            <h1 className="font-headline text-3xl sm:text-4xl">{aso.title}</h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              {aso.accepting_orders ? 'Taking orders' : aso.is_open ? 'The order deadline has passed' : 'Closed to new orders'}
              {aso.order_deadline && ` · Order by ${new Date(`${aso.order_deadline}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Orders', String(summary.orders)],
              ['Paid', formatNaira(summary.paid_kobo)],
              ['Waiting', formatNaira(summary.pending_kobo)],
              ['Collected', `${summary.collected} of ${summary.paid_orders}`],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-white/80 px-4 py-3 text-center shadow-sm">
                <dt className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">{label}</dt>
                <dd className="mt-1 font-headline text-xl">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

        {summary.refunds_needed > 0 && (
          <p role="alert" className="mt-6 rounded-2xl bg-tertiary/10 px-4 py-3 text-sm text-tertiary">
            {summary.refunds_needed} cancelled order{summary.refunds_needed === 1 ? ' was' : 's were'} paid in the app
            afterwards and there isn&apos;t enough stock to bring {summary.refunds_needed === 1 ? 'it' : 'them'} back.
            Contact support to refund {summary.refunds_needed === 1 ? 'it' : 'them'}.
          </p>
        )}

        {notice && (
          <p
            role={notice.kind === 'error' ? 'alert' : 'status'}
            className={`mt-6 rounded-2xl px-4 py-3 text-sm ${notice.kind === 'error' ? 'bg-tertiary/10 text-tertiary' : 'bg-brand/10 text-brand'}`}
          >
            {notice.text}
          </p>
        )}

        {/* Share */}
        <section className={`${cardClass} mt-8 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between`} aria-label="Share">
          <div className="min-w-0">
            <p className="text-sm font-semibold">Share this link with your family and friends</p>
            <p className="truncate text-sm text-on-surface-variant">{shareLink(aso.id)}</p>
            {activeOptions.length === 0 && (
              <p className="mt-1 text-xs text-tertiary">Add at least one item below before you share the link.</p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={copyLink} disabled={activeOptions.length === 0} className="rounded-full bg-surface-container px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={activeOptions.length === 0}
              className={`rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white ${activeOptions.length === 0 ? 'pointer-events-none opacity-50' : ''}`}
            >
              Share on WhatsApp
            </a>
            <button type="button" onClick={toggleOpen} className="rounded-full px-4 py-2 text-sm font-semibold text-on-surface-variant hover:text-on-surface">
              {aso.is_open ? 'Close orders' : 'Open orders'}
            </button>
          </div>
        </section>

        {/* Items */}
        <section className="mt-12" aria-labelledby="aso-items">
          <h2 id="aso-items" className="font-headline text-2xl">What people can order</h2>
          <p className="text-sm text-on-surface-variant">For example the fabric, a gele or a cap. Add a photo so buyers see the colour.</p>

          {options.length > 0 && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {options.map((option) => (
                <article key={option.id} className={`${cardClass} ${option.is_active ? '' : 'opacity-60'}`}>
                  {option.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={option.image_url} alt="" className="mb-4 h-40 w-full rounded-2xl object-cover" />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="font-semibold">{option.name}</h3>
                      {option.colour && <p className="text-xs text-on-surface-variant">{option.colour}</p>}
                    </div>
                    <p className="font-headline text-lg">{formatNaira(option.price_kobo)}</p>
                  </div>
                  {option.description && <p className="mt-2 text-sm text-on-surface-variant">{option.description}</p>}
                  <p className="mt-3 text-xs text-on-surface-variant">
                    {option.ordered ?? 0} ordered
                    {option.remaining != null && ` · ${option.remaining} left`}
                    {!option.is_active && ' · hidden from buyers'}
                  </p>
                  <div className="mt-4 flex gap-4 text-xs font-semibold">
                    <button type="button" onClick={() => startEdit(option)} className="text-brand">Edit</button>
                    {option.is_active ? (
                      <button type="button" onClick={() => removeOption(option)} className="text-on-surface-variant hover:text-tertiary">Remove</button>
                    ) : (
                      <button type="button" onClick={() => showOption(option)} className="text-brand">Show again</button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          <form onSubmit={saveOption} className={`${cardClass} mt-5`}>
            <p className="mb-3 text-sm font-semibold">{editingOption ? 'Edit item' : 'Add an item'}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm">
                <span className={labelClass}>Name</span>
                <input value={optionForm.name} onChange={(e) => setOptionForm({ ...optionForm, name: e.target.value })} placeholder="Fabric, 6 yards" maxLength={100} className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Colour (optional)</span>
                <input value={optionForm.colour} onChange={(e) => setOptionForm({ ...optionForm, colour: e.target.value })} placeholder="Wine and gold" maxLength={60} className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Price (₦)</span>
                <input value={optionForm.price} onChange={(e) => setOptionForm({ ...optionForm, price: e.target.value })} placeholder="25000" inputMode="decimal" className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>How many (optional)</span>
                <input value={optionForm.limit} onChange={(e) => setOptionForm({ ...optionForm, limit: e.target.value.replace(/\D/g, '') })} placeholder="No limit" inputMode="numeric" className={inputClass} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Details (optional)</span>
                <input value={optionForm.description} onChange={(e) => setOptionForm({ ...optionForm, description: e.target.value })} placeholder="Ankara, 6 yards per person" maxLength={300} className={inputClass} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Photo (optional)</span>
                <input type="file" accept="image/*" onChange={(e) => setOptionImage(e.target.files?.[0] ?? null)} className="w-full text-sm" />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              {editingOption && (
                <button type="button" onClick={() => { setEditingOption(null); setOptionForm(emptyOption); setOptionImage(null); }} className="rounded-full px-4 py-2.5 text-sm font-semibold text-on-surface-variant">
                  Cancel
                </button>
              )}
              <button type="submit" disabled={savingOption || !optionForm.name.trim() || nairaToKobo(optionForm.price) < 100} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {savingOption ? 'Saving…' : editingOption ? 'Save item' : 'Add item'}
              </button>
            </div>
          </form>
        </section>

        {/* Orders */}
        <section className="mt-12" aria-labelledby="aso-orders">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="aso-orders" className="font-headline text-2xl">Orders</h2>
              <p className="text-sm text-on-surface-variant">Mark orders paid when the money arrives, and collected when the fabric is picked up.</p>
            </div>
            <div className="flex gap-3 text-sm font-bold">
              {activeOptions.length > 0 && (
                <button type="button" onClick={() => setAddingOrder((v) => !v)} className="text-brand">
                  {addingOrder ? 'Close' : 'Add an order'}
                </button>
              )}
              {orders.length > 0 && <button type="button" onClick={exportCsv} className="text-brand">Download list</button>}
            </div>
          </div>

          {addingOrder && (
            <form onSubmit={saveNewOrder} className={`${cardClass} mt-5`}>
              <div className="grid gap-3 sm:grid-cols-3">
                <label className="text-sm">
                  <span className={labelClass}>Name</span>
                  <input value={newOrder.name} onChange={(e) => setNewOrder({ ...newOrder, name: e.target.value })} maxLength={120} className={inputClass} />
                </label>
                <label className="text-sm">
                  <span className={labelClass}>Phone (optional)</span>
                  <input value={newOrder.phone} onChange={(e) => setNewOrder({ ...newOrder, phone: e.target.value })} inputMode="tel" className={inputClass} />
                </label>
                <label className="text-sm">
                  <span className={labelClass}>Paid?</span>
                  <Select
                    value={newOrder.method}
                    onChange={(v) => setNewOrder({ ...newOrder, method: v as '' | 'transfer' | 'cash' })}
                    options={[
                      { value: '', label: 'Not yet' },
                      { value: 'transfer', label: 'Yes, by transfer' },
                      { value: 'cash', label: 'Yes, in cash' },
                    ]}
                    className={`flex ${inputClass}`}
                  />
                </label>
              </div>
              <div className="mt-3 flex flex-wrap gap-3">
                {activeOptions.map((option) => (
                  <label key={option.id} className="flex items-center gap-2 rounded-2xl bg-surface-container px-3 py-2 text-sm">
                    <input
                      type="number"
                      min={0}
                      max={50}
                      value={newOrder.qty[option.id] ?? 0}
                      onChange={(e) => setNewOrder({ ...newOrder, qty: { ...newOrder.qty, [option.id]: Math.max(0, Math.min(50, Number(e.target.value) || 0)) } })}
                      className="w-14 rounded-lg border border-outline-variant/30 bg-white px-2 py-1"
                      aria-label={`How many ${option.name}`}
                    />
                    {option.name}
                  </label>
                ))}
              </div>
              <label className="mt-3 block text-sm">
                <span className={labelClass}>Note (optional)</span>
                <input value={newOrder.note} onChange={(e) => setNewOrder({ ...newOrder, note: e.target.value })} placeholder="Size, who it is for…" maxLength={300} className={inputClass} />
              </label>
              <div className="mt-4 flex justify-end">
                <button type="submit" className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white">Add order</button>
              </div>
            </form>
          )}

          {orders.length > 0 && (
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Show orders">
                {FILTERS.map((f) => {
                  const count = orders.filter((o) => matches(o, f.id)).length;
                  if (f.id !== 'all' && count === 0) return null;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setFilter(f.id)}
                      aria-pressed={filter === f.id}
                      className={`rounded-full px-3 py-1.5 text-xs font-semibold ${filter === f.id ? 'bg-brand text-white' : 'bg-white/80 text-on-surface-variant'}`}
                    >
                      {f.label} ({count})
                    </button>
                  );
                })}
              </div>
              {orders.length > 8 && (
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search orders" aria-label="Search orders" className="rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm sm:w-64" />
              )}
            </div>
          )}

          <div className="mt-4 overflow-x-auto rounded-3xl border border-white/50 bg-white/80 shadow-sm">
            <table className="ba-stack w-full text-sm md:min-w-[760px]">
              <thead>
                <tr className="border-b border-outline-variant/10 text-left text-[11px] uppercase tracking-widest text-on-surface-variant">
                  <th scope="col" className="px-4 py-3 font-semibold">Buyer</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Items</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Amount</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Payment</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Collected</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleOrders.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-4 py-6 text-center text-on-surface-variant">
                      {orders.length === 0 ? 'No orders yet. Share the link to start.' : 'No orders here.'}
                    </td>
                  </tr>
                )}
                {visibleOrders.map((order) => {
                  const busy = busyOrder === order.id;
                  return (
                    <tr key={order.id} className="border-b border-outline-variant/10 align-top last:border-0">
                      <td className="is-start px-4 py-3">
                        <p className="font-semibold">{order.buyer_name}</p>
                        {order.buyer_phone && <p className="text-xs text-on-surface-variant">{order.buyer_phone}</p>}
                        {order.note && <p className="mt-1 text-xs text-on-surface-variant">“{order.note}”</p>}
                        <p className="mt-1 text-[11px] text-on-surface-variant">{formatDateTime(order.created_at)}{order.added_by_host ? ' · added by host' : ''}</p>
                      </td>
                      <td className="px-4 py-3">
                        {order.items.map((item) => (
                          <p key={item.option}>{item.quantity} × {item.name}</p>
                        ))}
                      </td>
                      <td className="is-end px-4 py-3 font-semibold">{formatNaira(order.subtotal_kobo)}</td>
                      <td className="px-4 py-3">
                        {order.status === 'paid' && (
                          <span className="font-semibold text-brand">Paid · {METHOD_LABEL[order.payment_method] ?? ''}</span>
                        )}
                        {order.status === 'cancelled' && (order.payment_method === 'online' ? (
                          <span className="font-semibold text-tertiary">Cancelled, then paid in the app · refund needed</span>
                        ) : <span className="text-on-surface-variant">Cancelled</span>)}
                        {order.status === 'pending' && (
                          <div>
                            <span className={order.transfer_claimed_at ? 'font-semibold text-tertiary' : 'text-on-surface-variant'}>
                              {order.transfer_claimed_at ? 'Says they sent a transfer' : 'Waiting'}
                            </span>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button type="button" disabled={busy} onClick={() => updateOrder(order, { status: 'paid', payment_method: 'transfer' })} className="rounded-full bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
                                Paid by transfer
                              </button>
                              <button type="button" disabled={busy} onClick={() => updateOrder(order, { status: 'paid', payment_method: 'cash' })} className="rounded-full bg-surface-container px-3 py-1 text-xs font-semibold disabled:opacity-50">
                                Cash
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className={`px-4 py-3 ${order.status === 'paid' ? '' : 'is-none'}`} data-label="Collected">
                        {order.status === 'paid' ? (
                          <label className="inline-flex items-center gap-2">
                            <input
                              type="checkbox"
                              checked={Boolean(order.collected_at)}
                              disabled={busy}
                              onChange={() => updateOrder(order, { collected: !order.collected_at })}
                              className="h-4 w-4 accent-brand"
                            />
                            <span className="text-xs">{order.collected_at ? formatDateTime(order.collected_at) : 'Not yet'}</span>
                          </label>
                        ) : <span className="text-xs text-on-surface-variant">—</span>}
                      </td>
                      <td className="is-acts px-4 py-3 text-right text-xs font-semibold">
                        {order.status === 'cancelled' ? (
                          <button type="button" disabled={busy} onClick={() => updateOrder(order, { status: 'pending' })} className="text-brand">Restore</button>
                        ) : order.payment_method !== 'online' && (
                          <div className="flex flex-col items-end gap-1">
                            {order.status === 'paid' && (
                              <button type="button" disabled={busy} onClick={() => updateOrder(order, { status: 'pending' })} className="text-on-surface-variant hover:text-on-surface">Not paid</button>
                            )}
                            <button type="button" disabled={busy} onClick={() => cancelOrder(order)} className="text-on-surface-variant hover:text-tertiary">Cancel</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Details */}
        <section className="mt-12" aria-labelledby="aso-details">
          <h2 id="aso-details" className="font-headline text-2xl">Details for buyers</h2>
          <form onSubmit={saveSettings} className={`${cardClass} mt-5`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <span className={labelClass}>Name</span>
                <input value={settings.title ?? ''} onChange={(e) => setSettings({ ...settings, title: e.target.value })} maxLength={120} className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Order by (optional)</span>
                <input type="date" value={settings.order_deadline ?? ''} onChange={(e) => setSettings({ ...settings, order_deadline: e.target.value || null })} className={inputClass} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Message (optional)</span>
                <textarea value={settings.description ?? ''} onChange={(e) => setSettings({ ...settings, description: e.target.value })} rows={3} placeholder="Our colours for the day. Please order by the deadline so we can buy enough." className={inputClass} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Where and when to collect (optional)</span>
                <input value={settings.collection_note ?? ''} onChange={(e) => setSettings({ ...settings, collection_note: e.target.value })} maxLength={300} placeholder="Mummy Tolu's house, Surulere, from 1 December" className={inputClass} />
              </label>
            </div>
            <p className="mt-5 text-sm font-semibold">Bank account for transfers</p>
            <p className="text-xs text-on-surface-variant">Buyers see this after they order.</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-3">
              <label className="text-sm">
                <span className={labelClass}>Bank</span>
                <input value={settings.bank_name ?? ''} onChange={(e) => setSettings({ ...settings, bank_name: e.target.value })} maxLength={100} placeholder="GTBank" className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Account number</span>
                <input value={settings.account_number ?? ''} onChange={(e) => setSettings({ ...settings, account_number: e.target.value.replace(/\D/g, '').slice(0, 10) })} inputMode="numeric" placeholder="10 digits" className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Account name</span>
                <input value={settings.account_name ?? ''} onChange={(e) => setSettings({ ...settings, account_name: e.target.value })} maxLength={150} className={inputClass} />
              </label>
            </div>
            <div className="mt-4 flex justify-end">
              <button type="submit" disabled={savingSettings} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {savingSettings ? 'Saving…' : 'Save details'}
              </button>
            </div>
          </form>
        </section>

        {/* Paying in the app */}
        {aso.online && (
          <section className="mt-12" aria-labelledby="aso-online">
            <h2 id="aso-online" className="font-headline text-2xl">Paying in the app</h2>
            {!aso.online.switched_on ? (
              <p className={`${cardClass} mt-5 text-sm text-on-surface-variant`}>
                Coming soon: buyers will pay by card, transfer or USSD here, and the money goes straight to your bank.
                For now, share your bank details above and mark orders paid.
              </p>
            ) : !aso.is_owner ? (
              <p className={`${cardClass} mt-5 text-sm text-on-surface-variant`}>
                {aso.online.active ? 'Buyers can pay in the app. Money goes to the owner\'s bank.' : 'Only the owner can turn this on.'}
              </p>
            ) : (
              <div className={`${cardClass} mt-5`}>
                <p className="text-sm text-on-surface-variant">
                  Buyers pay by card, transfer or USSD, and Paystack sends the full price straight to your bank. Buyers pay a
                  small fee on top ({aso.online.fee_percent}% + {formatNaira(aso.online.fee_flat_kobo)}).
                </p>
                {payout?.account && (
                  <p className="mt-4 text-sm">
                    Paid into <span className="font-semibold">{payout.account.account_name}</span> · {payout.account.bank_name} {payout.account.account_number}
                  </p>
                )}
                <form onSubmit={savePayout} className="mt-4 grid gap-3 sm:grid-cols-[2fr_2fr_auto] sm:items-end">
                  <label className="text-sm">
                    <span className={labelClass}>Bank</span>
                    <Select
                      value={payoutForm.bank_code}
                      onChange={(v) => setPayoutForm({ ...payoutForm, bank_code: v })}
                      options={[{ value: '', label: 'Choose your bank' }, ...banks.map((bank) => ({ value: bank.code, label: bank.name }))]}
                      className={`flex ${inputClass}`}
                    />
                  </label>
                  <label className="text-sm">
                    <span className={labelClass}>Account number</span>
                    <input value={payoutForm.account_number} onChange={(e) => setPayoutForm({ ...payoutForm, account_number: e.target.value.replace(/\D/g, '').slice(0, 10) })} inputMode="numeric" placeholder="10 digits" className={inputClass} />
                  </label>
                  <button type="submit" disabled={savingPayout || !payoutForm.bank_code || payoutForm.account_number.length !== 10} className="rounded-full bg-surface-container px-5 py-2.5 text-sm font-semibold disabled:opacity-50">
                    {savingPayout ? 'Checking…' : payout?.account ? 'Change account' : 'Save account'}
                  </button>
                </form>
                <label className="mt-5 inline-flex items-center gap-3 text-sm font-semibold">
                  <input type="checkbox" checked={aso.online_payments} disabled={!aso.online.payout_ready} onChange={toggleOnline} className="h-4 w-4 accent-brand" />
                  Let buyers pay in the app
                </label>
              </div>
            )}
          </section>
        )}

        {orders.length === 0 && (
          <section className="mt-12 border-t border-outline-variant/20 pt-6">
            <button type="button" onClick={remove} className="text-sm font-semibold text-on-surface-variant hover:text-tertiary">
              Delete this aso-ebi
            </button>
          </section>
        )}
      </div>
    </main>
  );
}
