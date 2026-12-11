import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { BookDto, formatMoney } from '../types';
import { Book3DMarkup } from '../components/Book3DMarkup';
import { TopBar } from '../components/TopBar';

interface ReviewDto {
  id: string;
  rating: number;
  text: string;
  verified_purchase: number;
  author_reply: string | null;
  created_at: string;
  user_name: string;
}

export const BookDetailPage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { currency, addToCart, toggleShelf, shelfIds, openSampleReader, user, setAuthOpen, showToast } = useApp();

  const [book, setBook] = useState<BookDto | null>(null);
  const [reviews, setReviews] = useState<ReviewDto[]>([]);
  const [formatType, setFormatType] = useState<'ebook' | 'paperback' | 'hardcover'>('ebook');
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!slug) return;
    setLoading(true);
    void apiFetch<{ book: BookDto; reviews: ReviewDto[] }>(`/api/books/${slug}?currency=${currency}`)
      .then((res) => {
        setBook(res.book);
        setReviews(res.reviews);
        document.title = `${res.book.title} by ${res.book.author.name} — Folio Room`;
      })
      .catch(() => setBook(null))
      .finally(() => setLoading(false));
  }, [slug, currency]);

  const submitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!book) return;
    if (!user) {
      setAuthOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ message: string }>(`/api/books/${book.id}/reviews`, {
        method: 'POST',
        json: { rating, text: reviewText }
      });
      setReviewText('');
      showToast(res.message);
    } catch (err: any) {
      showToast(err.message || 'Could not submit review');
    }
  };

  const selectedFmt = book?.formats.find((f) => f.type === formatType) || book?.formats[0];
  const oos = selectedFmt ? selectedFmt.stock !== null && selectedFmt.stock <= 0 : false;

  const jsonLd = book
    ? {
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: book.title,
        author: { '@type': 'Person', name: book.author.name },
        datePublished: String(book.year),
        numberOfPages: book.pages,
        image: book.coverImage,
        description: book.note,
        offers: selectedFmt
          ? {
              '@type': 'Offer',
              priceCurrency: currency,
              price: (selectedFmt.displayPriceMinor / 100).toFixed(2),
              availability: oos ? 'https://schema.org/OutOfStock' : 'https://schema.org/InStock'
            }
          : undefined
      }
    : null;

  return (
    <>
      <TopBar />
      <main className="subpage-shell">
        <div className="max-w-5xl mx-auto">
          <div className="mb-6">
            <Link to="/" className="text-xs font-medium underline underline-offset-4" style={{ color: 'var(--mute-aa)' }}>
              ← Back to 3D Orbit
            </Link>
          </div>

          {loading ? (
            <div className="py-20 text-center text-sm" style={{ color: 'var(--mute-aa)' }}>
              Loading edition…
            </div>
          ) : !book ? (
            <div className="py-20 text-center">
              <h1 className="font-tight font-semibold text-2xl mb-2">Book not found</h1>
              <Link to="/" className="underline text-sm">Return home</Link>
            </div>
          ) : (
            <>
              {jsonLd && (
                <script type="application/ld+json">{JSON.stringify(jsonLd)}</script>
              )}

              <div className="grid grid-cols-1 md:grid-cols-[280px_minmax(0,1fr)] lg:grid-cols-[320px_minmax(0,1fr)] gap-8 lg:gap-10 items-start mb-16">
                <div className="flex justify-center py-4" style={{ perspective: '1200px' }}>
                  <div
                    className="mini3d"
                    style={
                      {
                        '--w': '230px',
                        '--h': '305px',
                        '--d': '20px',
                        transform: 'rotateY(-14deg) rotateX(4deg)'
                      } as React.CSSProperties
                    }
                  >
                    <Book3DMarkup book={book} imgWidth={900} />
                  </div>
                </div>

                <div className="min-w-0 max-w-full box-border">
                  <div className="text-xs font-semibold uppercase tracking-widest mb-2" style={{ color: 'var(--mute-aa)' }}>
                    {book.category} · {book.year}
                  </div>
                  <h1 className="font-tight font-semibold text-3xl sm:text-4xl md:text-5xl tracking-tight mb-2 wrap-anywhere">
                    {book.title}
                  </h1>
                  <p className="text-base mb-5 wrap-anywhere" style={{ color: 'var(--mute-aa)' }}>
                    by{' '}
                    <Link to={`/authors/${book.author.slug}`} className="underline" style={{ color: 'var(--ink)' }}>
                      {book.author.name}
                    </Link>
                  </p>

                  <div className="grid grid-cols-3 gap-4 py-3.5 border-y mb-5 text-sm" style={{ borderColor: 'var(--line)' }}>
                    <div>
                      <span className="block text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Pages</span>
                      <strong>{book.pages}</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Average Rating</span>
                      <strong>★ {book.avgRating} ({book.reviewCount})</strong>
                    </div>
                    <div>
                      <span className="block text-[11px] uppercase tracking-wider" style={{ color: 'var(--mute-aa)' }}>Curator Score</span>
                      <strong>{book.score} / 5</strong>
                    </div>
                  </div>

                  <p className="text-base leading-relaxed mb-6">{book.note}</p>

                  <div className="flex flex-wrap gap-2.5 mb-4">
                    {book.formats.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setFormatType(f.type)}
                        className="px-4 py-2.5 rounded-2xl border text-left"
                        style={{
                          borderColor: formatType === f.type ? 'var(--ink)' : 'var(--line)',
                          background: formatType === f.type ? 'var(--surface)' : 'transparent'
                        }}
                      >
                        <div className="text-xs font-semibold capitalize">{f.type}</div>
                        <div className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                          {f.stock !== null && f.stock <= 0 ? 'Out of stock' : formatMoney(f.displayPriceMinor, currency)}
                        </div>
                      </button>
                    ))}
                  </div>

                  {selectedFmt && (
                    <div key={selectedFmt.id} className="price-spring mb-6">
                      <span className="font-tight font-semibold text-3xl">
                        {formatMoney(selectedFmt.displayPriceMinor, currency)}
                      </span>
                      {selectedFmt.displayOriginalMinor && (
                        <span className="text-base line-through" style={{ color: 'var(--mute-aa)' }}>
                          {formatMoney(selectedFmt.displayOriginalMinor, currency)}
                        </span>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap gap-3">
                    {selectedFmt && (
                      <button
                        type="button"
                        disabled={oos}
                        onClick={() => void addToCart(book, selectedFmt.id)}
                        className="h-11 px-6 rounded-full text-sm font-medium disabled:opacity-40"
                        style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                      >
                        {oos ? 'Out of stock' : 'Add to cart'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => openSampleReader(book)}
                      className="h-11 px-5 rounded-full text-sm font-medium border"
                      style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
                    >
                      Read sample
                    </button>
                    <button
                      type="button"
                      onClick={() => void toggleShelf(book)}
                      className="h-11 px-5 rounded-full text-sm font-medium border"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      {shelfIds.includes(book.id) ? 'On your shelf ✓' : 'Add to shelf'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Verified Reviews Section */}
              <section className="border-t pt-10" style={{ borderColor: 'var(--line)' }}>
                <h2 className="font-tight font-semibold text-2xl mb-6">Reader Reviews</h2>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-4">
                    {reviews.length === 0 ? (
                      <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>
                        No approved reviews yet. Verified buyers can share a review.
                      </p>
                    ) : (
                      reviews.map((r) => (
                        <div key={r.id} className="p-4 rounded-2xl border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                          <div className="flex items-center justify-between mb-1.5">
                            <strong className="text-sm">{r.user_name}</strong>
                            {r.verified_purchase === 1 && (
                              <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-700 text-white">
                                Verified purchase
                              </span>
                            )}
                          </div>
                          <div className="text-xs mb-2">{'★'.repeat(r.rating)}{'☆'.repeat(5 - r.rating)}</div>
                          <p className="text-sm leading-relaxed">{r.text}</p>
                          {r.author_reply && (
                            <div className="mt-3 pt-2 border-t text-xs" style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}>
                              <strong>Author reply:</strong> {r.author_reply}
                            </div>
                          )}
                        </div>
                      ))
                    )}
                  </div>

                  <form onSubmit={submitReview} className="p-5 rounded-2xl border space-y-3 self-start" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    <h3 className="font-tight font-semibold text-lg">Write a Review</h3>
                    <p className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                      Verified buyers only. Reviews appear after moderation.
                    </p>
                    <select
                      value={rating}
                      onChange={(e) => setRating(Number(e.target.value))}
                      aria-label="Rating"
                      className="h-10 px-3 rounded-xl border text-sm bg-transparent w-full"
                      style={{ borderColor: 'var(--line)' }}
                    >
                      <option value={5}>5 Stars — Essential</option>
                      <option value={4}>4 Stars — Strong</option>
                      <option value={3}>3 Stars — Solid</option>
                      <option value={2}>2 Stars — Mixed</option>
                      <option value={1}>1 Star — Weak</option>
                    </select>
                    <textarea
                      required
                      minLength={6}
                      value={reviewText}
                      onChange={(e) => setReviewText(e.target.value)}
                      rows={3}
                      placeholder="Share how this book informs your craft…"
                      className="w-full p-3 rounded-xl border text-sm bg-transparent"
                      style={{ borderColor: 'var(--line)' }}
                    />
                    <button
                      type="submit"
                      className="h-10 px-5 rounded-full text-xs font-medium"
                      style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                    >
                      Submit review
                    </button>
                  </form>
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </>
  );
};
