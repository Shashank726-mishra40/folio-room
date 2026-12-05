import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { AdminRentalsTab } from '../features/rental/AdminRentalsTab';
import { useRental } from '../features/rental/RentalContext';
import { formatMoney } from '../types';
import { TopBar } from '../components/TopBar';

export const AdminPage: React.FC = () => {
  const { user, setAuthOpen, showToast, refreshBooks } = useApp();
  const { rentalEnabled } = useRental();
  const [tab, setTab] = useState<'books' | 'orders' | 'rentals' | 'coupons' | 'reviews' | 'users' | 'settings' | 'audit'>('books');

  const [books, setBooks] = useState<any[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [coupons, setCoupons] = useState<any[]>([]);
  const [reviews, setReviews] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [settings, setSettings] = useState({ commissionPercent: 15, indiaGstPercent: 12, intlVatPercent: 0 });
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  const [newCoupon, setNewCoupon] = useState({ code: '', discountType: 'percent', discountValue: 20, minOrderInr: 1000 });
  const [trackingDrafts, setTrackingDrafts] = useState<Record<string, string>>({});

  const loadAll = async () => {
    if (!user || user.role !== 'admin') return;
    const [bRes, oRes, cRes, rRes, uRes, sRes, aRes] = await Promise.all([
      apiFetch<{ books: any[] }>('/api/admin/books'),
      apiFetch<{ orders: any[] }>('/api/admin/orders'),
      apiFetch<{ coupons: any[] }>('/api/admin/coupons'),
      apiFetch<{ reviews: any[] }>('/api/admin/reviews'),
      apiFetch<{ users: any[] }>('/api/admin/users'),
      apiFetch<any>('/api/admin/settings'),
      apiFetch<{ logs: any[] }>('/api/admin/audit-logs')
    ]);
    setBooks(bRes.books);
    setOrders(oRes.orders);
    setCoupons(cRes.coupons);
    setReviews(rRes.reviews);
    setUsers(uRes.users);
    setSettings({
      commissionPercent: sRes.commissionPercent,
      indiaGstPercent: sRes.indiaGstPercent,
      intlVatPercent: sRes.intlVatPercent
    });
    setAuditLogs(aRes.logs);
  };

  useEffect(() => {
    void loadAll();
  }, [user]);

  if (!user || user.role !== 'admin') {
    return (
      <>
        <TopBar />
        <main className="subpage-shell">
          <div className="max-w-xl mx-auto text-center py-16">
            <h1 className="font-tight font-semibold text-3xl mb-3">Admin Panel</h1>
            <p className="text-sm mb-6" style={{ color: 'var(--mute-aa)' }}>
              Sign in with an Admin account to moderate books, manage coupons, refund orders, and view audit logs.
            </p>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="h-11 px-6 rounded-full text-sm font-medium"
              style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
            >
              Sign in as Admin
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
              <h1 className="font-tight font-semibold text-3xl">Curator Admin Panel</h1>
            </div>
            <div className="inline-flex flex-wrap gap-1 p-1 rounded-full border" style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}>
              {(rentalEnabled
                ? (['books', 'orders', 'rentals', 'coupons', 'reviews', 'users', 'settings', 'audit'] as const)
                : (['books', 'orders', 'coupons', 'reviews', 'users', 'settings', 'audit'] as const)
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

          {/* Books Moderation & Featured / Pricing */}
          {tab === 'books' && (
            <div className="space-y-3">
              {books.map((b) => (
                <div key={b.id} className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <div>
                    <div className="font-tight font-semibold text-base">
                      {b.title} <span className="text-xs font-normal" style={{ color: 'var(--mute-aa)' }}>by {b.author_name}</span>
                    </div>
                    <div className="text-xs mt-1" style={{ color: 'var(--mute-aa)' }}>
                      {b.category} · Status: <strong className="uppercase">{b.status}</strong>
                      {b.formats.map((f: any) => ` · ${f.type}: ${formatMoney(f.price_minor, 'INR')}`).join('')}
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {b.status !== 'published' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/books/${b.id}/status`, {
                            method: 'PATCH',
                            json: { status: 'published' }
                          });
                          showToast(`${b.title} approved & published`);
                          await refreshBooks();
                          await loadAll();
                        }}
                        className="h-8 px-3.5 rounded-full text-xs font-medium bg-emerald-700 text-white"
                      >
                        Approve
                      </button>
                    )}
                    {b.status === 'pending_review' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/books/${b.id}/status`, {
                            method: 'PATCH',
                            json: { status: 'rejected' }
                          });
                          showToast(`${b.title} rejected`);
                          await loadAll();
                        }}
                        className="h-8 px-3.5 rounded-full text-xs font-medium border"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        Reject
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Orders, Shipping & Refunds */}
          {tab === 'orders' && (
            <div className="space-y-3">
              {orders.map((o) => (
                <div key={o.id} className="p-4 rounded-2xl border space-y-2" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="font-tight font-semibold text-sm">
                        {o.order_number} · {o.customer_name} ({o.customer_email})
                      </div>
                      <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                        Status: <strong className="uppercase">{o.status}</strong> · {formatMoney(o.total_minor, o.currency)} · {o.gateway}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {(o.status === 'paid' || o.status === 'fulfilled') && (
                        <button
                          type="button"
                          onClick={async () => {
                            await apiFetch(`/api/admin/orders/${o.id}/refund`, {
                              method: 'POST',
                              json: { reason: 'Admin refund' }
                            });
                            showToast(`Refunded ${o.order_number} & revoked ebook access`);
                            await loadAll();
                          }}
                          className="h-8 px-3.5 rounded-full text-xs font-medium bg-red-600 text-white"
                        >
                          Refund Order
                        </button>
                      )}
                    </div>
                  </div>

                  {o.shipping_status && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t text-xs" style={{ borderColor: 'var(--line)' }}>
                      <span>Shipping: <strong>{o.shipping_status}</strong></span>
                      <input
                        value={trackingDrafts[o.id] ?? o.tracking_url ?? ''}
                        onChange={(e) => setTrackingDrafts({ ...trackingDrafts, [o.id]: e.target.value })}
                        placeholder="https://tracking.example/..."
                        className="h-8 px-2.5 rounded-lg border bg-transparent flex-1 min-w-[180px]"
                        style={{ borderColor: 'var(--line)' }}
                      />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiFetch(`/api/admin/orders/${o.id}/shipping`, {
                            method: 'PATCH',
                            json: { shippingStatus: 'shipped', trackingUrl: trackingDrafts[o.id] || null }
                          });
                          showToast('Marked as shipped');
                          await loadAll();
                        }}
                        className="h-8 px-3 rounded-full border"
                        style={{ borderColor: 'var(--line)' }}
                      >
                        Mark Shipped
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Coupons */}
          {tab === 'coupons' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  try {
                    await apiFetch('/api/admin/coupons', {
                      method: 'POST',
                      json: {
                        code: newCoupon.code,
                        discountType: newCoupon.discountType,
                        discountValue: Number(newCoupon.discountValue),
                        minOrderMinor: Number(newCoupon.minOrderInr) * 100
                      }
                    });
                    setNewCoupon({ code: '', discountType: 'percent', discountValue: 20, minOrderInr: 1000 });
                    showToast('Coupon created');
                    await loadAll();
                  } catch (err: any) {
                    showToast(err.message || 'Could not create coupon');
                  }
                }}
                className="p-5 rounded-2xl border space-y-3 self-start"
                style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
              >
                <h2 className="font-tight font-semibold text-lg">Create Coupon</h2>
                <input
                  required
                  value={newCoupon.code}
                  onChange={(e) => setNewCoupon({ ...newCoupon, code: e.target.value.toUpperCase() })}
                  placeholder="Code (e.g. DESIGN20)"
                  className="w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={newCoupon.discountType}
                    onChange={(e) => setNewCoupon({ ...newCoupon, discountType: e.target.value })}
                    className="h-10 px-2 rounded-xl border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="percent">Percent %</option>
                    <option value="flat">Flat (paise)</option>
                  </select>
                  <input
                    type="number"
                    min={1}
                    value={newCoupon.discountValue}
                    onChange={(e) => setNewCoupon({ ...newCoupon, discountValue: Number(e.target.value) })}
                    className="h-10 px-2.5 rounded-xl border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                  <input
                    type="number"
                    min={0}
                    value={newCoupon.minOrderInr}
                    onChange={(e) => setNewCoupon({ ...newCoupon, minOrderInr: Number(e.target.value) })}
                    placeholder="Min ₹"
                    className="h-10 px-2.5 rounded-xl border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  />
                </div>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-full text-xs font-medium"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  Create Coupon
                </button>
              </form>

              <div className="space-y-2.5">
                {coupons.map((c) => (
                  <div key={c.id} className="p-4 rounded-2xl border flex items-center justify-between" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <div>
                      <div className="font-tight font-semibold text-sm">{c.code}</div>
                      <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                        {c.discount_type === 'percent' ? `${c.discount_value}% off` : `${formatMoney(c.discount_value, 'INR')} off`} · Used {c.used_count}/{c.max_uses}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/coupons/${c.id}`, {
                          method: 'PATCH',
                          json: { isActive: !c.is_active }
                        });
                        await loadAll();
                      }}
                      className="h-8 px-3 rounded-full border text-xs"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      {c.is_active ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Reviews Moderation */}
          {tab === 'reviews' && (
            <div className="space-y-3">
              {reviews.map((r) => (
                <div key={r.id} className="p-4 rounded-2xl border flex flex-wrap items-center justify-between gap-4" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <div>
                    <div className="text-sm font-semibold">
                      {r.book_title} · {'★'.repeat(r.rating)} by {r.user_name} ({r.status})
                    </div>
                    <p className="text-xs mt-1">{r.text}</p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/reviews/${r.id}`, { method: 'PATCH', json: { status: 'approved' } });
                        await loadAll();
                      }}
                      className="h-8 px-3 rounded-full text-xs bg-emerald-700 text-white"
                    >
                      Approve
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiFetch(`/api/admin/reviews/${r.id}`, { method: 'PATCH', json: { status: 'rejected' } });
                        await loadAll();
                      }}
                      className="h-8 px-3 rounded-full text-xs border"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Users & Roles */}
          {tab === 'users' && (
            <div className="space-y-2.5">
              {users.map((u) => (
                <div key={u.id} className="p-4 rounded-2xl border flex items-center justify-between gap-3" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                  <div>
                    <div className="font-tight font-semibold text-sm">{u.name}</div>
                    <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>{u.email}</div>
                  </div>
                  <select
                    value={u.role}
                    onChange={async (e) => {
                      await apiFetch(`/api/admin/users/${u.id}/role`, {
                        method: 'PATCH',
                        json: { role: e.target.value }
                      });
                      showToast('Role updated');
                      await loadAll();
                    }}
                    className="h-9 px-3 rounded-full border text-xs bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="reader">reader</option>
                    <option value="author">author</option>
                    <option value="admin">admin</option>
                  </select>
                </div>
              ))}
            </div>
          )}

          {/* Settings */}
          {tab === 'settings' && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiFetch('/api/admin/settings', { method: 'PUT', json: settings });
                showToast('Platform settings saved');
                await loadAll();
              }}
              className="max-w-md p-6 rounded-2xl border space-y-4"
              style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
            >
              <h2 className="font-tight font-semibold text-lg">Commission &amp; Tax Settings</h2>
              <label className="block text-xs">
                Platform Commission (%)
                <input
                  type="number"
                  value={settings.commissionPercent}
                  onChange={(e) => setSettings({ ...settings, commissionPercent: Number(e.target.value) })}
                  className="mt-1 w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
              </label>
              <label className="block text-xs">
                India GST (%)
                <input
                  type="number"
                  value={settings.indiaGstPercent}
                  onChange={(e) => setSettings({ ...settings, indiaGstPercent: Number(e.target.value) })}
                  className="mt-1 w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
              </label>
              <label className="block text-xs">
                International VAT (%)
                <input
                  type="number"
                  value={settings.intlVatPercent}
                  onChange={(e) => setSettings({ ...settings, intlVatPercent: Number(e.target.value) })}
                  className="mt-1 w-full h-10 px-3 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
              </label>
              <button
                type="submit"
                className="h-10 px-5 rounded-full text-xs font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Save Settings
              </button>
            </form>
          )}

          {rentalEnabled && tab === 'rentals' && <AdminRentalsTab />}

          {/* Audit Logs */}
          {tab === 'audit' && (
            <div className="space-y-2 text-xs">
              {auditLogs.length === 0 ? (
                <p style={{ color: 'var(--mute-aa)' }}>No audit entries recorded yet.</p>
              ) : (
                auditLogs.map((l) => (
                  <div key={l.id} className="p-3 rounded-xl border flex flex-wrap justify-between gap-2" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <span>
                      <strong>{l.action}</strong> by {l.actor_name} · <code>{l.details}</code>
                    </span>
                    <span style={{ color: 'var(--mute-aa)' }}>{l.created_at}</span>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </main>
    </>
  );
};
