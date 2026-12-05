import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatMoney } from '../../types';
import {
  fetchAuthorBookRentalOffer,
  fetchAuthorRentals,
  putAuthorRentalOffer
} from './rentalApi';
import { AuthorRentalsResponse, formatRentalDateTime } from './types';

interface EditablePlan {
  id?: string;
  durationDays: string;
  priceRupees: string;
  isActive: boolean;
  hasActiveRentals?: boolean;
}

export const AuthorRentalsTab: React.FC<{ myBooks: any[]; onUpdated?: () => Promise<void> | void }> = ({
  myBooks,
  onUpdated
}) => {
  const { showToast } = useApp();
  const [selectedBookId, setSelectedBookId] = useState<string>(myBooks[0]?.id || '');
  const [isEnabled, setIsEnabled] = useState(false);
  const [bookStatus, setBookStatus] = useState('published');
  const [hasActiveEbook, setHasActiveEbook] = useState(true);
  const [plans, setPlans] = useState<EditablePlan[]>([
    { durationDays: '7', priceRupees: '199', isActive: true },
    { durationDays: '30', priceRupees: '499', isActive: true }
  ]);
  const [saving, setSaving] = useState(false);

  const [earnings, setEarnings] = useState<AuthorRentalsResponse | null>(null);
  const [earningsPage, setEarningsPage] = useState(1);

  const loadOffer = useCallback(async (bookId: string) => {
    if (!bookId) return;
    try {
      const res = await fetchAuthorBookRentalOffer(bookId);
      setBookStatus(res.bookStatus);
      setHasActiveEbook(res.hasActiveEbook);
      setIsEnabled(res.isEnabled);
      if (res.plans.length > 0) {
        setPlans(
          res.plans.map((p) => ({
            id: p.id,
            durationDays: String(p.durationDays),
            priceRupees: (p.pricePaise / 100).toString(),
            isActive: Boolean(p.isActive),
            hasActiveRentals: Boolean(p.hasActiveRentals)
          }))
        );
      } else {
        setPlans([
          { durationDays: '7', priceRupees: '199', isActive: true },
          { durationDays: '30', priceRupees: '499', isActive: true }
        ]);
      }
    } catch {
      // ignore
    }
  }, []);

  const loadEarnings = useCallback(async (page: number) => {
    try {
      const res = await fetchAuthorRentals(page);
      setEarnings(res);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!selectedBookId && myBooks.length > 0) {
      setSelectedBookId(myBooks[0].id);
    }
  }, [myBooks, selectedBookId]);

  useEffect(() => {
    if (selectedBookId) void loadOffer(selectedBookId);
  }, [loadOffer, selectedBookId]);

  useEffect(() => {
    void loadEarnings(earningsPage);
  }, [earningsPage, loadEarnings]);

  const parsedPlans = useMemo(() => {
    return plans
      .map((p) => ({
        id: p.id,
        durationDays: Math.trunc(Number(p.durationDays)),
        pricePaise: Math.round(Number(p.priceRupees) * 100),
        isActive: p.isActive,
        hasActiveRentals: p.hasActiveRentals
      }))
      .sort((a, b) => (a.durationDays || 0) - (b.durationDays || 0));
  }, [plans]);

  const validationWarning = useMemo(() => {
    if (bookStatus !== 'published') return 'Only published books can be listed for rent.';
    if (!hasActiveEbook) return 'Only eBook editions can be rented.';
    if (!parsedPlans.length) return 'Add 1 to 5 rental plans.';
    for (const p of parsedPlans) {
      if (!Number.isInteger(p.durationDays) || p.durationDays < 1 || p.durationDays > 365) {
        return 'Duration must be a whole number of days from 1 to 365.';
      }
      if (!Number.isInteger(p.pricePaise) || p.pricePaise < 1000) {
        return 'Price must be at least ₹10 (1000 paise).';
      }
    }
    const active = parsedPlans.filter((p) => p.isActive);
    if (isEnabled && active.length === 0) {
      return 'Enable at least one plan before turning on rentals.';
    }
    const seen = new Set<number>();
    for (let i = 0; i < active.length; i++) {
      if (seen.has(active[i].durationDays)) {
        return `Duplicate active duration (${active[i].durationDays} days). Deactivate or change one.`;
      }
      seen.add(active[i].durationDays);
      if (i > 0 && active[i].pricePaise < active[i - 1].pricePaise) {
        return `Price warning: ${active[i].durationDays}-day plan cannot cost less than ${active[i - 1].durationDays}-day plan.`;
      }
    }
    return null;
  }, [bookStatus, hasActiveEbook, isEnabled, parsedPlans]);

  const selectedBook = myBooks.find((b) => b.id === selectedBookId);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedBookId || validationWarning) return;
    setSaving(true);
    try {
      await putAuthorRentalOffer(selectedBookId, {
        isEnabled,
        plans: parsedPlans.map((p) => ({
          id: p.id,
          durationDays: p.durationDays,
          pricePaise: p.pricePaise,
          isActive: p.isActive
        }))
      });
      showToast('Rental offer saved');
      await loadOffer(selectedBookId);
      if (onUpdated) await onUpdated();
    } catch (err: any) {
      showToast(err.message || 'Could not save rental offer');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Offer Configuration + Reader Preview */}
      <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_0.8fr] gap-6 items-start">
        <form
          onSubmit={(e) => void handleSave(e)}
          className="p-6 rounded-2xl border space-y-4"
          style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-tight font-semibold text-xl">Manage Book Rental Plans</h2>
            <select
              value={selectedBookId}
              onChange={(e) => setSelectedBookId(e.target.value)}
              aria-label="Choose book for rentals"
              className="h-10 px-3 rounded-xl border text-sm bg-transparent"
              style={{ borderColor: 'var(--line)' }}
            >
              {myBooks.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.title} ({b.status})
                </option>
              ))}
            </select>
          </div>

          <label className="flex items-center gap-3 text-sm font-medium">
            <input
              type="checkbox"
              checked={isEnabled}
              disabled={bookStatus !== 'published' || !hasActiveEbook}
              onChange={(e) => setIsEnabled(e.target.checked)}
            />
            <span>Enable rental for this eBook</span>
          </label>

          {validationWarning && (
            <div
              role="alert"
              className="p-3 rounded-xl border text-xs font-medium"
              style={{ borderColor: '#d97706', background: 'rgba(245, 158, 11, 0.14)' }}
            >
              {validationWarning}
            </div>
          )}

          {/* Plans sorted shortest to longest visually */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs" style={{ color: 'var(--mute-aa)' }}>
              <span>Rental Plans (1 to 5 · auto-ordered shortest → longest on save)</span>
              <button
                type="button"
                disabled={plans.length >= 5}
                onClick={() =>
                  setPlans((prev) => [
                    ...prev,
                    { durationDays: '60', priceRupees: '799', isActive: true }
                  ])
                }
                className="underline disabled:opacity-40"
              >
                + Add plan
              </button>
            </div>

            {plans.map((p, idx) => (
              <div
                key={p.id || idx}
                className="grid grid-cols-2 sm:grid-cols-[1fr_1fr_auto_auto] gap-2 items-center p-2.5 rounded-xl border"
                style={{ borderColor: 'var(--line)' }}
              >
                <label className="text-xs">
                  Days (1–365)
                  <input
                    type="number"
                    min={1}
                    max={365}
                    step={1}
                    value={p.durationDays}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, durationDays: e.target.value } : row))
                      )
                    }
                    className="mt-1 w-full h-9 px-2.5 rounded-lg border text-sm bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                </label>

                <label className="text-xs">
                  Price (₹ min 10)
                  <input
                    type="number"
                    min={10}
                    step="0.01"
                    value={p.priceRupees}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, priceRupees: e.target.value } : row))
                      )
                    }
                    className="mt-1 w-full h-9 px-2.5 rounded-lg border text-sm bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                </label>

                <label className="flex items-center gap-1.5 text-xs pt-4">
                  <input
                    type="checkbox"
                    checked={p.isActive}
                    onChange={(e) =>
                      setPlans((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, isActive: e.target.checked } : row))
                      )
                    }
                  />
                  Active
                </label>

                <button
                  type="button"
                  disabled={Boolean(p.hasActiveRentals) || plans.length <= 1}
                  title={
                    p.hasActiveRentals
                      ? 'Plans with active rentals cannot be deleted. Uncheck Active instead.'
                      : 'Remove plan'
                  }
                  onClick={() => setPlans((prev) => prev.filter((_, i) => i !== idx))}
                  className="text-xs px-2.5 py-1.5 rounded-lg border mt-4 disabled:opacity-35"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {p.hasActiveRentals ? 'In use' : 'Remove'}
                </button>
              </div>
            ))}
          </div>

          <button
            type="submit"
            disabled={saving || Boolean(validationWarning)}
            className="h-11 px-6 rounded-full text-sm font-medium disabled:opacity-45"
            style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
          >
            {saving ? 'Saving…' : 'Save Rental Offer'}
          </button>
        </form>

        {/* Live Reader Preview */}
        <div
          className="p-6 rounded-2xl border space-y-4"
          style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
        >
          <div className="text-xs uppercase tracking-wider font-semibold" style={{ color: 'var(--mute-aa)' }}>
            Reader Offer Preview
          </div>
          <div className="font-tight font-semibold text-xl">{selectedBook?.title || 'Select a book'}</div>
          {!isEnabled ? (
            <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>
              Rentals are currently paused for this title. Toggle "Enable rental" to preview reader cards.
            </p>
          ) : (
            <div className="space-y-2.5">
              {parsedPlans
                .filter((p) => p.isActive)
                .map((p, idx) => {
                  const perDayTenths = p.durationDays > 0 ? Math.round(p.pricePaise / (p.durationDays * 10)) : 0;
                  const whole = Math.floor(perDayTenths / 10);
                  const rem = perDayTenths % 10;
                  const perDayText = rem === 0 ? `₹${whole} per day` : `₹${whole}.${rem} per day`;
                  return (
                    <div
                      key={idx}
                      className="p-3 rounded-xl border flex items-center justify-between text-sm"
                      style={{ borderColor: idx === 0 ? 'var(--ink)' : 'var(--line)' }}
                    >
                      <div>
                        <div className="font-semibold">{p.durationDays} days</div>
                        <div className="text-[11px]" style={{ color: 'var(--mute-aa)' }}>
                          {perDayText}
                        </div>
                      </div>
                      <strong>{formatMoney(p.pricePaise, 'INR')}</strong>
                    </div>
                  );
                })}
              <button
                type="button"
                disabled
                className="w-full h-10 rounded-full text-xs font-medium opacity-80"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Rent for {parsedPlans.find((p) => p.isActive)?.durationDays || 7} days ·{' '}
                {formatMoney(parsedPlans.find((p) => p.isActive)?.pricePaise || 19900, 'INR')}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Rental Earnings & Payout Breakdown */}
      {earnings && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
              <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>
                Current Month Rental Net
              </div>
              <div className="font-tight font-semibold text-2xl mt-1">
                {formatMoney(earnings.totals.currentMonthNetPaise, 'INR')}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--mute-aa)' }}>
                Gross {formatMoney(earnings.totals.currentMonthGrossPaise, 'INR')} · Commission ({earnings.commissionPercent}%) −
                {formatMoney(earnings.totals.currentMonthCommissionPaise, 'INR')}
              </div>
            </div>

            <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
              <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>
                All-Time Rental Net (Shared Payout Ledger)
              </div>
              <div className="font-tight font-semibold text-2xl mt-1">
                {formatMoney(earnings.totals.allTimeNetPaise, 'INR')}
              </div>
              <div className="text-xs mt-0.5" style={{ color: 'var(--mute-aa)' }}>
                Gross {formatMoney(earnings.totals.allTimeGrossPaise, 'INR')} · Commission ({earnings.commissionPercent}%) −
                {formatMoney(earnings.totals.allTimeCommissionPaise, 'INR')}
              </div>
            </div>
          </div>

          <div
            className="rounded-2xl border overflow-x-auto"
            style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
          >
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b" style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}>
                  <th className="p-3 font-medium">Date</th>
                  <th className="p-3 font-medium">Reader</th>
                  <th className="p-3 font-medium">Book</th>
                  <th className="p-3 font-medium">Plan</th>
                  <th className="p-3 font-medium">Gross</th>
                  <th className="p-3 font-medium">Commission ({earnings.commissionPercent}%)</th>
                  <th className="p-3 font-medium">Net Payout</th>
                  <th className="p-3 font-medium">Status</th>
                </tr>
              </thead>
              <tbody>
                {earnings.items.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="p-5 text-center" style={{ color: 'var(--mute-aa)' }}>
                      No book rentals recorded yet.
                    </td>
                  </tr>
                ) : (
                  earnings.items.map((row) => (
                    <tr key={row.id} className="border-b last:border-b-0" style={{ borderColor: 'var(--line)' }}>
                      <td className="p-3 whitespace-nowrap">{formatRentalDateTime(row.date)}</td>
                      <td className="p-3 wrap-anywhere">{row.readerName}</td>
                      <td className="p-3 font-medium wrap-anywhere">{row.bookTitle}</td>
                      <td className="p-3 whitespace-nowrap">{row.durationDays} days</td>
                      <td className="p-3 no-price-break">{formatMoney(row.grossPaise, 'INR')}</td>
                      <td className="p-3 no-price-break">−{formatMoney(row.commissionPaise, 'INR')}</td>
                      <td className="p-3 font-semibold no-price-break">{formatMoney(row.netPaise, 'INR')}</td>
                      <td className="p-3 uppercase whitespace-nowrap">{row.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {earnings.total > earnings.limit && (
            <div className="flex justify-end gap-2 text-xs">
              <button
                type="button"
                disabled={earningsPage <= 1}
                onClick={() => setEarningsPage((p) => p - 1)}
                className="px-3 py-1.5 rounded-full border disabled:opacity-40"
                style={{ borderColor: 'var(--line)' }}
              >
                Previous
              </button>
              <button
                type="button"
                disabled={earningsPage * earnings.limit >= earnings.total}
                onClick={() => setEarningsPage((p) => p + 1)}
                className="px-3 py-1.5 rounded-full border disabled:opacity-40"
                style={{ borderColor: 'var(--line)' }}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
