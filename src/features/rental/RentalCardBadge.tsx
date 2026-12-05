import React from 'react';
import { formatMoney } from '../../types';
import { useRental } from './RentalContext';

export const RentalCardBadge: React.FC<{ bookId: string; compact?: boolean }> = ({ bookId, compact = false }) => {
  const { rentalEnabled, offersByBookId } = useRental();
  if (!rentalEnabled) return null;

  const offer = offersByBookId[bookId];
  if (!offer || !offer.isEnabled || offer.minPricePaise === null || offer.minDurationDays === null) {
    return null;
  }

  if (compact) {
    return (
      <span style={{ color: 'var(--mute-aa)' }}>
        · Rent from {formatMoney(offer.minPricePaise, 'INR')}
      </span>
    );
  }

  return (
    <div
      className="book-rent-badge"
      aria-hidden="true"
      style={{
        fontSize: '10px',
        lineHeight: 1.2,
        padding: '2px 7px',
        borderRadius: '999px',
        background: 'var(--paper-2)',
        border: '1px solid var(--line)',
        color: 'var(--mute-aa)',
        whiteSpace: 'nowrap',
        marginTop: '3px'
      }}
    >
      Rent from {formatMoney(offer.minPricePaise, 'INR')} / {offer.minDurationDays}d
    </div>
  );
};
