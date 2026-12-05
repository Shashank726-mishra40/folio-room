import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '../../context/AppContext';
import { formatMoney } from '../../types';
import { adminRefundRental, fetchAdminRentals } from './rentalApi';
import { formatRentalDateTime } from './types';

export const AdminRentalsTab: React.FC = () => {
  const { showToast } = useApp();
  const [rentals, setRentals] = useState<any[]>([]);
  const [prorated, setProrated] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await fetchAdminRentals();
      setRentals(res.rentals || []);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleRefund = async (rentalId: string) => {
    try {
      const res = await adminRefundRental(rentalId, prorated, 'Admin rental refund');
      showToast(`Refunded ${formatMoney(res.refundPaise, 'INR')} & access ended`);
      await load();
    } catch (err: any) {
      showToast(err.message || 'Refund failed');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-tight font-semibold text-xl">Rental Transactions &amp; Refunds</h2>
        <label className="inline-flex items-center gap-2 text-xs">
          <input
            type="checkbox"
            checked={prorated}
            onChange={(e) => setProrated(e.target.checked)}
          />
          <span>Use prorated refund for active rentals (default: full refund)</span>
        </label>
      </div>

      {rentals.length === 0 ? (
        <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>No rentals recorded yet.</p>
      ) : (
        <div className="space-y-2.5">
          {rentals.map((r) => (
            <div
              key={r.id}
              className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-3 text-xs"
              style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
            >
              <div>
                <div className="font-tight font-semibold text-sm">
                  {r.book_title} · {r.reader_name}
                </div>
                <div style={{ color: 'var(--mute-aa)' }}>
                  {r.duration_days} days · {formatMoney(r.price_paise, 'INR')} · Status:{' '}
                  <strong className="uppercase">{r.status}</strong> · Ends {formatRentalDateTime(r.ends_at)}
                </div>
              </div>
              {(r.status === 'active' || r.status === 'ended') && (
                <button
                  type="button"
                  onClick={() => void handleRefund(r.id)}
                  className="h-8 px-4 rounded-full border text-xs font-medium"
                  style={{ borderColor: '#c93b2b', color: '#c93b2b' }}
                >
                  {prorated ? 'Prorated Refund' : 'Full Refund'}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
