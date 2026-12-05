import React, { useState } from 'react';
import { useApp } from '../context/AppContext';
import { RentalCartSection } from '../features/rental/RentalCartSection';
import { useRental } from '../features/rental/RentalContext';
import { coverUrl, formatMoney } from '../types';

export const CartDrawer: React.FC = () => {
  const {
    cart,
    cartOpen,
    setCartOpen,
    setCheckoutOpen,
    updateCartQty,
    removeCartItem,
    applyCoupon,
    user,
    setAuthOpen,
    showToast
  } = useApp();
  const { rentalEnabled, rentalCart, setCheckoutMode } = useRental();

  const [couponInput, setCouponInput] = useState('');

  if (!cartOpen) return null;

  const items = cart?.items || [];
  const hasRentals = Boolean(rentalEnabled && rentalCart.length > 0);
  const currency = cart?.currency || 'INR';

  const handleCheckout = () => {
    if (!items.length) return;
    setCheckoutMode('store');
    setCartOpen(false);
    if (!user) {
      showToast('Please sign in to complete checkout');
      setAuthOpen(true);
      return;
    }
    setCheckoutOpen(true);
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex justify-end"
      style={{ background: 'rgba(18, 17, 16, 0.45)', backdropFilter: 'blur(4px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Shopping cart"
      onClick={(e) => {
        if (e.target === e.currentTarget) setCartOpen(false);
      }}
    >
      <div
        className="w-full max-w-md h-full max-h-[100dvh] flex flex-col border-l p-5 sm:p-6 overflow-y-auto"
        style={{ background: 'var(--paper-2)', borderColor: 'var(--line)', paddingBottom: 'max(24px, env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-center justify-between pb-4 border-b" style={{ borderColor: 'var(--line)' }}>
          <h2 className="font-tight font-semibold text-2xl">Your Cart</h2>
          <button
            type="button"
            onClick={() => setCartOpen(false)}
            className="w-9 h-9 rounded-full border flex items-center justify-center"
            style={{ borderColor: 'var(--line)' }}
            aria-label="Close cart"
          >
            ×
          </button>
        </div>

        {items.length === 0 && !hasRentals ? (
          <div className="flex-1 flex flex-col items-center justify-center text-center py-12">
            <p className="text-sm mb-2" style={{ color: 'var(--mute-aa)' }}>
              Your cart is empty.
            </p>
            <p className="text-xs" style={{ color: 'var(--mute)' }}>
              Select any book from the orbit or grid to purchase an eBook or print edition.
            </p>
          </div>
        ) : (
          <>
            {items.length > 0 && (
              <>
                <div className="flex-1 divide-y my-4" style={{ borderColor: 'var(--line)' }}>
              {items.map((item) => (
                <div key={item.id} className="py-4 flex gap-3.5 items-start">
                  <div
                    className="w-14 h-[74px] rounded overflow-hidden shrink-0 shadow"
                    style={{ background: item.coverColor }}
                  >
                    <img
                      src={coverUrl(item.coverId, 200)}
                      alt={`${item.title} by ${item.authorName} cover`}
                      loading="lazy"
                      decoding="async"
                      className="w-full h-full object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-tight font-semibold text-base line-clamp-2 wrap-anywhere">{item.title}</div>
                    <div className="text-xs mb-2 wrap-anywhere" style={{ color: 'var(--mute-aa)' }}>
                      {item.authorName} · <span className="capitalize">{item.formatType}</span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="inline-flex items-center gap-2 border rounded-full px-2 py-0.5 text-xs" style={{ borderColor: 'var(--line)' }}>
                        <button
                          type="button"
                          aria-label={`Decrease quantity of ${item.title}`}
                          onClick={() => void updateCartQty(item.id, item.quantity - 1)}
                          className="touch-target w-6 h-6 flex items-center justify-center"
                        >
                          −
                        </button>
                        <span>{item.quantity}</span>
                        <button
                          type="button"
                          aria-label={`Increase quantity of ${item.title}`}
                          disabled={item.formatType === 'ebook'}
                          onClick={() => void updateCartQty(item.id, item.quantity + 1)}
                          className="touch-target w-6 h-6 flex items-center justify-center disabled:opacity-30"
                        >
                          +
                        </button>
                      </div>
                      <span className="font-tight font-semibold text-sm no-price-break">
                        {formatMoney(item.lineTotalMinor, currency)}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void removeCartItem(item.id)}
                    aria-label={`Remove ${item.title} from cart`}
                    className="text-xs px-2 py-1 rounded hover:opacity-70"
                    style={{ color: 'var(--mute-aa)' }}
                  >
                    Remove
                  </button>
                </div>
              ))}
            </div>

            {/* Coupon */}
            <form
              className="flex gap-2 mb-4"
              onSubmit={(e) => {
                e.preventDefault();
                void applyCoupon(couponInput);
              }}
            >
              <input
                type="text"
                value={couponInput}
                onChange={(e) => setCouponInput(e.target.value)}
                placeholder="Coupon (e.g. CURIOUS15)"
                aria-label="Coupon code"
                className="flex-1 h-10 px-3.5 rounded-full border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-full text-xs font-medium border"
                style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
              >
                Apply
              </button>
            </form>

            {cart && (
              <div className="border-t pt-4 space-y-2 text-sm" style={{ borderColor: 'var(--line)' }}>
                <div className="flex justify-between">
                  <span style={{ color: 'var(--mute-aa)' }}>Subtotal</span>
                  <span>{formatMoney(cart.subtotalMinor, currency)}</span>
                </div>
                {cart.discountMinor > 0 && (
                  <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                    <span>Discount {cart.couponCode ? `(${cart.couponCode})` : ''}</span>
                    <span>−{formatMoney(cart.discountMinor, currency)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span style={{ color: 'var(--mute-aa)' }}>
                    {currency === 'INR'
                      ? cart.cgstMinor > 0
                        ? `GST (CGST ${formatMoney(cart.cgstMinor, currency)} + SGST ${formatMoney(cart.sgstMinor, currency)})`
                        : `GST (IGST)`
                      : 'Tax'}
                  </span>
                  <span>{formatMoney(cart.taxMinor, currency)}</span>
                </div>
                <div className="flex justify-between font-tight font-semibold text-lg pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                  <span>Total</span>
                  <span>{formatMoney(cart.totalMinor, currency)}</span>
                </div>
              </div>
            )}

                <button
                  type="button"
                  onClick={handleCheckout}
                  className="mt-5 w-full h-12 rounded-full text-sm font-medium"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  Proceed to payment
                </button>
              </>
            )}
            <RentalCartSection />
          </>
        )}
      </div>
    </div>
  );
};
