import React from 'react';
import { useApp } from '../../context/AppContext';
import { coverUrl, formatMoney } from '../../types';
import { useRental } from './RentalContext';
import { formatRentalDateTime } from './types';

export const RentalCartSection: React.FC = () => {
  const { cart, setCartOpen, setCheckoutOpen } = useApp();
  const { rentalEnabled, rentalCart, rentalCartTotals, removeRentalLine, setCheckoutMode } = useRental();

  if (!rentalEnabled || rentalCart.length === 0) return null;

  const hasStoreItems = Boolean(cart && cart.items.length > 0);

  return (
    <div className="mt-6 pt-5 border-t space-y-3" style={{ borderColor: 'var(--line)' }}>
      <div className="flex items-center justify-between">
        <h3 className="font-tight font-semibold text-sm uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>
          Rental Lines ({rentalCart.length})
        </h3>
        <span className="text-[11px]" style={{ color: 'var(--mute)' }}>
          Separate from purchase bag
        </span>
      </div>

      <div className="space-y-2.5">
        {rentalCart.map((rc) => (
          <div
            key={rc.id}
            className="flex gap-3 p-3 rounded-2xl border items-center"
            style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
          >
            <div className="w-11 h-14 rounded-lg overflow-hidden shrink-0" style={{ background: rc.coverColor }}>
              <img src={coverUrl(rc.coverId, 200)} alt={rc.title} className="w-full h-full object-cover" />
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-tight font-semibold text-sm truncate">{rc.title}</div>
              <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                {rc.isExtension ? 'Extend' : 'Rental'} · {rc.durationDays} days · {formatMoney(rc.pricePaise, 'INR')}
              </div>
              <div className="text-[11px]" style={{ color: 'var(--mute)' }}>
                {rc.isExtension
                  ? `Adds to ${formatRentalDateTime(rc.currentEndsAt)} → ${formatRentalDateTime(rc.previewEndsAt)}`
                  : `Starts today → Ends ${formatRentalDateTime(rc.previewEndsAt)}`}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void removeRentalLine(rc.id)}
              className="text-xs px-2 py-1 rounded hover:opacity-70"
              style={{ color: 'var(--mute-aa)' }}
            >
              Remove
            </button>
          </div>
        ))}
      </div>

      {rentalCartTotals && (
        <div className="flex justify-between text-xs pt-1" style={{ color: 'var(--mute-aa)' }}>
          <span>Rentals subtotal (+ eBook GST at checkout)</span>
          <strong style={{ color: 'var(--ink)' }}>{formatMoney(rentalCartTotals.subtotalMinor, 'INR')}</strong>
        </div>
      )}

      <div className="flex flex-col gap-2 pt-1">
        <button
          type="button"
          onClick={() => {
            setCheckoutMode('rental');
            setCartOpen(false);
            setCheckoutOpen(true);
          }}
          className="w-full h-11 rounded-full text-sm font-medium"
          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
        >
          Checkout Rentals Only
        </button>

        {hasStoreItems && (
          <button
            type="button"
            onClick={() => {
              setCheckoutMode('combined');
              setCartOpen(false);
              setCheckoutOpen(true);
            }}
            className="w-full h-10 rounded-full text-xs font-medium border"
            style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
          >
            Pay Together (Books + Rentals)
          </button>
        )}
      </div>
    </div>
  );
};
