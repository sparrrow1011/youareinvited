'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { isAxiosError } from 'axios';
import {
  asoEbiService,
  formatNaira,
  giftService,
  type Gift,
  type GiftPage,
  type GiftPageSettings,
  type PayoutAccountInfo,
  type WishlistItem,
} from '@/lib/api';
import GiftWallCard from '@/components/GiftWallCard';
import { greetingName } from '@/lib/greeting';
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
  typeof window === 'undefined' ? `/g/${id}` : `${window.location.origin}/g/${id}`;

const formatDateTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

type GiftFilter = 'all' | 'to_confirm' | 'pending' | 'received' | 'to_thank' | 'cancelled';

const FILTERS: { id: GiftFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'to_confirm', label: 'Transfers to confirm' },
  { id: 'pending', label: 'Waiting' },
  { id: 'received', label: 'Received' },
  { id: 'to_thank', label: 'To thank' },
  { id: 'cancelled', label: 'Not received' },
];

const matches = (gift: Gift, filter: GiftFilter): boolean => {
  switch (filter) {
    case 'to_confirm': return gift.status === 'pending' && Boolean(gift.transfer_claimed_at);
    case 'pending': return gift.status === 'pending';
    case 'received': return gift.status === 'received';
    case 'to_thank': return gift.status === 'received' && !gift.thanked_at;
    case 'cancelled': return gift.status === 'cancelled';
    default: return gift.status !== 'cancelled';
  }
};

const METHOD_LABEL: Record<string, string> = { transfer: 'Transfer', cash: 'Cash', online: 'In the app' };

const thankYouLink = (gift: Gift, target: string): string | null => {
  const digits = gift.giver_phone.replace(/\D/g, '');
  if (!digits) return null;
  const firstName = greetingName(gift.giver_name) || 'there';
  const towards = gift.item ? ` towards the ${gift.item.name}` : '';
  const text = `Hi ${firstName}, thank you so much for your gift${towards} for ${target}. It means a lot to us!`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(text)}`;
};

const inputClass = 'w-full rounded-2xl border border-outline-variant/30 bg-white px-4 py-2.5 text-sm outline-none focus:border-brand/50';
const labelClass = 'mb-1 block text-xs font-semibold uppercase tracking-widest text-on-surface-variant';
const cardClass = 'rounded-3xl border border-white/50 bg-white/80 p-5 shadow-sm';

const emptyItem = { name: '', description: '', price: '', allow_partial: true };

export default function GiftPageHost() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [page, setPage] = useState<GiftPage | null>(null);
  const [gifts, setGifts] = useState<Gift[]>([]);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [copied, setCopied] = useState(false);

  const [itemForm, setItemForm] = useState(emptyItem);
  const [itemImage, setItemImage] = useState<File | null>(null);
  const [editingItem, setEditingItem] = useState<string | null>(null);
  const [savingItem, setSavingItem] = useState(false);

  const [filter, setFilter] = useState<GiftFilter>('all');
  const [search, setSearch] = useState('');
  const [busyGift, setBusyGift] = useState<string | null>(null);
  const [addingGift, setAddingGift] = useState(false);
  const [newGift, setNewGift] = useState({ name: '', phone: '', message: '', amount: '', item: '', method: 'cash' as 'transfer' | 'cash' });

  const [settings, setSettings] = useState<GiftPageSettings>({});
  const [savingSettings, setSavingSettings] = useState(false);

  const [payout, setPayout] = useState<PayoutAccountInfo | null>(null);
  const [banks, setBanks] = useState<{ name: string; code: string }[]>([]);
  const [payoutForm, setPayoutForm] = useState({ bank_code: '', account_number: '' });
  const [savingPayout, setSavingPayout] = useState(false);

  const load = useCallback(async () => {
    try {
      const [loaded, loadedGifts] = await Promise.all([giftService.get(id), giftService.gifts(id)]);
      setPage(loaded);
      setGifts(loadedGifts);
      setSettings({
        title: loaded.title,
        message: loaded.message,
        accepts_cash: loaded.accepts_cash,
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
        ? 'This gift page does not exist, or you are not on its team.'
        : 'Could not load this gift page.');
    }
  }, [id]);

  useEffect(() => { load(); }, [load]);

  const refresh = async () => {
    const [loaded, loadedGifts] = await Promise.all([giftService.get(id), giftService.gifts(id)]);
    setPage(loaded);
    setGifts(loadedGifts);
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

  const items = useMemo(() => page?.items ?? [], [page]);
  const activeItems = items.filter((i) => i.is_active);
  const visibleGifts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return gifts.filter((g) => matches(g, filter) && (!q
      || g.giver_name.toLowerCase().includes(q)
      || g.giver_phone.includes(q)
      || g.message.toLowerCase().includes(q)));
  }, [gifts, filter, search]);

  if (loadError) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-16 text-center">
        <p className="text-on-surface-variant">{loadError}</p>
        <Link href="/dashboard" className="mt-4 inline-block font-semibold text-brand">Back to dashboard</Link>
      </main>
    );
  }
  usePageTitle(page ? 'Gifts' : null, page?.target.name);

  if (!page) {
    return <main className="mx-auto max-w-5xl px-4 py-16 text-on-surface-variant">Loading…</main>;
  }

  const backHref = page.target.type === 'celebration' ? `/celebrations/${page.target.id}` : `/events/${page.target.id}?tab=gifts`;
  const canShare = page.accepts_cash || activeItems.length > 0;
  const whatsappText = `If you'd like to send a gift for ${page.target.name}, you can do it here: ${shareLink(page.id)}`;

  // Wishlist ------------------------------------------------------------------

  const startEdit = (item: WishlistItem) => {
    setEditingItem(item.id);
    setItemImage(null);
    setItemForm({
      name: item.name,
      description: item.description,
      price: koboToNaira(item.price_kobo),
      allow_partial: item.allow_partial,
    });
  };

  const saveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    const data: Record<string, unknown> = {
      name: itemForm.name.trim(),
      description: itemForm.description.trim(),
      price_kobo: nairaToKobo(itemForm.price),
      allow_partial: itemForm.allow_partial,
    };
    const ok = await run(
      () => (editingItem
        ? giftService.updateItem(id, editingItem, data, itemImage)
        : giftService.addItem(id, data, itemImage)),
      'Could not save the item.',
    );
    setSavingItem(false);
    if (ok) {
      setItemForm(emptyItem);
      setItemImage(null);
      setEditingItem(null);
    }
  };

  const removeItem = (item: WishlistItem) => {
    if (!confirm(`Remove ${item.name}? If people already gave towards it, it is hidden from guests instead.`)) return;
    run(() => giftService.removeItem(id, item.id), 'Could not remove the item.');
  };

  const showItem = (item: WishlistItem) =>
    run(() => giftService.updateItem(id, item.id, { is_active: true }), 'Could not show the item.');

  // Gifts ---------------------------------------------------------------------

  const updateGift = async (gift: Gift, data: Parameters<typeof giftService.updateGift>[2]) => {
    setBusyGift(gift.id);
    await run(() => giftService.updateGift(id, gift.id, data), 'Could not update the gift.');
    setBusyGift(null);
  };

  const notReceived = (gift: Gift) => {
    if (!confirm(`Mark ${gift.giver_name}'s gift as not received? It stops counting towards your totals.`)) return;
    updateGift(gift, { status: 'cancelled' });
  };

  const saveNewGift = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = nairaToKobo(newGift.amount);
    if (!newGift.name.trim() || amount < 10000) {
      setNotice({ kind: 'error', text: 'Add a name and an amount of at least ₦100.' });
      return;
    }
    const ok = await run(
      () => giftService.addGift(id, {
        giver_name: newGift.name.trim(),
        giver_phone: newGift.phone.trim(),
        message: newGift.message.trim(),
        amount_kobo: amount,
        item: newGift.item || null,
        payment_method: newGift.method,
      }),
      'Could not add the gift.',
      'Gift added.',
    );
    if (ok) {
      setNewGift({ name: '', phone: '', message: '', amount: '', item: '', method: 'cash' });
      setAddingGift(false);
    }
  };

  const exportCsv = async () => {
    try {
      const blob = await giftService.exportGifts(id);
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${page.target.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'gifts'}-gifts.csv`;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      setNotice({ kind: 'error', text: 'Could not download the list.' });
    }
  };

  // Settings ------------------------------------------------------------------

  const saveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    await run(() => giftService.update(id, settings), 'Could not save the details.', 'Saved.');
    setSavingSettings(false);
  };

  const toggleOpen = () => run(
    () => giftService.update(id, { is_open: !page.is_open }),
    'Could not change that.',
    page.is_open ? 'Closed. Guests can still see the gifts they gave.' : 'Open for gifts again.',
  );

  const toggleOnline = () => run(
    () => giftService.update(id, { online_payments: !page.online_payments }),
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
    if (!confirm('Delete this gift page? This cannot be undone.')) return;
    try {
      await giftService.remove(id);
      router.push(backHref);
    } catch (err) {
      setNotice({ kind: 'error', text: errorText(err, 'Could not delete it.') });
    }
  };

  const copyLink = async () => {
    await navigator.clipboard.writeText(shareLink(page.id));
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const { summary } = page;

  return (
    <main className="min-h-screen bg-lp-background px-4 py-8 sm:px-6 lg:px-12">
      <div className="mx-auto max-w-6xl">
        <Link href={backHref} className="inline-flex items-center gap-1 text-sm text-on-surface-variant hover:text-on-surface">
          <span className="material-symbols-outlined text-base" aria-hidden="true">arrow_back</span>
          {page.target.name}
        </Link>

        <header className="mt-6 flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <p className="text-xs font-semibold uppercase tracking-widest text-tertiary">Gifts</p>
            <h1 className="font-headline text-3xl sm:text-4xl">{page.title}</h1>
            <p className="mt-1 text-sm text-on-surface-variant">
              {page.is_open ? 'Open for gifts' : 'Closed to new gifts'} · {page.wall.on ? 'The gift wall is on' : 'Only you and your team see who gave what'}
            </p>
          </div>
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              ['Gifts', String(summary.gifts)],
              ['Received', formatNaira(summary.received_kobo)],
              ['Waiting', formatNaira(summary.pending_kobo)],
              ['To thank', String(summary.to_thank)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl bg-white/80 px-4 py-3 text-center shadow-sm">
                <dt className="text-[11px] font-semibold uppercase tracking-widest text-on-surface-variant">{label}</dt>
                <dd className="mt-1 font-headline text-xl">{value}</dd>
              </div>
            ))}
          </dl>
        </header>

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
            <p className="text-sm font-semibold">Share this link with your guests</p>
            <p className="truncate text-sm text-on-surface-variant">{shareLink(page.id)}</p>
            <p className="mt-1 text-xs text-on-surface-variant">Guests also see it on their invitation.</p>
            {!canShare && (
              <p className="mt-1 text-xs text-tertiary">Turn on cash gifts or add a wishlist item before you share the link.</p>
            )}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button type="button" onClick={copyLink} disabled={!canShare} className="rounded-full bg-surface-container px-4 py-2 text-sm font-semibold disabled:opacity-50">
              {copied ? 'Copied' : 'Copy link'}
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(whatsappText)}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-disabled={!canShare}
              className={`rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white ${canShare ? '' : 'pointer-events-none opacity-50'}`}
            >
              Share on WhatsApp
            </a>
            <button type="button" onClick={toggleOpen} className="rounded-full px-4 py-2 text-sm font-semibold text-on-surface-variant hover:text-on-surface">
              {page.is_open ? 'Close gifts' : 'Open gifts'}
            </button>
          </div>
        </section>

        {/* Thank-you list */}
        <section className="mt-12" aria-labelledby="gift-list">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h2 id="gift-list" className="font-headline text-2xl">Gifts and thank-yous</h2>
              <p className="text-sm text-on-surface-variant">Mark gifts received when the money arrives, then tick them off as you say thank you.</p>
            </div>
            <div className="flex gap-3 text-sm font-bold">
              <button type="button" onClick={() => setAddingGift((v) => !v)} className="text-brand">
                {addingGift ? 'Close' : 'Add a gift'}
              </button>
              {gifts.length > 0 && <button type="button" onClick={exportCsv} className="text-brand">Download list</button>}
            </div>
          </div>

          {addingGift && (
            <form onSubmit={saveNewGift} className={`${cardClass} mt-5`}>
              <p className="mb-3 text-sm text-on-surface-variant">For gifts you already have, like cash handed to you on the day.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="text-sm">
                  <span className={labelClass}>From</span>
                  <input value={newGift.name} onChange={(e) => setNewGift({ ...newGift, name: e.target.value })} maxLength={120} className={inputClass} />
                </label>
                <label className="text-sm">
                  <span className={labelClass}>Phone (optional)</span>
                  <input value={newGift.phone} onChange={(e) => setNewGift({ ...newGift, phone: e.target.value })} inputMode="tel" className={inputClass} />
                </label>
                <label className="text-sm">
                  <span className={labelClass}>Amount (₦)</span>
                  <input value={newGift.amount} onChange={(e) => setNewGift({ ...newGift, amount: e.target.value })} inputMode="decimal" placeholder="10000" className={inputClass} />
                </label>
                <label className="text-sm">
                  <span className={labelClass}>Received by</span>
                  <Select
                    value={newGift.method}
                    onChange={(v) => setNewGift({ ...newGift, method: v as 'transfer' | 'cash' })}
                    options={[{ value: 'cash', label: 'Cash' }, { value: 'transfer', label: 'Transfer' }]}
                    className={`flex ${inputClass}`}
                  />
                </label>
                {activeItems.length > 0 && (
                  <label className="text-sm">
                    <span className={labelClass}>Towards (optional)</span>
                    <Select
                      value={newGift.item}
                      onChange={(v) => setNewGift({ ...newGift, item: v })}
                      options={[{ value: '', label: 'Cash gift' }, ...activeItems.map((item) => ({ value: item.id, label: item.name }))]}
                      className={`flex ${inputClass}`}
                    />
                  </label>
                )}
                <label className={`text-sm ${activeItems.length > 0 ? 'lg:col-span-3' : 'sm:col-span-2 lg:col-span-4'}`}>
                  <span className={labelClass}>Message (optional)</span>
                  <input value={newGift.message} onChange={(e) => setNewGift({ ...newGift, message: e.target.value })} maxLength={1000} className={inputClass} />
                </label>
              </div>
              <div className="mt-4 flex justify-end">
                <button type="submit" className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white">Add gift</button>
              </div>
            </form>
          )}

          {gifts.length > 0 && (
            <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Show gifts">
                {FILTERS.map((f) => {
                  const count = gifts.filter((g) => matches(g, f.id)).length;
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
              {gifts.length > 8 && (
                <input type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search gifts" aria-label="Search gifts" className="rounded-full border border-outline-variant/30 bg-white px-4 py-2 text-sm sm:w-64" />
              )}
            </div>
          )}

          <div className="mt-4 overflow-x-auto rounded-3xl border border-white/50 bg-white/80 shadow-sm">
            <table className="ba-stack w-full text-sm md:min-w-[760px]">
              <thead>
                <tr className="border-b border-outline-variant/10 text-left text-[11px] uppercase tracking-widest text-on-surface-variant">
                  <th scope="col" className="px-4 py-3 font-semibold">From</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Gift</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Received</th>
                  <th scope="col" className="px-4 py-3 font-semibold">Thanked</th>
                  <th scope="col" className="px-4 py-3 text-right font-semibold"><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {visibleGifts.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-on-surface-variant">
                      {gifts.length === 0 ? 'No gifts yet. Share the link to start.' : 'No gifts here.'}
                    </td>
                  </tr>
                )}
                {visibleGifts.map((gift) => {
                  const busy = busyGift === gift.id;
                  const thankLink = gift.status === 'received' ? thankYouLink(gift, page.target.name) : null;
                  return (
                    <tr key={gift.id} className="border-b border-outline-variant/10 align-top last:border-0">
                      <td className="px-4 py-3">
                        <p className="font-semibold">{gift.giver_name}</p>
                        {gift.giver_phone && <p className="text-xs text-on-surface-variant">{gift.giver_phone}</p>}
                        <p className="mt-1 text-[11px] text-on-surface-variant">{formatDateTime(gift.created_at)}{gift.added_by_host ? ' · added by host' : ''}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{formatNaira(gift.amount_kobo)}</p>
                        <p className="text-xs text-on-surface-variant">{gift.item ? `Towards ${gift.item.name}` : 'Cash gift'}</p>
                        {gift.message && <p className="mt-1 max-w-xs text-xs text-on-surface-variant">“{gift.message}”</p>}
                      </td>
                      <td className="px-4 py-3">
                        {gift.status === 'received' && (
                          <span className="font-semibold text-brand">Received · {METHOD_LABEL[gift.payment_method] ?? ''}</span>
                        )}
                        {gift.status === 'cancelled' && <span className="text-on-surface-variant">Not received</span>}
                        {gift.status === 'pending' && (
                          <div>
                            <span className={gift.transfer_claimed_at ? 'font-semibold text-tertiary' : 'text-on-surface-variant'}>
                              {gift.transfer_claimed_at ? 'Says they sent a transfer' : 'Waiting'}
                            </span>
                            <div className="mt-2 flex flex-wrap gap-2">
                              <button type="button" disabled={busy} onClick={() => updateGift(gift, { status: 'received', payment_method: 'transfer' })} className="rounded-full bg-brand px-3 py-1 text-xs font-semibold text-white disabled:opacity-50">
                                Got the transfer
                              </button>
                              <button type="button" disabled={busy} onClick={() => updateGift(gift, { status: 'received', payment_method: 'cash' })} className="rounded-full bg-surface-container px-3 py-1 text-xs font-semibold disabled:opacity-50">
                                Cash
                              </button>
                            </div>
                          </div>
                        )}
                      </td>
                      <td className={`px-4 py-3 ${gift.status === 'received' ? '' : 'is-none'}`} data-label="Thanked">
                        {gift.status === 'received' ? (
                          <div className="flex flex-col gap-1">
                            <label className="inline-flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={Boolean(gift.thanked_at)}
                                disabled={busy}
                                onChange={() => updateGift(gift, { thanked: !gift.thanked_at })}
                                className="h-4 w-4 accent-brand"
                              />
                              <span className="text-xs">{gift.thanked_at ? formatDateTime(gift.thanked_at) : 'Not yet'}</span>
                            </label>
                            {thankLink && !gift.thanked_at && (
                              <a href={thankLink} target="_blank" rel="noopener noreferrer" className="text-xs font-semibold text-brand">
                                Thank on WhatsApp
                              </a>
                            )}
                          </div>
                        ) : <span className="text-xs text-on-surface-variant">—</span>}
                      </td>
                      <td className="is-acts px-4 py-3 text-right text-xs font-semibold">
                        {gift.status === 'cancelled' ? (
                          <button type="button" disabled={busy} onClick={() => updateGift(gift, { status: 'pending' })} className="text-brand">Restore</button>
                        ) : gift.payment_method !== 'online' && (
                          <div className="flex flex-col items-end gap-1">
                            {gift.status === 'received' && (
                              <button type="button" disabled={busy} onClick={() => updateGift(gift, { status: 'pending' })} className="text-on-surface-variant hover:text-on-surface">Not yet received</button>
                            )}
                            <button type="button" disabled={busy} onClick={() => notReceived(gift)} className="text-on-surface-variant hover:text-tertiary">Never arrived</button>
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

        <GiftWallCard page={page} gifts={gifts} run={run} />

        {/* Wishlist */}
        <section className="mt-12" aria-labelledby="gift-wishlist">
          <h2 id="gift-wishlist" className="font-headline text-2xl">Wishlist</h2>
          <p className="text-sm text-on-surface-variant">
            Things you&apos;d love, like a fridge or your honeymoon. Several guests can chip in. Guests see how much is covered, not who gave.
          </p>

          {items.length > 0 && (
            <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((item) => (
                <article key={item.id} className={`${cardClass} ${item.is_active ? '' : 'opacity-60'}`}>
                  {item.image_url && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={item.image_url} alt="" className="mb-4 h-40 w-full rounded-2xl object-cover" />
                  )}
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold">{item.name}</h3>
                    <p className="font-headline text-lg">{formatNaira(item.price_kobo)}</p>
                  </div>
                  {item.description && <p className="mt-2 text-sm text-on-surface-variant">{item.description}</p>}
                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-surface-container" role="progressbar" aria-valuenow={item.percent} aria-valuemin={0} aria-valuemax={100} aria-label={`${item.name} covered`}>
                    <div className="h-full rounded-full bg-brand" style={{ width: `${item.percent}%` }} />
                  </div>
                  <p className="mt-2 text-xs text-on-surface-variant">
                    {formatNaira(item.given_kobo ?? 0)} given · {item.percent}%
                    {!item.allow_partial && ' · given whole'}
                    {!item.is_active && ' · hidden from guests'}
                  </p>
                  <div className="mt-4 flex gap-4 text-xs font-semibold">
                    <button type="button" onClick={() => startEdit(item)} className="text-brand">Edit</button>
                    {item.is_active ? (
                      <button type="button" onClick={() => removeItem(item)} className="text-on-surface-variant hover:text-tertiary">Remove</button>
                    ) : (
                      <button type="button" onClick={() => showItem(item)} className="text-brand">Show again</button>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}

          <form onSubmit={saveItem} className={`${cardClass} mt-5`}>
            <p className="mb-3 text-sm font-semibold">{editingItem ? 'Edit item' : 'Add an item'}</p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Name</span>
                <input value={itemForm.name} onChange={(e) => setItemForm({ ...itemForm, name: e.target.value })} placeholder="Double-door fridge" maxLength={120} className={inputClass} />
              </label>
              <label className="text-sm">
                <span className={labelClass}>Price (₦)</span>
                <input value={itemForm.price} onChange={(e) => setItemForm({ ...itemForm, price: e.target.value })} placeholder="450000" inputMode="decimal" className={inputClass} />
              </label>
              <label className="flex items-center gap-3 text-sm sm:items-end sm:gap-2 sm:pb-2.5">
                <input type="checkbox" checked={itemForm.allow_partial} onChange={(e) => setItemForm({ ...itemForm, allow_partial: e.target.checked })} className="h-4 w-4 accent-brand" />
                Guests can chip in
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Details (optional)</span>
                <input value={itemForm.description} onChange={(e) => setItemForm({ ...itemForm, description: e.target.value })} placeholder="For our new flat" maxLength={300} className={inputClass} />
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Photo (optional)</span>
                <input type="file" accept="image/*" onChange={(e) => setItemImage(e.target.files?.[0] ?? null)} className="w-full text-sm" />
              </label>
            </div>
            <div className="mt-4 flex justify-end gap-2">
              {editingItem && (
                <button type="button" onClick={() => { setEditingItem(null); setItemForm(emptyItem); setItemImage(null); }} className="rounded-full px-4 py-2.5 text-sm font-semibold text-on-surface-variant">
                  Cancel
                </button>
              )}
              <button type="submit" disabled={savingItem || !itemForm.name.trim() || nairaToKobo(itemForm.price) < 10000} className="rounded-full bg-brand px-6 py-2.5 text-sm font-semibold text-white disabled:opacity-50">
                {savingItem ? 'Saving…' : editingItem ? 'Save item' : 'Add item'}
              </button>
            </div>
          </form>
        </section>

        {/* Details */}
        <section className="mt-12" aria-labelledby="gift-details">
          <h2 id="gift-details" className="font-headline text-2xl">Details for guests</h2>
          <form onSubmit={saveSettings} className={`${cardClass} mt-5`}>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm">
                <span className={labelClass}>Title</span>
                <input value={settings.title ?? ''} onChange={(e) => setSettings({ ...settings, title: e.target.value })} maxLength={120} className={inputClass} />
              </label>
              <label className="flex items-center gap-3 text-sm sm:items-end sm:gap-2 sm:pb-2.5">
                <input type="checkbox" checked={settings.accepts_cash ?? true} onChange={(e) => setSettings({ ...settings, accepts_cash: e.target.checked })} className="h-4 w-4 accent-brand" />
                Guests can give any amount, not just towards the wishlist
              </label>
              <label className="text-sm sm:col-span-2">
                <span className={labelClass}>Message (optional)</span>
                <textarea value={settings.message ?? ''} onChange={(e) => setSettings({ ...settings, message: e.target.value })} rows={3} placeholder="Your presence is the best gift. If you'd like to give something, thank you!" className={inputClass} />
              </label>
            </div>
            <p className="mt-5 text-sm font-semibold">Bank account for transfers</p>
            <p className="text-xs text-on-surface-variant">Guests see this after they write their message.</p>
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

        {/* Giving in the app */}
        {page.online && (
          <section className="mt-12" aria-labelledby="gift-online">
            <h2 id="gift-online" className="font-headline text-2xl">Giving in the app</h2>
            {!page.online.switched_on ? (
              <p className={`${cardClass} mt-5 text-sm text-on-surface-variant`}>
                Coming soon: guests will give by card, transfer or USSD here, and the money goes straight to your bank.
                For now, share your bank details above and mark gifts received.
              </p>
            ) : !page.is_owner ? (
              <p className={`${cardClass} mt-5 text-sm text-on-surface-variant`}>
                {page.online.active ? 'Guests can give in the app. Money goes to the owner\'s bank.' : 'Only the owner can turn this on.'}
              </p>
            ) : (
              <div className={`${cardClass} mt-5`}>
                <p className="text-sm text-on-surface-variant">
                  Guests give by card, transfer or USSD, and Paystack sends the full gift straight to your bank. Guests pay a
                  small fee on top ({page.online.fee_percent}% + {formatNaira(page.online.fee_flat_kobo)}).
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
                  <input type="checkbox" checked={page.online_payments} disabled={!page.online.payout_ready} onChange={toggleOnline} className="h-4 w-4 accent-brand" />
                  Let guests give in the app
                </label>
              </div>
            )}
          </section>
        )}

        {gifts.length === 0 && (
          <section className="mt-12 border-t border-outline-variant/20 pt-6">
            <button type="button" onClick={remove} className="text-sm font-semibold text-on-surface-variant hover:text-tertiary">
              Delete this gift page
            </button>
          </section>
        )}
      </div>
    </main>
  );
}
