import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { AuthorRentalsTab } from '../features/rental/AuthorRentalsTab';
import { useRental } from '../features/rental/RentalContext';
import { formatMoney } from '../types';
import { TopBar } from '../components/TopBar';

export const AuthorDashboardPage: React.FC = () => {
  const { user, setAuthOpen, showToast } = useApp();
  const { rentalEnabled } = useRental();
  const [tab, setTab] = useState<'overview' | 'books' | 'inventory' | 'payouts' | 'reviews' | 'rentals'>('overview');
  const [overview, setOverview] = useState<any>(null);
  const [myBooks, setMyBooks] = useState<any[]>([]);
  const [payoutsData, setPayoutsData] = useState<any>(null);
  const [reviews, setReviews] = useState<any[]>([]);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  // Create book form state
  const [newBook, setNewBook] = useState({
    title: '',
    category: 'Layout' as 'Layout' | 'Posters' | 'Branding' | 'Typography',
    year: 2026,
    pages: 200,
    note: '',
    coverColor: '#efe6d4',
    spineColor: '#1f4fd6',
    endpaperColor: '#141414',
    ebookPriceInr: 1299,
    paperbackPriceInr: 1899,
    paperbackStock: 15,
    sample1: 'Chapter 1\n\nWrite your opening sample page here…',
    sample2: 'Chapter 2\n\nSecond free preview page…',
    submitForReview: true
  });

  const [payoutForm, setPayoutForm] = useState({ bank: '', accountNumber: '', ifsc: '', upiId: '' });

  const loadAll = async () => {
    if (!user || (user.role !== 'author' && user.role !== 'admin')) return;
    const [ov, bks, pay, rev] = await Promise.all([
      apiFetch('/api/author/overview'),
      apiFetch<{ books: any[] }>('/api/author/books'),
      apiFetch('/api/author/payouts'),
      apiFetch<{ reviews: any[] }>('/api/author/reviews')
    ]);
    setOverview(ov);
    setMyBooks(bks.books);
    setPayoutsData(pay);
    setReviews(rev.reviews);
  };

  useEffect(() => {
    void loadAll();
  }, [user]);

  const createBook = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiFetch('/api/author/books', {
        method: 'POST',
        json: {
          title: newBook.title,
          category: newBook.category,
          year: Number(newBook.year),
          pages: Number(newBook.pages),
          note: newBook.note,
          coverColor: newBook.coverColor,
          spineColor: newBook.spineColor,
          endpaperColor: newBook.endpaperColor,
          submitForReview: newBook.submitForReview,
          formats: {
            ebookPriceMinor: Math.round(Number(newBook.ebookPriceInr) * 100),
            paperbackPriceMinor: Math.round(Number(newBook.paperbackPriceInr) * 100),
            paperbackStock: Number(newBook.paperbackStock)
          },
          samples: [newBook.sample1, newBook.sample2]
        }
      });
      showToast(newBook.submitForReview ? 'Book submitted for curator review' : 'Draft saved');
      setNewBook((prev) => ({ ...prev, title: '', note: '' }));
      await loadAll();
    } catch (err: any) {
      showToast(err.message || 'Could not create book');
    }
  };

  const updateStock = async (bookId: string, formatType: string, stock: number, priceMinor: number) => {
    await apiFetch(`/api/author/books/${bookId}`, {
      method: 'PATCH',
      json: {
        formatUpdates: [{ type: formatType, stock, priceMinor }]
      }
    });
    showToast('Inventory & price updated');
    await loadAll();
  };

  const savePayoutDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch('/api/author/payout-details', {
      method: 'PUT',
      json: payoutForm
    });
    showToast('Payout details encrypted & saved');
    await loadAll();
  };

  const sendReply = async (reviewId: string) => {
    const reply = replyDrafts[reviewId];
    if (!reply) return;
    await apiFetch(`/api/author/reviews/${reviewId}/reply`, {
      method: 'POST',
      json: { reply }
    });
    showToast('Reply published');
    await loadAll();
  };

  if (!user || (user.role !== 'author' && user.role !== 'admin')) {
    return (
      <>
        <TopBar />
        <main className="subpage-shell">
          <div className="max-w-xl mx-auto text-center py-16">
            <h1 className="font-tight font-semibold text-3xl mb-3">Author Studio</h1>
            <p className="text-sm mb-6" style={{ color: 'var(--mute-aa)' }}>
              Sign in with an Author account (or sign up as an Author / Seller) to publish design books, manage print stock, and track royalties.
            </p>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="h-11 px-6 rounded-full text-sm font-medium"
              style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
            >
              Sign in as Author
            </button>
          </div>
        </main>
      </>
    );
  }

  return (
    <>
      <TopBar />
      <main className="subpage-shell">
        <div className="max-w-6xl mx-auto space-y-8">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <Link to="/" className="text-xs underline mb-2 inline-block" style={{ color: 'var(--mute-aa)' }}>
                ← Back to 3D Orbit
              </Link>
              <h1 className="font-tight font-semibold text-3xl">Author Studio · {user.name}</h1>
            </div>
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-full border" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
              {(rentalEnabled
                ? (['overview', 'books', 'rentals', 'inventory', 'payouts', 'reviews'] as const)
                : (['overview', 'books', 'inventory', 'payouts', 'reviews'] as const)
              ).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTab(t)}
                  className="px-3.5 py-1.5 rounded-full text-xs font-medium capitalize"
                  style={{
                    background: tab === t ? 'var(--btn-bg)' : 'transparent',
                    color: tab === t ? 'var(--btn-ink)' : 'var(--mute-aa)'
                  }}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {tab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                {[
                  { label: 'Total Units Sold', val: String(overview.totalSales) },
                  { label: 'Gross Revenue', val: formatMoney(overview.grossRevenueMinor, 'INR') },
                  { label: `Net Earnings (${100 - overview.commissionPercent}%)`, val: formatMoney(overview.netEarningsMinor, 'INR') },
                  { label: 'Low-Stock Alerts', val: String(overview.lowStock.length) }
                ].map((k) => (
                  <div key={k.label} className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <div className="text-xs uppercase tracking-wider mb-1" style={{ color: 'var(--mute-aa)' }}>{k.label}</div>
                    <div className="font-tight font-semibold text-2xl">{k.val}</div>
                  </div>
                ))}
              </div>

              {/* SVG Sales & Revenue Chart */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <h2 className="font-tight font-semibold text-lg mb-3">Top-Selling Books</h2>
                  {overview.topBooks.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>No sales recorded yet.</p>
                  ) : (
                    <div className="space-y-3">
                      {overview.topBooks.map((tb: any) => {
                        const maxRev = Math.max(...overview.topBooks.map((x: any) => x.revenueMinor), 1);
                        const pct = Math.max(8, Math.round((tb.revenueMinor / maxRev) * 100));
                        return (
                          <div key={tb.title}>
                            <div className="flex justify-between text-xs mb-1">
                              <span className="font-medium">{tb.title} ({tb.units})</span>
                              <span>{formatMoney(tb.revenueMinor, 'INR')}</span>
                            </div>
                            <div className="h-2.5 rounded-full overflow-hidden" style={{ background: 'var(--line)' }}>
                              <div className="h-full rounded-full" style={{ width: `${pct}%`, background: 'var(--ink)' }} />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <h2 className="font-tight font-semibold text-lg mb-3">Recent Orders</h2>
                  {overview.recentOrders.length === 0 ? (
                    <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>Recent customer purchases will appear here.</p>
                  ) : (
                    <div className="space-y-2 text-xs">
                      {overview.recentOrders.map((ro: any, i: number) => (
                        <div key={i} className="flex justify-between py-2 border-b" style={{ borderColor: 'var(--line)' }}>
                          <span>{ro.order_number} · {ro.title} ({ro.format_type})</span>
                          <strong>{formatMoney(ro.unit_price_minor * ro.quantity, 'INR')}</strong>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'books' && (
            <div className="grid grid-cols-1 lg:grid-cols-[1.1fr_0.9fr] gap-8 items-start">
              <form onSubmit={createBook} className="p-6 rounded-2xl border space-y-4" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                <h2 className="font-tight font-semibold text-xl">Publish a New Book</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    required
                    value={newBook.title}
                    onChange={(e) => setNewBook({ ...newBook, title: e.target.value })}
                    placeholder="Book title"
                    className="h-10 px-3 rounded-xl border text-sm bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                  <select
                    value={newBook.category}
                    onChange={(e) => setNewBook({ ...newBook, category: e.target.value as any })}
                    className="h-10 px-3 rounded-xl border text-sm bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="Layout">Layout</option>
                    <option value="Typography">Typography</option>
                    <option value="Branding">Branding</option>
                    <option value="Posters">Posters</option>
                  </select>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <label className="text-xs">
                    eBook (₹)
                    <input
                      type="number"
                      min={10}
                      value={newBook.ebookPriceInr}
                      onChange={(e) => setNewBook({ ...newBook, ebookPriceInr: Number(e.target.value) })}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg border bg-transparent"
                      style={{ borderColor: 'var(--line)' }}
                    />
                  </label>
                  <label className="text-xs">
                    Paperback (₹)
                    <input
                      type="number"
                      min={10}
                      value={newBook.paperbackPriceInr}
                      onChange={(e) => setNewBook({ ...newBook, paperbackPriceInr: Number(e.target.value) })}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg border bg-transparent"
                      style={{ borderColor: 'var(--line)' }}
                    />
                  </label>
                  <label className="text-xs">
                    Print Stock
                    <input
                      type="number"
                      min={0}
                      value={newBook.paperbackStock}
                      onChange={(e) => setNewBook({ ...newBook, paperbackStock: Number(e.target.value) })}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg border bg-transparent"
                      style={{ borderColor: 'var(--line)' }}
                    />
                  </label>
                  <label className="text-xs">
                    Pages
                    <input
                      type="number"
                      min={16}
                      value={newBook.pages}
                      onChange={(e) => setNewBook({ ...newBook, pages: Number(e.target.value) })}
                      className="mt-1 w-full h-9 px-2.5 rounded-lg border bg-transparent"
                      style={{ borderColor: 'var(--line)' }}
                    />
                  </label>
                </div>

                <div className="grid grid-cols-3 gap-3 text-xs">
                  <label className="flex items-center gap-2">
                    <input type="color" value={newBook.coverColor} onChange={(e) => setNewBook({ ...newBook, coverColor: e.target.value })} />
                    Cover
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="color" value={newBook.spineColor} onChange={(e) => setNewBook({ ...newBook, spineColor: e.target.value })} />
                    Spine
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="color" value={newBook.endpaperColor} onChange={(e) => setNewBook({ ...newBook, endpaperColor: e.target.value })} />
                    Endpaper
                  </label>
                </div>

                <textarea
                  required
                  minLength={10}
                  rows={2}
                  value={newBook.note}
                  onChange={(e) => setNewBook({ ...newBook, note: e.target.value })}
                  placeholder="Editorial synopsis (note)…"
                  className="w-full p-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <textarea
                    required
                    rows={3}
                    value={newBook.sample1}
                    onChange={(e) => setNewBook({ ...newBook, sample1: e.target.value })}
                    placeholder="Sample page 1"
                    className="w-full p-2.5 rounded-xl border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                  <textarea
                    required
                    rows={3}
                    value={newBook.sample2}
                    onChange={(e) => setNewBook({ ...newBook, sample2: e.target.value })}
                    placeholder="Sample page 2"
                    className="w-full p-2.5 rounded-xl border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={newBook.submitForReview}
                    onChange={(e) => setNewBook({ ...newBook, submitForReview: e.target.checked })}
                  />
                  Submit for curator review immediately
                </label>

                <button
                  type="submit"
                  className="h-11 px-6 rounded-full text-sm font-medium"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  {newBook.submitForReview ? 'Submit Book' : 'Save Draft'}
                </button>
              </form>

              {/* Live Cover Preview + My Books List */}
              <div className="space-y-4">
                <div className="p-5 rounded-2xl border flex items-center gap-5" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <div
                    className="w-24 h-32 rounded-r shadow-lg p-3 flex flex-col justify-between relative shrink-0"
                    style={{ background: newBook.coverColor, borderLeft: `8px solid ${newBook.spineColor}` }}
                  >
                    <span className="text-[10px] uppercase tracking-wider text-stone-700">{newBook.category}</span>
                    <strong className="font-tight text-sm leading-tight text-stone-900">
                      {newBook.title || 'Live Preview'}
                    </strong>
                  </div>
                  <div className="text-xs space-y-1">
                    <div className="font-semibold text-sm">{newBook.title || 'Untitled Edition'}</div>
                    <div style={{ color: 'var(--mute-aa)' }}>Live hardcover colour &amp; sample preview</div>
                    <div className="pt-1">eBook: ₹{newBook.ebookPriceInr} · Paperback: ₹{newBook.paperbackPriceInr}</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <h3 className="font-tight font-semibold text-lg">Your Titles ({myBooks.length})</h3>
                  {myBooks.map((b) => (
                    <div key={b.id} className="p-4 rounded-2xl border flex items-center justify-between gap-3" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                      <div>
                        <div className="font-tight font-semibold text-base">{b.title}</div>
                        <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                          {b.category} · Status: <strong className="uppercase">{b.status}</strong>
                        </div>
                      </div>
                      {b.status === 'draft' && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/author/books/${b.id}`, {
                              method: 'PATCH',
                              json: { submitForReview: true }
                            });
                            showToast('Submitted for review');
                            await loadAll();
                          }}
                          className="h-8 px-3 rounded-full text-xs font-medium"
                          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                        >
                          Submit
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'inventory' && (
            <div className="space-y-4">
              {overview?.lowStock?.length > 0 && (
                <div className="p-4 rounded-2xl border border-amber-500/40 bg-amber-500/10 text-sm">
                  <strong>Low-stock alert:</strong>{' '}
                  {overview.lowStock.map((l: any) => `${l.title} (${l.type}: ${l.stock} left)`).join(', ')}
                </div>
              )}
              <div className="space-y-3">
                {myBooks.map((b) => (
                  <div key={b.id} className="p-4 rounded-2xl border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <div className="font-tight font-semibold">{b.title}</div>
                    <div className="flex flex-wrap gap-4 text-xs">
                      {b.formats.map((f: any) => (
                        <div key={f.id} className="flex items-center gap-2">
                          <span className="capitalize font-medium">{f.type}:</span>
                          <span>{formatMoney(f.price_minor, 'INR')}</span>
                          {f.stock !== null && (
                            <>
                              <span>· Stock: {f.stock}</span>
                              <button
                                type="button"
                                onClick={() => void updateStock(b.id, f.type, f.stock + 5, f.price_minor)}
                                className="px-2 py-0.5 rounded-full border"
                                style={{ borderColor: 'var(--line)' }}
                              >
                                +5 stock
                              </button>
                            </>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tab === 'payouts' && payoutsData && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <form onSubmit={savePayoutDetails} className="p-5 rounded-2xl border space-y-3" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                <h2 className="font-tight font-semibold text-lg">Encrypted Payout Details</h2>
                {payoutsData.payoutDetails && (
                  <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                    Saved on file: {payoutsData.payoutDetails.bank || payoutsData.payoutDetails.upiId} (••••{payoutsData.payoutDetails.accountLast4 || ''})
                  </p>
                )}
                <input
                  value={payoutForm.bank}
                  onChange={(e) => setPayoutForm({ ...payoutForm, bank: e.target.value })}
                  placeholder="Bank name"
                  className="w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
                <input
                  value={payoutForm.accountNumber}
                  onChange={(e) => setPayoutForm({ ...payoutForm, accountNumber: e.target.value })}
                  placeholder="Account number"
                  className="w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
                <input
                  value={payoutForm.ifsc}
                  onChange={(e) => setPayoutForm({ ...payoutForm, ifsc: e.target.value })}
                  placeholder="IFSC / SWIFT code"
                  className="w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
                <input
                  value={payoutForm.upiId}
                  onChange={(e) => setPayoutForm({ ...payoutForm, upiId: e.target.value })}
                  placeholder="UPI ID (optional)"
                  className="w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
                <button
                  type="submit"
                  className="h-10 px-5 rounded-full text-xs font-medium"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  Save securely
                </button>
              </form>

              <div className="p-5 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                <h2 className="font-tight font-semibold text-lg mb-2">Earnings Summary</h2>
                <p className="text-sm mb-4" style={{ color: 'var(--mute-aa)' }}>
                  Available payout after {overview?.commissionPercent ?? 15}% platform commission:{' '}
                  <strong style={{ color: 'var(--ink)' }}>{formatMoney(overview?.availablePayoutMinor || 0, 'INR')}</strong>
                </p>
              </div>
            </div>
          )}

          {tab === 'reviews' && (
            <div className="space-y-3">
              {reviews.length === 0 ? (
                <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>No approved reviews yet.</p>
              ) : (
                reviews.map((r) => (
                  <div key={r.id} className="p-4 rounded-2xl border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <div className="text-sm font-semibold">{r.book_title} · {'★'.repeat(r.rating)} by {r.reviewer_name}</div>
                    <p className="text-sm">{r.text}</p>
                    {r.author_reply ? (
                      <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>Your reply: {r.author_reply}</p>
                    ) : (
                      <div className="flex gap-2 pt-1">
                        <input
                          value={replyDrafts[r.id] || ''}
                          onChange={(e) => setReplyDrafts({ ...replyDrafts, [r.id]: e.target.value })}
                          placeholder="Reply to reader…"
                          className="flex-1 h-9 px-3 rounded-full border text-xs bg-transparent"
                          style={{ borderColor: 'var(--line)' }}
                        />
                        <button
                          type="button"
                          onClick={() => void sendReply(r.id)}
                          className="h-9 px-4 rounded-full text-xs font-medium"
                          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                        >
                          Reply
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {rentalEnabled && tab === 'rentals' && (
            <AuthorRentalsTab myBooks={myBooks} onUpdated={loadAll} />
          )}
        </div>
      </main>
    </>
  );
};
