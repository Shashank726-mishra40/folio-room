import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { LibraryRentalsTab } from '../features/rental/LibraryRentalsTab';
import { useRental } from '../features/rental/RentalContext';
import { coverUrl, formatMoney } from '../types';
import { TopBar } from '../components/TopBar';

export const LibraryPage: React.FC = () => {
  const { user, setAuthOpen, books, openFullReader, shelfIds, moveShelfToCart, currency, showToast } = useApp();
  const { rentalEnabled } = useRental();
  const [libTab, setLibTab] = useState<'purchased' | 'rentals'>('purchased');
  const [library, setLibrary] = useState<{ ebooks: any[]; physicalOrders: any[] }>({ ebooks: [], physicalOrders: [] });
  const [orders, setOrders] = useState<any[]>([]);

  const load = async () => {
    if (!user) return;
    const [libRes, ordRes] = await Promise.all([
      apiFetch<{ ebooks: any[]; physicalOrders: any[] }>('/api/library'),
      apiFetch<{ orders: any[] }>('/api/orders')
    ]);
    setLibrary(libRes);
    setOrders(ordRes.orders);
  };

  useEffect(() => {
    void load();
  }, [user]);

  const downloadPdf = async (bookId: string) => {
    try {
      const res = await apiFetch<{ url: string }>(`/api/library/${bookId}/download-link`, {
        method: 'POST'
      });
      window.open(res.url, '_blank', 'noopener');
      await load();
    } catch (err: any) {
      showToast(err.message || 'Download limit reached');
    }
  };

  const shelfBooks = books.filter((b) => shelfIds.includes(b.id));

  return (
    <>
      <TopBar />
      <main className="subpage-shell">
        <div className="max-w-5xl mx-auto space-y-12">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Link to="/" className="text-xs underline mb-2 inline-block" style={{ color: 'var(--mute-aa)' }}>
                ← Back to 3D Orbit
              </Link>
              <h1 className="font-tight font-semibold text-3xl md:text-4xl">My Library &amp; Orders</h1>
            </div>
            {!user && (
              <button
                type="button"
                onClick={() => setAuthOpen(true)}
                className="h-10 px-5 rounded-full text-sm font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Sign in to view purchases
              </button>
            )}
          </div>

          {user && rentalEnabled && (
            <div
              className="inline-flex gap-1 p-1 rounded-full border"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
              role="tablist"
              aria-label="Library sections"
            >
              {(['purchased', 'rentals'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  role="tab"
                  aria-selected={libTab === t}
                  onClick={() => setLibTab(t)}
                  className="px-4 py-1.5 rounded-full text-xs font-medium capitalize"
                  style={{
                    background: libTab === t ? 'var(--btn-bg)' : 'transparent',
                    color: libTab === t ? 'var(--btn-ink)' : 'var(--mute-aa)'
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          )}

          {user && (!rentalEnabled || libTab === 'purchased') && (
            <>
              {/* Purchased eBooks */}
              <section>
                <h2 className="font-tight font-semibold text-xl mb-4">Purchased Digital Editions</h2>
                {library.ebooks.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>
                    No purchased eBooks yet.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {library.ebooks.map((eb) => {
                      const matched = books.find((b) => b.id === eb.book_id);
                      return (
                        <div
                          key={eb.entitlement_id}
                          className="p-4 rounded-2xl border flex gap-4 items-center"
                          style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                        >
                          <div className="w-16 h-22 rounded overflow-hidden shrink-0" style={{ background: eb.cover_color }}>
                            <img
                              src={coverUrl(eb.cover_id, 200)}
                              alt={`${eb.title} by ${eb.author_name} cover`}
                              loading="lazy"
                              decoding="async"
                              className="w-full h-full object-cover"
                            />
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="font-tight font-semibold text-lg truncate">{eb.title}</div>
                            <div className="text-xs mb-2" style={{ color: 'var(--mute-aa)' }}>
                              by {eb.author_name} · Downloads: {eb.downloads_used}/{eb.max_downloads}
                            </div>
                            <div className="flex flex-wrap gap-2">
                              {matched && (
                                <button
                                  type="button"
                                  onClick={() => openFullReader(matched)}
                                  className="h-8 px-4 rounded-full text-xs font-medium"
                                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                                >
                                  Read
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={eb.downloads_used >= eb.max_downloads}
                                onClick={() => void downloadPdf(eb.book_id)}
                                className="h-8 px-3.5 rounded-full text-xs font-medium border disabled:opacity-40"
                                style={{ borderColor: 'var(--line)' }}
                              >
                                Download PDF
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Physical Orders */}
              {library.physicalOrders.length > 0 && (
                <section>
                  <h2 className="font-tight font-semibold text-xl mb-4">Print Editions &amp; Shipping</h2>
                  <div className="space-y-3">
                    {library.physicalOrders.map((po, idx) => (
                      <div
                        key={`${po.order_id}-${idx}`}
                        className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4"
                        style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                      >
                        <div>
                          <div className="font-tight font-semibold">
                            {po.title} <span className="text-xs font-normal capitalize">({po.format_type} ×{po.quantity})</span>
                          </div>
                          <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                            Order {po.order_number} · Shipping: <strong className="capitalize">{po.shipping_status || 'processing'}</strong>
                          </div>
                        </div>
                        {po.tracking_url && (
                          <a
                            href={po.tracking_url}
                            target="_blank"
                            rel="noreferrer"
                            className="h-8 px-4 rounded-full border text-xs font-medium inline-flex items-center"
                            style={{ borderColor: 'var(--line)' }}
                          >
                            Track shipment ↗
                          </a>
                        )}
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {/* Order History & Invoices */}
              <section>
                <h2 className="font-tight font-semibold text-xl mb-4">Order History</h2>
                {orders.length === 0 ? (
                  <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>No orders placed yet.</p>
                ) : (
                  <div className="space-y-3">
                    {orders.map((ord) => (
                      <div
                        key={ord.id}
                        className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4"
                        style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                      >
                        <div>
                          <div className="font-tight font-semibold text-sm">
                            {ord.order_number} · <span className="uppercase">{ord.status}</span>
                          </div>
                          <div className="text-xs mt-0.5" style={{ color: 'var(--mute-aa)' }}>
                            {ord.items.length > 0
                              ? ord.items.map((i: any) => `${i.title} (${i.format_type})`).join(', ')
                              : 'eBook Rental'}{' '}
                            · <strong>{formatMoney(ord.total_minor, ord.currency)}</strong>
                          </div>
                        </div>
                        <a
                          href={`/api/orders/${ord.id}/invoice.pdf`}
                          className="h-8 px-4 rounded-full border text-xs font-medium inline-flex items-center"
                          style={{ borderColor: 'var(--line)' }}
                        >
                          GST Invoice PDF
                        </a>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </>
          )}

          {user && rentalEnabled && libTab === 'rentals' && <LibraryRentalsTab />}

          {/* Wishlist Shelf */}
          <section>
            <h2 className="font-tight font-semibold text-xl mb-4">Saved Shelf (Wishlist)</h2>
            {shelfBooks.length === 0 ? (
              <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>Your saved shelf is empty.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                {shelfBooks.map((bk) => (
                  <div key={bk.id} className="p-4 rounded-2xl border flex items-center justify-between gap-3" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <div className="min-w-0">
                      <Link to={`/books/${bk.slug}`} className="font-tight font-semibold text-sm block truncate hover:underline">
                        {bk.title}
                      </Link>
                      <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                        from {formatMoney(bk.defaultPriceMinor, currency)}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void moveShelfToCart(bk)}
                      className="h-8 px-3.5 rounded-full text-xs font-medium shrink-0"
                      style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                    >
                      Move to cart
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </main>
    </>
  );
};
