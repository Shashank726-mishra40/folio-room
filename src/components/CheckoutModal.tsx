import React, { useEffect, useState } from 'react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { RentalCheckoutPanel } from '../features/rental/RentalCheckoutSection';
import { useRental } from '../features/rental/RentalContext';
import { BookDto, CartDto, formatMoney } from '../types';

export const CheckoutModal: React.FC = () => {
  const {
    checkoutOpen,
    setCheckoutOpen,
    cart,
    refreshCart,
    applyCoupon,
    user,
    books,
    openFullReader,
    showToast
  } = useApp();
  const { rentalEnabled, checkoutMode, rentalCart } = useRental();

  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [paymentMethod, setPaymentMethod] = useState<'upi' | 'card' | 'netbanking' | 'wallet' | 'intl_card'>('upi');
  const [couponCode, setCouponCode] = useState('');
  const [address, setAddress] = useState({
    fullName: user?.name || '',
    phone: '+91 9876543210',
    line1: '42 Kala Ghoda, Fort',
    city: 'Mumbai',
    state: 'MH',
    postalCode: '400001',
    country: 'IN'
  });
  const [livePricing, setLivePricing] = useState<CartDto | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [pendingOrder, setPendingOrder] = useState<{
    orderId: string;
    orderNumber: string;
    gateway: 'razorpay' | 'stripe';
    gatewayOrderId: string;
    totalMinor: number;
    currency: string;
  } | null>(null);
  const [result, setResult] = useState<{
    status: 'paid' | 'failed';
    orderNumber: string;
    message?: string;
    ebooks?: Array<{ book: BookDto; downloadUrl?: string }>;
  } | null>(null);

  useEffect(() => {
    if (!checkoutOpen) return;
    setResult(null);
    setPendingOrder(null);
    setAddress((prev) => ({ ...prev, fullName: prev.fullName || user?.name || '' }));
    // Skip Step 1 when cart holds only eBooks
    setStep(cart?.hasPhysical ? 1 : 2);
  }, [checkoutOpen, cart?.hasPhysical, user?.name]);

  useEffect(() => {
    if (!checkoutOpen) return;
    const country = paymentMethod === 'intl_card' ? (address.country === 'IN' ? 'US' : address.country) : address.country;
    void apiFetch<CartDto>(
      `/api/cart?currency=${cart?.currency || 'INR'}&country=${encodeURIComponent(country)}&state=${encodeURIComponent(address.state)}`
    ).then(setLivePricing);
  }, [checkoutOpen, cart?.currency, cart?.subtotalMinor, cart?.discountMinor, address.country, address.state, paymentMethod]);

  if (!checkoutOpen || !cart) return null;

  const summary = livePricing || cart;
  const currency = summary.currency;
  const gateway: 'razorpay' | 'stripe' = paymentMethod === 'intl_card' ? 'stripe' : 'razorpay';

  const startGatewayPayment = async () => {
    setSubmitting(true);
    setResult(null);
    try {
      const created = await apiFetch<{
        orderId: string;
        orderNumber: string;
        pricing: { totalMinor: number; currency: string };
        gateway: { gateway: 'razorpay' | 'stripe'; gatewayOrderId: string; checkoutUrl?: string; testMode: boolean };
      }>('/api/checkout/create-order', {
        method: 'POST',
        json: {
          gateway,
          paymentMethod,
          currency,
          couponCode: summary.couponCode,
          shippingCountry: gateway === 'stripe' && address.country === 'IN' ? 'US' : address.country,
          shippingState: address.state,
          shippingAddress: cart.hasPhysical ? address : null
        }
      });

      if (created.gateway.checkoutUrl) {
        window.location.href = created.gateway.checkoutUrl;
        return;
      }

      setPendingOrder({
        orderId: created.orderId,
        orderNumber: created.orderNumber,
        gateway: created.gateway.gateway,
        gatewayOrderId: created.gateway.gatewayOrderId,
        totalMinor: created.pricing.totalMinor,
        currency: created.pricing.currency
      });
    } catch (err: any) {
      showToast(err.message || 'Could not create order');
    } finally {
      setSubmitting(false);
    }
  };

  const completeTestGateway = async (outcome: 'paid' | 'failed') => {
    if (!pendingOrder) return;
    setSubmitting(true);
    try {
      const res = await apiFetch<{ ok: boolean; status: string; orderNumber: string; message?: string }>(
        '/api/checkout/test-gateway-complete',
        {
          method: 'POST',
          json: {
            orderId: pendingOrder.orderId,
            outcome,
            method: paymentMethod
          }
        }
      );

      if (res.status === 'paid') {
        const ebookItems = summary.items.filter((i) => i.formatType === 'ebook');
        const resolvedEbooks: Array<{ book: BookDto; downloadUrl?: string }> = [];
        for (const item of ebookItems) {
          const matchedBook = books.find((b) => b.id === item.bookId);
          if (matchedBook) {
            try {
              const dl = await apiFetch<{ url: string }>(`/api/library/${matchedBook.id}/download-link`, {
                method: 'POST'
              });
              resolvedEbooks.push({ book: matchedBook, downloadUrl: dl.url });
            } catch {
              resolvedEbooks.push({ book: matchedBook });
            }
          }
        }
        await refreshCart();
        setPendingOrder(null);
        setResult({
          status: 'paid',
          orderNumber: res.orderNumber,
          ebooks: resolvedEbooks
        });
      } else {
        setPendingOrder(null);
        setResult({
          status: 'failed',
          orderNumber: pendingOrder.orderNumber,
          message: res.message || 'Payment failed. Your cart items have been preserved.'
        });
      }
    } catch (err: any) {
      showToast(err.message || 'Payment verification error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[135] flex items-center justify-center p-4"
      style={{ background: 'rgba(18, 17, 16, 0.6)', backdropFilter: 'blur(6px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Checkout"
    >
      <div
        className="w-full max-w-xl rounded-3xl border p-5 sm:p-8 max-h-[92dvh] overflow-y-auto"
        style={{ background: 'var(--paper-2)', borderColor: 'var(--line)' }}
      >
        <div className="flex items-center justify-between mb-6">
          <div>
            <div className="text-xs uppercase tracking-widest mb-1" style={{ color: 'var(--mute-aa)' }}>
              {rentalEnabled && checkoutMode !== 'store'
                ? 'Rental & Library Checkout'
                : result
                  ? 'Order Result'
                  : pendingOrder
                    ? `${pendingOrder.gateway.toUpperCase()} Test Gateway`
                    : `Step ${step} of 3`}
            </div>
            <h2 className="font-tight font-semibold text-2xl">
              {rentalEnabled && checkoutMode !== 'store'
                ? 'Rental Checkout'
                : result
                  ? result.status === 'paid'
                    ? 'Order Confirmed'
                    : 'Payment Unsuccessful'
                  : pendingOrder
                    ? 'Authorize Payment'
                    : 'Checkout'}
            </h2>
          </div>
          <button
            type="button"
            onClick={() => setCheckoutOpen(false)}
            className="w-9 h-9 rounded-full border flex items-center justify-center"
            style={{ borderColor: 'var(--line)' }}
            aria-label="Close checkout"
          >
            ×
          </button>
        </div>

        {/* Rental Checkout Slot when checking out rental or combined items */}
        {rentalEnabled && checkoutMode !== 'store' ? (
          <RentalCheckoutPanel onClose={() => setCheckoutOpen(false)} />
        ) : result ? (
          result.status === 'paid' ? (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
                <div className="text-xs uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>
                  Order Number
                </div>
                <div className="font-tight font-semibold text-xl mt-1">{result.orderNumber}</div>
                <p className="text-sm mt-2" style={{ color: 'var(--mute-aa)' }}>
                  A confirmation receipt with download links has been emailed to {user?.email}.
                </p>
              </div>

              {result.ebooks && result.ebooks.length > 0 && (
                <div className="space-y-3">
                  <div className="text-xs uppercase tracking-wider font-semibold" style={{ color: 'var(--mute-aa)' }}>
                    Your Digital Editions
                  </div>
                  {result.ebooks.map(({ book, downloadUrl }) => (
                    <div
                      key={book.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl border"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <div>
                        <div className="font-tight font-semibold">{book.title}</div>
                        <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                          by {book.author.name}
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setCheckoutOpen(false);
                            openFullReader(book);
                          }}
                          className="h-9 px-4 rounded-full text-xs font-medium"
                          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                        >
                          Start reading
                        </button>
                        {downloadUrl && (
                          <a
                            href={downloadUrl}
                            className="h-9 px-4 rounded-full text-xs font-medium border inline-flex items-center"
                            style={{ borderColor: 'var(--line)' }}
                          >
                            Download PDF
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setCheckoutOpen(false)}
                className="w-full h-11 rounded-full text-sm font-medium border"
                style={{ borderColor: 'var(--line)' }}
              >
                Done
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              <div className="p-4 rounded-2xl border border-red-500/40 bg-red-500/10 text-sm">
                {result.message}
              </div>
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setStep(3);
                }}
                className="w-full h-11 rounded-full text-sm font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Try again
              </button>
            </div>
          )
        ) : pendingOrder ? (
          /* Hosted / SDK Gateway Simulation Modal (triggers server-signed webhook) */
          <div className="space-y-5">
            <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
              <div className="flex justify-between text-sm mb-2">
                <span style={{ color: 'var(--mute-aa)' }}>Order</span>
                <strong>{pendingOrder.orderNumber}</strong>
              </div>
              <div className="flex justify-between text-sm mb-2">
                <span style={{ color: 'var(--mute-aa)' }}>Gateway Order ID</span>
                <code className="text-xs">{pendingOrder.gatewayOrderId}</code>
              </div>
              <div className="flex justify-between text-base font-tight font-semibold pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                <span>Amount Payable</span>
                <span>{formatMoney(pendingOrder.totalMinor, pendingOrder.currency as any)}</span>
              </div>
            </div>

            <p className="text-xs leading-relaxed" style={{ color: 'var(--mute-aa)' }}>
              Test Mode Gateway ({pendingOrder.gateway === 'razorpay' ? 'Razorpay UPI / Cards / Netbanking' : 'Stripe International Cards'}). Card numbers never touch Folio Room servers; payment state updates only after a verified HMAC webhook.
            </p>

            <div className="flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                disabled={submitting}
                onClick={() => void completeTestGateway('paid')}
                className="flex-1 h-11 rounded-full text-sm font-medium"
                style={{ background: '#1b6b43', color: '#ffffff' }}
              >
                {submitting ? 'Verifying webhook…' : 'Complete Test Payment'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void completeTestGateway('failed')}
                className="h-11 px-5 rounded-full text-sm font-medium border"
                style={{ borderColor: 'var(--line)' }}
              >
                Simulate Failure
              </button>
            </div>
          </div>
        ) : step === 1 ? (
          /* Step 1: Contact & Shipping Address (physical orders only) */
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={address.fullName}
                onChange={(e) => setAddress({ ...address, fullName: e.target.value })}
                placeholder="Full name"
                aria-label="Full name"
                className="h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <input
                type="tel"
                value={address.phone}
                onChange={(e) => setAddress({ ...address, phone: e.target.value })}
                placeholder="Phone"
                aria-label="Phone number"
                className="h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
            </div>
            <input
              type="text"
              value={address.line1}
              onChange={(e) => setAddress({ ...address, line1: e.target.value })}
              placeholder="Street address"
              aria-label="Street address"
              className="w-full h-11 px-3.5 rounded-xl border text-sm bg-transparent"
              style={{ borderColor: 'var(--line)' }}
            />
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <input
                type="text"
                value={address.city}
                onChange={(e) => setAddress({ ...address, city: e.target.value })}
                placeholder="City"
                aria-label="City"
                className="h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <input
                type="text"
                value={address.state}
                onChange={(e) => setAddress({ ...address, state: e.target.value.toUpperCase() })}
                placeholder="State (MH, KA)"
                aria-label="State code"
                className="h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <input
                type="text"
                value={address.postalCode}
                onChange={(e) => setAddress({ ...address, postalCode: e.target.value })}
                placeholder="PIN / ZIP"
                aria-label="Postal code"
                className="h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <select
                value={address.country}
                onChange={(e) => setAddress({ ...address, country: e.target.value })}
                aria-label="Country"
                className="h-11 px-3 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              >
                <option value="IN">India (IN)</option>
                <option value="US">United States (US)</option>
                <option value="GB">United Kingdom (GB)</option>
                <option value="DE">Germany (DE)</option>
              </select>
            </div>
            <button
              type="button"
              onClick={() => setStep(2)}
              className="mt-3 w-full h-11 rounded-full text-sm font-medium"
              style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
            >
              Continue to payment method
            </button>
          </div>
        ) : step === 2 ? (
          /* Step 2: Payment Method */
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-2.5">
              {[
                { id: 'upi', label: 'UPI (GPay, PhonePe, BHIM)', gw: 'Razorpay India' },
                { id: 'card', label: 'Indian Debit / Credit Cards (RuPay, Visa, Mastercard)', gw: 'Razorpay India' },
                { id: 'netbanking', label: 'Netbanking (HDFC, ICICI, SBI, Axis)', gw: 'Razorpay India' },
                { id: 'wallet', label: 'Wallets (Paytm, Amazon Pay)', gw: 'Razorpay India' },
                { id: 'intl_card', label: 'International Cards', gw: 'Stripe Checkout' }
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setPaymentMethod(opt.id as any)}
                  className="flex items-center justify-between p-4 rounded-2xl border text-left transition"
                  style={{
                    borderColor: paymentMethod === opt.id ? 'var(--ink)' : 'var(--line)',
                    background: paymentMethod === opt.id ? 'var(--surface)' : 'transparent'
                  }}
                >
                  <div>
                    <div className="text-sm font-medium">{opt.label}</div>
                    <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                      {opt.gw}
                    </div>
                  </div>
                  <span
                    className="w-4 h-4 rounded-full border flex items-center justify-center"
                    style={{ borderColor: 'var(--ink)' }}
                  >
                    {paymentMethod === opt.id && (
                      <span className="w-2 h-2 rounded-full" style={{ background: 'var(--ink)' }} />
                    )}
                  </span>
                </button>
              ))}
            </div>

            <div className="flex gap-3 pt-2">
              {cart.hasPhysical && (
                <button
                  type="button"
                  onClick={() => setStep(1)}
                  className="h-11 px-5 rounded-full text-sm font-medium border"
                  style={{ borderColor: 'var(--line)' }}
                >
                  Back
                </button>
              )}
              <button
                type="button"
                onClick={() => setStep(3)}
                className="flex-1 h-11 rounded-full text-sm font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Review order
              </button>
            </div>
          </div>
        ) : (
          /* Step 3: Review & Pay */
          <div className="space-y-4">
            <div className="space-y-2 text-sm">
              {summary.items.map((i) => (
                <div key={i.id} className="flex justify-between gap-3">
                  <span className="min-w-0 wrap-anywhere">
                    {i.title} <span style={{ color: 'var(--mute-aa)' }}>({i.formatType} ×{i.quantity})</span>
                  </span>
                  <span className="no-price-break shrink-0">{formatMoney(i.lineTotalMinor, currency)}</span>
                </div>
              ))}
            </div>

            <form
              className="flex gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void applyCoupon(couponCode);
              }}
            >
              <input
                type="text"
                value={couponCode}
                onChange={(e) => setCouponCode(e.target.value)}
                placeholder="Apply coupon (CURIOUS15)"
                aria-label="Coupon code"
                className="flex-1 h-10 px-3.5 rounded-full border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              <button
                type="submit"
                className="h-10 px-4 rounded-full text-xs font-medium border"
                style={{ borderColor: 'var(--line)' }}
              >
                Apply
              </button>
            </form>

            <div className="border-t pt-3 space-y-1.5 text-sm" style={{ borderColor: 'var(--line)' }}>
              <div className="flex justify-between">
                <span style={{ color: 'var(--mute-aa)' }}>Subtotal</span>
                <span>{formatMoney(summary.subtotalMinor, currency)}</span>
              </div>
              {summary.discountMinor > 0 && (
                <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                  <span>Discount ({summary.couponCode})</span>
                  <span>−{formatMoney(summary.discountMinor, currency)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span style={{ color: 'var(--mute-aa)' }}>
                  {summary.cgstMinor > 0
                    ? `GST (CGST ${formatMoney(summary.cgstMinor, currency)} + SGST ${formatMoney(summary.sgstMinor, currency)})`
                    : summary.igstMinor > 0
                      ? 'GST (IGST)'
                      : 'Tax'}
                </span>
                <span>{formatMoney(summary.taxMinor, currency)}</span>
              </div>
              <div className="flex justify-between font-tight font-semibold text-lg pt-2 border-t" style={{ borderColor: 'var(--line)' }}>
                <span>Total</span>
                <span>{formatMoney(summary.totalMinor, currency)}</span>
              </div>
            </div>

            <div className="flex gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="h-11 px-5 rounded-full text-sm font-medium border"
                style={{ borderColor: 'var(--line)' }}
              >
                Back
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void startGatewayPayment()}
                className="flex-1 h-11 rounded-full text-sm font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                {submitting ? 'Creating order…' : `Pay ${formatMoney(summary.totalMinor, currency)}`}
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
