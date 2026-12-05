import React, { useEffect, useState } from 'react';
import { apiFetch } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { SupportedCurrency, formatMoney } from '../../types';
import { useRental } from './RentalContext';
import { checkoutRentalCart, fetchRentalCart } from './rentalApi';
import { RentalCartItemDto, formatCountdown, formatRentalDateTime } from './types';

interface RentalCheckoutPanelProps {
  onClose: () => void;
}

export const RentalCheckoutPanel: React.FC<RentalCheckoutPanelProps> = ({ onClose }) => {
  const { user, cart, currency, books, refreshCart, showToast } = useApp();
  const {
    checkoutMode,
    rentalCart,
    refreshRentalCart,
    refreshMyRentals,
    openRentalReader
  } = useRental();

  const includeStoreCart = checkoutMode === 'combined' && Boolean(cart && cart.items.length > 0);
  const [gateway, setGateway] = useState<'razorpay' | 'stripe'>('razorpay');
  const [stateCode, setStateCode] = useState('MH');
  const [country, setCountry] = useState('IN');
  const [address, setAddress] = useState({
    fullName: user?.name || '',
    phone: '+91 98200 12345',
    line1: '42 Horniman Circle',
    city: 'Mumbai',
    state: 'MH',
    postalCode: '400001',
    country: 'IN'
  });

  const [rentalLines, setRentalLines] = useState<RentalCartItemDto[]>(rentalCart);
  const [rentalPricing, setRentalPricing] = useState<any>(null);
  const [pendingOrder, setPendingOrder] = useState<any>(null);
  const [confirmed, setConfirmed] = useState<{
    orderNumber: string;
    rentals: Array<{ id: string; bookId: string; title: string; endsAt: string }>;
  } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    void fetchRentalCart(currency as SupportedCurrency, country, stateCode).then((res) => {
      setRentalLines(res.items);
      setRentalPricing(res.pricing);
    });
  }, [currency, country, stateCode]);

  useEffect(() => {
    if (!confirmed) return;
    const id = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(id);
  }, [confirmed]);

  const combinedSubtotal =
    (rentalPricing?.subtotalMinor || 0) + (includeStoreCart && cart ? cart.subtotalMinor - cart.discountMinor : 0);
  const combinedTax =
    (rentalPricing?.taxMinor || 0) + (includeStoreCart && cart ? cart.taxMinor : 0);
  const combinedTotal =
    (rentalPricing?.totalMinor || 0) + (includeStoreCart && cart ? cart.totalMinor : 0);

  const handleCreateOrder = async () => {
    setSubmitting(true);
    try {
      const res = await checkoutRentalCart({
        gateway,
        paymentMethod: gateway === 'razorpay' ? 'upi' : 'intl_card',
        currency: currency as SupportedCurrency,
        includeStoreCart,
        couponCode: includeStoreCart ? cart?.couponCode : null,
        shippingCountry: country,
        shippingState: stateCode,
        shippingAddress: includeStoreCart && cart?.hasPhysical ? address : null
      });
      setPendingOrder(res);
    } catch (err: any) {
      showToast(err.message || 'Could not start rental checkout');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteTestPayment = async () => {
    if (!pendingOrder) return;
    setSubmitting(true);
    try {
      const payRes = await apiFetch<{ ok: boolean; status: string; orderNumber: string }>(
        '/api/checkout/test-gateway-complete',
        {
          method: 'POST',
          json: {
            orderId: pendingOrder.orderId,
            outcome: 'paid',
            method: gateway === 'razorpay' ? 'upi' : 'intl_card'
          }
        }
      );
      if (payRes.status === 'paid') {
        await Promise.all([refreshRentalCart(), refreshMyRentals(), refreshCart()]);
        // Fetch freshly activated rentals so we display accurate endsAt & Start reading CTA
        const me = await apiFetch<{ active: any[] }>('/api/rentals/me');
        const matched = rentalLines.map((rl) => {
          const found = me.active.find((a) => a.bookId === rl.bookId);
          return {
            id: found?.id || rl.id,
            bookId: rl.bookId,
            title: rl.title,
            endsAt: found?.endsAt || rl.previewEndsAt
          };
        });
        setConfirmed({ orderNumber: payRes.orderNumber, rentals: matched });
        setPendingOrder(null);
      }
    } catch (err: any) {
      showToast(err.message || 'Payment verification failed');
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmed) {
    const primary = confirmed.rentals[0];
    const secsLeft = primary
      ? Math.max(0, Math.floor((Date.parse(primary.endsAt) - Date.now()) / 1000))
      : 0;
    const matchedBook = primary ? books.find((b) => b.id === primary.bookId) : undefined;
    void tick;

    return (
      <div className="space-y-5">
        <div className="p-4 rounded-2xl border space-y-2" style={{ borderColor: '#1b6b43', background: 'var(--surface)' }}>
          <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>
            Rental Confirmed · Order {confirmed.orderNumber}
          </div>
          <div className="font-tight font-semibold text-xl">
            Your rental runs until {formatRentalDateTime(primary?.endsAt)}.
          </div>
          <div className="text-sm font-medium tabular-nums" style={{ color: 'var(--mute-aa)' }}>
            Countdown: {formatCountdown(secsLeft)} remaining
          </div>
        </div>

        <div className="space-y-2">
          {confirmed.rentals.map((r) => {
            const b = books.find((bk) => bk.id === r.bookId);
            return (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 p-3 rounded-2xl border"
                style={{ borderColor: 'var(--line)' }}
              >
                <div>
                  <div className="font-tight font-semibold text-sm">{r.title}</div>
                  <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                    Access until {formatRentalDateTime(r.endsAt)}
                  </div>
                </div>
                {b && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      openRentalReader(r.id, b);
                    }}
                    className="h-9 px-4 rounded-full text-xs font-medium"
                    style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                  >
                    Start reading
                  </button>
                )}
              </div>
            );
          })}
        </div>

        {matchedBook && (
          <button
            type="button"
            onClick={() => {
              onClose();
              openRentalReader(primary.id, matchedBook);
            }}
            className="w-full h-11 rounded-full text-sm font-medium"
            style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
          >
            Start reading
          </button>
        )}
      </div>
    );
  }

  if (pendingOrder) {
    return (
      <div className="space-y-4">
        <div className="p-4 rounded-2xl border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
          <div className="flex justify-between text-sm">
            <span style={{ color: 'var(--mute-aa)' }}>Order</span>
            <strong>{pendingOrder.orderNumber}</strong>
          </div>
          <div className="flex justify-between text-base font-tight font-semibold pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
            <span>Total</span>
            <span>{formatMoney(pendingOrder.pricing.totalMinor, pendingOrder.pricing.currency)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={submitting}
          onClick={() => void handleCompleteTestPayment()}
          className="w-full h-11 rounded-full text-sm font-medium"
          style={{ background: '#1b6b43', color: '#ffffff' }}
        >
          {submitting ? 'Confirming rental…' : 'Complete Test Payment'}
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        {rentalLines.map((rl) => (
          <div
            key={rl.id}
            className="p-3 rounded-2xl border text-sm space-y-1"
            style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
          >
            <div className="flex justify-between font-medium">
              <span>
                Rental · {rl.title} ({rl.durationDays} days)
              </span>
              <span>{formatMoney(rl.pricePaise, 'INR')}</span>
            </div>
            <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
              {rl.isExtension
                ? `Starts after current end (${formatRentalDateTime(rl.currentEndsAt)}) → Ends ${formatRentalDateTime(rl.previewEndsAt)}`
                : `Starts today → Ends ${formatRentalDateTime(rl.previewEndsAt)}`}
            </div>
          </div>
        ))}

        {includeStoreCart &&
          cart?.items.map((item) => (
            <div key={item.id} className="flex justify-between text-sm px-1">
              <span>
                {item.title} ({item.formatType} ×{item.quantity})
              </span>
              <span>{formatMoney(item.lineTotalMinor, currency)}</span>
            </div>
          ))}
      </div>

      {includeStoreCart && cart?.hasPhysical && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <input
            type="text"
            value={address.line1}
            onChange={(e) => setAddress({ ...address, line1: e.target.value })}
            placeholder="Street address"
            className="h-10 px-3 rounded-xl border text-xs bg-transparent sm:col-span-2"
            style={{ borderColor: 'var(--line)' }}
          />
          <input
            type="text"
            value={address.city}
            onChange={(e) => setAddress({ ...address, city: e.target.value })}
            placeholder="City"
            className="h-10 px-3 rounded-xl border text-xs bg-transparent"
            style={{ borderColor: 'var(--line)' }}
          />
          <input
            type="text"
            value={address.postalCode}
            onChange={(e) => setAddress({ ...address, postalCode: e.target.value })}
            placeholder="Postal code"
            className="h-10 px-3 rounded-xl border text-xs bg-transparent"
            style={{ borderColor: 'var(--line)' }}
          />
        </div>
      )}

      <div className="grid grid-cols-2 gap-2 text-xs">
        <label className="block">
          Payment Gateway
          <select
            value={gateway}
            onChange={(e) => setGateway(e.target.value as 'razorpay' | 'stripe')}
            className="mt-1 w-full h-10 px-3 rounded-xl border bg-transparent"
            style={{ borderColor: 'var(--line)' }}
          >
            <option value="razorpay">Razorpay (UPI / Cards / India)</option>
            <option value="stripe">Stripe (International Cards)</option>
          </select>
        </label>
        <label className="block">
          State / Country
          <div className="mt-1 flex gap-1.5">
            <input
              type="text"
              value={stateCode}
              onChange={(e) => {
                const v = e.target.value.toUpperCase();
                setStateCode(v);
                setAddress((a) => ({ ...a, state: v }));
              }}
              maxLength={4}
              aria-label="Billing state"
              className="w-1/2 h-10 px-2.5 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--line)' }}
            />
            <input
              type="text"
              value={country}
              onChange={(e) => {
                const v = e.target.value.toUpperCase();
                setCountry(v);
                setAddress((a) => ({ ...a, country: v }));
              }}
              maxLength={2}
              aria-label="Billing country"
              className="w-1/2 h-10 px-2.5 rounded-xl border bg-transparent"
              style={{ borderColor: 'var(--line)' }}
            />
          </div>
        </label>
      </div>

      <div className="border-t pt-3 space-y-1.5 text-sm" style={{ borderColor: 'var(--line)' }}>
        <div className="flex justify-between">
          <span style={{ color: 'var(--mute-aa)' }}>Subtotal</span>
          <span>{formatMoney(combinedSubtotal, currency)}</span>
        </div>
        <div className="flex justify-between">
          <span style={{ color: 'var(--mute-aa)' }}>GST (same rate as eBook)</span>
          <span>{formatMoney(combinedTax, currency)}</span>
        </div>
        <div className="flex justify-between font-tight font-semibold text-lg pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
          <span>Total</span>
          <span>{formatMoney(combinedTotal, currency)}</span>
        </div>
      </div>

      <button
        type="button"
        disabled={submitting || !rentalLines.length}
        onClick={() => void handleCreateOrder()}
        className="w-full h-11 rounded-full text-sm font-medium disabled:opacity-50"
        style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
      >
        {submitting ? 'Creating rental order…' : `Pay ${formatMoney(combinedTotal, currency)}`}
      </button>
    </div>
  );
};
