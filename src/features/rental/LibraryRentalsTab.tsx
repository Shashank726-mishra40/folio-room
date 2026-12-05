import React, { useState } from 'react';
import { useApp } from '../../context/AppContext';
import { coverUrl, formatMoney } from '../../types';
import { useRental } from './RentalContext';
import { cancelPendingRental } from './rentalApi';
import { RentalOfferDto, formatRentalDateTime } from './types';

export const LibraryRentalsTab: React.FC = () => {
  const { books, showToast } = useApp();
  const {
    rentalEnabled,
    myRentals,
    offersByBookId,
    refreshMyRentals,
    openRentalReader,
    queueRentOrExtend
  } = useRental();

  const [extendingBookId, setExtendingBookId] = useState<string | null>(null);

  if (!rentalEnabled) return null;

  const renderPlanChoices = (bookId: string, labelPrefix: string) => {
    const offer: RentalOfferDto | undefined = offersByBookId[bookId];
    const matchedBook = books.find((b) => b.id === bookId);
    if (!offer || !matchedBook) return null;

    return (
      <div className="mt-2.5 flex flex-wrap gap-2">
        {offer.plans.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={async () => {
              await queueRentOrExtend(matchedBook, p.id, true);
              setExtendingBookId(null);
            }}
            className="h-8 px-3 rounded-full border text-xs font-medium"
            style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}
          >
            {labelPrefix} {p.durationDays}d · {formatMoney(p.pricePaise, 'INR')}
          </button>
        ))}
      </div>
    );
  };

  return (
    <div className="space-y-8">
      {/* Active Rentals */}
      <section>
        <h2 className="font-tight font-semibold text-xl mb-4">Active Rentals</h2>
        {myRentals.active.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>
            No active book rentals right now.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {myRentals.active.map((r) => {
              const matched = books.find((b) => b.id === r.bookId);
              const offer = offersByBookId[r.bookId];
              return (
                <div
                  key={r.id}
                  className="p-4 rounded-2xl border flex gap-4 items-start"
                  style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                >
                  <div className="w-16 h-22 rounded overflow-hidden shrink-0" style={{ background: r.coverColor }}>
                    <img src={coverUrl(r.coverId, 200)} alt={r.title} className="w-full h-full object-cover" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-tight font-semibold text-lg truncate">{r.title}</div>
                    <div className="text-xs mb-1" style={{ color: 'var(--mute-aa)' }}>
                      by {r.authorName} · <strong>{r.daysLeft} days left</strong>
                    </div>
                    <div className="text-xs mb-3" style={{ color: 'var(--mute-aa)' }}>
                      Ends {formatRentalDateTime(r.endsAt)}
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {matched && (
                        <button
                          type="button"
                          onClick={() => openRentalReader(r.id, matched)}
                          className="h-8 px-4 rounded-full text-xs font-medium"
                          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                        >
                          Read
                        </button>
                      )}
                      {offer && offer.plans.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            setExtendingBookId((cur) => (cur === r.bookId ? null : r.bookId))
                          }
                          className="h-8 px-3.5 rounded-full text-xs font-medium border"
                          style={{ borderColor: 'var(--line)' }}
                        >
                          Extend
                        </button>
                      )}
                    </div>
                    {extendingBookId === r.bookId && renderPlanChoices(r.bookId, 'Add')}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Pending Payment Rentals */}
      {myRentals.pending.length > 0 && (
        <section>
          <h2 className="font-tight font-semibold text-xl mb-4">Pending Rentals</h2>
          <div className="space-y-3">
            {myRentals.pending.map((r) => (
              <div
                key={r.id}
                className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3"
                style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
              >
                <div>
                  <div className="font-tight font-semibold text-sm">
                    {r.title} ({r.durationDays} days · {formatMoney(r.pricePaise, 'INR')})
                  </div>
                  <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                    Awaiting payment confirmation
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await cancelPendingRental(r.id);
                    showToast('Pending rental cancelled');
                    await refreshMyRentals();
                  }}
                  className="h-8 px-4 rounded-full border text-xs font-medium"
                  style={{ borderColor: 'var(--line)' }}
                >
                  Cancel pending
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Past / Ended / Refunded Rentals */}
      <section>
        <h2 className="font-tight font-semibold text-xl mb-4">Past Rentals</h2>
        {myRentals.past.length === 0 ? (
          <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>
            No past rentals yet.
          </p>
        ) : (
          <div className="space-y-3">
            {myRentals.past.map((r) => {
              const offer = offersByBookId[r.bookId];
              const matched = books.find((b) => b.id === r.bookId);
              return (
                <div
                  key={r.id}
                  className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4"
                  style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                >
                  <div>
                    <div className="font-tight font-semibold text-sm">
                      {r.title} <span className="text-xs font-normal">({r.durationDays} days)</span>
                    </div>
                    <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                      {r.status === 'refunded'
                        ? 'Refunded · Access revoked'
                        : `Ended on ${formatRentalDateTime(r.endsAt)}`}
                    </div>
                  </div>
                  {offer && matched && offer.plans.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void queueRentOrExtend(matched, offer.plans[0].id, true)}
                      className="h-8 px-4 rounded-full text-xs font-medium"
                      style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                    >
                      Rent again
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
