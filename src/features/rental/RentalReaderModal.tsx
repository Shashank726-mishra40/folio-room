import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Book3DMarkup } from '../../components/Book3DMarkup';
import { useApp } from '../../context/AppContext';
import { formatMoney } from '../../types';
import { useRental } from './RentalContext';
import {
  checkRentalAccess,
  fetchBookRentalOffer,
  fetchRentedContentUrl,
  readRentedBook
} from './rentalApi';
import { RentalOfferDto, formatRentalDateTime } from './types';

export const RentalReaderModal: React.FC = () => {
  const { addToCart, currency, showToast } = useApp();
  const {
    rentalEnabled,
    rentalReader,
    closeRentalReader,
    queueRentOrExtend,
    refreshMyRentals
  } = useRental();

  const [pages, setPages] = useState<Array<{ pageNumber: number; content: string }>>([]);
  const [endsAt, setEndsAt] = useState<string>('');
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [daysLeft, setDaysLeft] = useState<number>(0);
  const [warnTomorrow, setWarnTomorrow] = useState(false);
  const [watermark, setWatermark] = useState('');
  const [pageIdx, setPageIdx] = useState(0);
  const [turnDir, setTurnDir] = useState<'next' | 'prev' | null>(null);
  const [loading, setLoading] = useState(false);
  const [expired, setExpired] = useState(false);
  const [bookOffer, setBookOffer] = useState<RentalOfferDto | null>(null);

  const closeBtnRef = useRef<HTMLButtonElement>(null);

  const loadEndedOffer = useCallback(async (bookId: string) => {
    try {
      const offer = await fetchBookRentalOffer(bookId);
      setBookOffer(offer);
    } catch {
      setBookOffer(null);
    }
  }, []);

  useEffect(() => {
    if (!rentalEnabled || !rentalReader) return;
    setLoading(true);
    setExpired(false);
    setPages([]);
    setPageIdx(0);
    setTurnDir(null);

    void readRentedBook(rentalReader.rentalId)
      .then((res) => {
        setPages(res.pages);
        setEndsAt(res.endsAt);
        setSecondsLeft(res.secondsLeft);
        setDaysLeft(res.daysLeft);
        setWarnTomorrow(res.warnExpiringTomorrow);
        setWatermark(res.watermark);
      })
      .catch(() => {
        setExpired(true);
        setPages([]);
        void loadEndedOffer(rentalReader.book.id);
        void refreshMyRentals();
      })
      .finally(() => {
        setLoading(false);
        requestAnimationFrame(() => closeBtnRef.current?.focus());
      });
  }, [loadEndedOffer, refreshMyRentals, rentalEnabled, rentalReader]);

  // 1s live countdown & auto-close on expiry
  useEffect(() => {
    if (!rentalReader || expired || !endsAt) return;
    const id = window.setInterval(() => {
      const left = Math.max(0, Math.floor((Date.parse(endsAt) - Date.now()) / 1000));
      setSecondsLeft(left);
      setDaysLeft(Math.max(1, Math.ceil(left / 86400)));
      setWarnTomorrow(left > 0 && left <= 86400);
      if (left <= 0) {
        setExpired(true);
        setPages([]);
        void loadEndedOffer(rentalReader.book.id);
        void refreshMyRentals();
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [endsAt, expired, loadEndedOffer, refreshMyRentals, rentalReader]);

  // Verify access on server before turning to any page (no stale browser cache past access window)
  const goPage = useCallback(
    async (delta: number) => {
      if (!rentalReader || loading || expired) return;
      const next = Math.max(0, Math.min(Math.max(0, pages.length - 1), pageIdx + delta));
      if (next === pageIdx) return;

      try {
        const access = await checkRentalAccess(rentalReader.rentalId);
        const fresh = await fetchRentedContentUrl(access.contentUrl);
        setPages(fresh.pages);
        setEndsAt(access.endsAt);
        setSecondsLeft(access.secondsLeft);
        setDaysLeft(access.daysLeft);
        setWarnTomorrow(access.warnExpiringTomorrow);
        setTurnDir(delta > 0 ? 'next' : 'prev');
        setPageIdx(next);
      } catch {
        setExpired(true);
        setPages([]);
        void loadEndedOffer(rentalReader.book.id);
        void refreshMyRentals();
      }
    },
    [expired, loadEndedOffer, loading, pageIdx, pages.length, refreshMyRentals, rentalReader]
  );

  useEffect(() => {
    if (!rentalReader) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeRentalReader();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        void goPage(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        void goPage(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeRentalReader, goPage, rentalReader]);

  if (!rentalEnabled || !rentalReader) return null;

  const { book } = rentalReader;
  const currentPage = pages[pageIdx];
  const ebookFmt = book.formats.find((f) => f.type === 'ebook') || book.formats[0];

  return (
    <div
      className="fixed inset-0 z-[142] flex items-center justify-center p-4 md:p-8"
      style={{ background: 'rgba(18, 17, 16, 0.72)', backdropFilter: 'blur(10px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="rental-reader-title"
      onContextMenu={(e) => {
        e.preventDefault();
        showToast('Right-click save is disabled in the rental reader');
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeRentalReader();
      }}
    >
      <div
        className="w-full max-w-5xl rounded-3xl border overflow-hidden grid grid-cols-1 md:grid-cols-[40%_60%] max-h-[92dvh] overflow-y-auto md:overflow-hidden"
        style={{ background: 'var(--paper)', borderColor: 'var(--line)' }}
      >
        <div
          className="hidden md:flex flex-col items-center justify-center p-8 border-r relative"
          style={{ borderColor: 'var(--line)', background: 'var(--paper)' }}
        >
          <div style={{ perspective: '1200px' }}>
            <div
              className="mini3d"
              style={
                {
                  '--w': '210px',
                  '--h': '278px',
                  '--d': '18px',
                  transform: 'rotateY(-16deg) rotateX(4deg)'
                } as React.CSSProperties
              }
            >
              <Book3DMarkup book={book} imgWidth={900} />
            </div>
          </div>
          <h2 id="rental-reader-title" className="font-tight font-semibold text-2xl mt-6 text-center">
            {book.title}
          </h2>
          <p className="text-sm mt-1" style={{ color: 'var(--mute-aa)' }}>
            by {book.author.name} · Rented eBook
          </p>
        </div>

        <div className="flex flex-col justify-between p-5 md:p-8 min-h-[460px] md:min-h-[580px] reader-sheet-wrap overflow-y-auto">
          <div>
            {/* Top Rental Access Banner */}
            {!expired && endsAt && (
              <div
                className="mb-3 px-3.5 py-2 rounded-2xl border flex flex-wrap items-center justify-between gap-2 text-xs"
                style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
              >
                <span className="font-medium">
                  Rented until {formatRentalDateTime(endsAt)} · {daysLeft} {daysLeft === 1 ? 'day' : 'days'} left
                </span>
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={closeRentalReader}
                  className="w-7 h-7 rounded-full border flex items-center justify-center"
                  style={{ borderColor: 'var(--line)' }}
                  aria-label="Close rental reader"
                >
                  ×
                </button>
              </div>
            )}

            {expired && (
              <div className="flex justify-end mb-3">
                <button
                  ref={closeBtnRef}
                  type="button"
                  onClick={closeRentalReader}
                  className="w-9 h-9 rounded-full border flex items-center justify-center"
                  style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
                  aria-label="Close rental reader"
                >
                  ×
                </button>
              </div>
            )}

            {/* 24h Expiry Notice */}
            {!expired && warnTomorrow && (
              <div
                className="mb-3 px-3.5 py-2 rounded-2xl border flex items-center justify-between gap-2 text-xs"
                style={{ borderColor: '#d97706', background: 'rgba(245, 158, 11, 0.14)' }}
              >
                <span className="font-medium">Your rental ends tomorrow. Extend now.</span>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const offer = bookOffer || (await fetchBookRentalOffer(book.id));
                      const plan = offer.plans[0];
                      if (plan) {
                        closeRentalReader();
                        await queueRentOrExtend(book, plan.id, true);
                      }
                    } catch {
                      showToast('No active extension plans available');
                    }
                  }}
                  className="px-3 py-1 rounded-full font-medium"
                  style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                >
                  Extend now
                </button>
              </div>
            )}
          </div>

          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--mute-aa)' }}>
              Checking rental access…
            </div>
          ) : expired ? (
            <div
              className="reader-page-card flex-1 rounded-2xl border p-7 flex flex-col justify-between"
              style={{ borderColor: 'var(--line)' }}
            >
              <div className="space-y-2">
                <div className="text-xs uppercase tracking-widest" style={{ color: '#c93b2b' }}>
                  Rental Expired
                </div>
                <h3 className="font-tight font-semibold text-2xl">
                  Your rental has ended. Rent again or buy the eBook.
                </h3>
                <p className="text-sm" style={{ color: 'var(--mute-aa)' }}>
                  Your access window for {book.title} has closed. Pick a new rental plan or purchase permanent access.
                </p>
              </div>

              <div className="space-y-3 mt-6">
                {bookOffer?.plans && bookOffer.plans.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {bookOffer.plans.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={async () => {
                          closeRentalReader();
                          await queueRentOrExtend(book, p.id, true);
                        }}
                        className="h-10 px-4 rounded-full text-xs font-medium border"
                        style={{ borderColor: 'var(--ink)', background: 'var(--surface)' }}
                      >
                        Rent {p.durationDays}d · {formatMoney(p.pricePaise, 'INR')}
                      </button>
                    ))}
                  </div>
                )}

                {ebookFmt && (
                  <button
                    type="button"
                    onClick={async () => {
                      closeRentalReader();
                      await addToCart(book, ebookFmt.id);
                    }}
                    className="h-11 px-6 rounded-full text-sm font-medium"
                    style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                  >
                    Buy eBook · {formatMoney(ebookFmt.displayPriceMinor, currency)}
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div
              key={`rpage-${pageIdx}`}
              className={`reader-page-card flex-1 rounded-2xl border p-6 md:p-10 flex flex-col justify-between relative select-none ${
                turnDir === 'next' ? 'turn-next' : turnDir === 'prev' ? 'turn-prev' : ''
              }`}
              style={{ borderColor: 'var(--line)' }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                if (e.clientX - rect.left < rect.width * 0.42) void goPage(-1);
                else void goPage(1);
              }}
            >
              <div className="text-[11px] uppercase tracking-widest mb-4" style={{ color: 'var(--mute)', opacity: 0.72 }}>
                {watermark}
              </div>
              <div className="flex-1 whitespace-pre-line text-[15px] md:text-[16px] leading-[1.72]">
                {currentPage?.content || ''}
              </div>
              <div
                className="pt-4 mt-6 border-t flex items-center justify-between text-xs"
                style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}
              >
                <span>{book.title}</span>
                <span>Page {currentPage?.pageNumber || pageIdx + 1}</span>
              </div>
            </div>
          )}

          {!expired && pages.length > 0 && (
            <div className="flex items-center justify-between mt-4 pt-1">
              <button
                type="button"
                disabled={pageIdx === 0}
                onClick={() => void goPage(-1)}
                className="h-9 px-4 rounded-full text-xs font-medium border disabled:opacity-35"
                style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
              >
                ← Previous
              </button>
              <span className="text-xs" style={{ color: 'var(--mute-aa)' }}>
                {pageIdx + 1} of {pages.length} (seconds left: {secondsLeft}s)
              </span>
              <button
                type="button"
                disabled={pageIdx >= pages.length - 1}
                onClick={() => void goPage(1)}
                className="h-9 px-4 rounded-full text-xs font-medium border disabled:opacity-35"
                style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
              >
                Next →
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
