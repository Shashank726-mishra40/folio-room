import React, { useEffect, useState } from 'react';
import { BookDto, formatMoney } from '../../types';
import { useRental } from './RentalContext';
import { RentalPlanDto, formatRentalDateTime } from './types';

interface BookRentTabButtonProps {
  bookId: string;
  active: boolean;
  onSelect: () => void;
}

export const BookRentTabButton: React.FC<BookRentTabButtonProps> = ({ bookId, active, onSelect }) => {
  const { rentalEnabled, offersByBookId } = useRental();
  if (!rentalEnabled) return null;
  const offer = offersByBookId[bookId];
  if (!offer || !offer.isEnabled || !offer.plans.length || offer.minPricePaise === null) return null;

  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onSelect}
      className="px-3.5 py-2 rounded-2xl border text-left transition"
      style={{
        borderColor: active ? 'var(--ink)' : 'var(--line)',
        background: active ? 'var(--surface)' : 'transparent'
      }}
    >
      <div className="text-xs font-semibold">Rent</div>
      <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
        from {formatMoney(offer.minPricePaise, 'INR')}
      </div>
    </button>
  );
};

interface BookRentPanelProps {
  book: BookDto;
}

export const BookRentPanel: React.FC<BookRentPanelProps> = ({ book }) => {
  const {
    rentalEnabled,
    offersByBookId,
    myRentals,
    queueRentOrExtend,
    pendingRentReturn,
    clearPendingRentReturn,
    openRentalReader
  } = useRental();

  const offer = offersByBookId[book.id];
  const plans = offer?.plans || [];
  const [selectedPlanId, setSelectedPlanId] = useState<string>(plans[0]?.id || '');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!plans.length) return;
    if (pendingRentReturn && pendingRentReturn.bookId === book.id) {
      const match = plans.find((p) => p.id === pendingRentReturn.planId);
      if (match) {
        setSelectedPlanId(match.id);
        clearPendingRentReturn();
        return;
      }
    }
    if (!plans.some((p) => p.id === selectedPlanId)) {
      setSelectedPlanId(plans[0].id);
    }
  }, [book.id, clearPendingRentReturn, pendingRentReturn, plans, selectedPlanId]);

  if (!rentalEnabled || !offer || !plans.length) return null;

  const selectedPlan: RentalPlanDto = plans.find((p) => p.id === selectedPlanId) || plans[0];
  const activeRental = myRentals.active.find((r) => r.bookId === book.id) || null;

  const newEndIso = (() => {
    const baseMs = activeRental?.endsAt ? Date.parse(activeRental.endsAt) : Date.now();
    return new Date(baseMs + selectedPlan.durationDays * 86_400_000).toISOString();
  })();

  const handleAction = async () => {
    setBusy(true);
    try {
      await queueRentOrExtend(book, selectedPlan.id, true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 mb-4" role="region" aria-label="Rental plans">
      {activeRental && (
        <div
          className="p-3 rounded-2xl border text-xs space-y-1"
          style={{ borderColor: '#1b6b43', background: 'var(--surface)' }}
        >
          <div className="font-semibold">
            Active rental until {formatRentalDateTime(activeRental.endsAt)} ({activeRental.daysLeft}d left)
          </div>
          <div style={{ color: 'var(--mute-aa)' }}>
            Extending adds {selectedPlan.durationDays} days to your current end date → New end:{' '}
            <strong style={{ color: 'var(--ink)' }}>{formatRentalDateTime(newEndIso)}</strong>
          </div>
          <button
            type="button"
            onClick={() => openRentalReader(activeRental.id, book)}
            className="mt-1 underline font-medium"
          >
            Open rented book now →
          </button>
        </div>
      )}

      {/* Selectable Plan Cards: stacked vertically full width on mobile, 2 cols on sm+ */}
      <div className="flex flex-col sm:grid sm:grid-cols-2 gap-2" role="radiogroup" aria-label="Choose rental duration">
        {plans.map((p) => {
          const isSelected = p.id === selectedPlan.id;
          return (
            <button
              key={p.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => setSelectedPlanId(p.id)}
              className="w-full p-3 rounded-2xl border text-left transition"
              style={{
                borderColor: isSelected ? 'var(--ink)' : 'var(--line)',
                background: isSelected ? 'var(--surface-solid)' : 'transparent',
                boxShadow: isSelected ? '0 0 0 1px var(--ink)' : 'none'
              }}
            >
              <div className="flex items-baseline justify-between gap-2">
                <span className="font-tight font-semibold text-sm">{p.durationDays} days</span>
                <span className="font-tight font-semibold text-base">
                  {formatMoney(p.pricePaise, 'INR')}
                </span>
              </div>
              <div className="text-[11px] mt-0.5" style={{ color: 'var(--mute-aa)' }}>
                {p.perDayLabel} · Instant digital access
              </div>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={busy}
        onClick={() => void handleAction()}
        className="w-full sm:w-auto h-11 px-6 rounded-full text-sm font-medium disabled:opacity-50"
        style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
      >
        {activeRental
          ? `Extend by ${selectedPlan.durationDays} days · ${formatMoney(selectedPlan.pricePaise, 'INR')}`
          : `Rent for ${selectedPlan.durationDays} days · ${formatMoney(selectedPlan.pricePaise, 'INR')}`}
      </button>
    </div>
  );
};
