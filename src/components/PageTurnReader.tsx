import React, { useCallback, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { SamplePageDto, formatMoney } from '../types';
import { Book3DMarkup } from './Book3DMarkup';

export const PageTurnReader: React.FC = () => {
  const {
    readerState,
    closeReader,
    addToCart,
    toggleShelf,
    shelfIds,
    currency,
    showToast
  } = useApp();

  const [pages, setPages] = useState<SamplePageDto[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pageIdx, setPageIdx] = useState(0); // pageIdx === pages.length shows the End Card (in sample mode)
  const [turnDir, setTurnDir] = useState<'next' | 'prev' | null>(null);
  const [announcement, setAnnouncement] = useState('');

  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const touchStartX = useRef<number | null>(null);
  const prevFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!readerState) return;
    prevFocusedRef.current = document.activeElement as HTMLElement | null;
    setLoading(true);
    setError(null);
    setPageIdx(0);
    setTurnDir(null);

    const endpoint =
      readerState.mode === 'sample'
        ? `/api/books/${readerState.book.id}/samples`
        : `/api/library/${readerState.book.id}/read`;

    void apiFetch<{ pages: SamplePageDto[] }>(endpoint)
      .then((res) => {
        setPages(res.pages);
        if (res.pages.length) {
          setAnnouncement(
            readerState.mode === 'sample'
              ? `Sample: 1 of ${res.pages.length} pages`
              : `Page 1 of ${res.pages.length}`
          );
        }
      })
      .catch((err: any) => {
        setError(err.message || 'Unable to load pages.');
      })
      .finally(() => {
        setLoading(false);
        requestAnimationFrame(() => closeBtnRef.current?.focus());
      });

    return () => {
      prevFocusedRef.current?.focus?.();
    };
  }, [readerState]);

  const maxIndex = readerState?.mode === 'sample' ? pages.length : Math.max(0, pages.length - 1);

  const goPage = useCallback(
    (delta: number) => {
      if (!readerState || loading) return;
      setPageIdx((prev) => {
        const next = Math.max(0, Math.min(maxIndex, prev + delta));
        if (next === prev) return prev;
        setTurnDir(delta > 0 ? 'next' : 'prev');
        if (readerState.mode === 'sample' && next === pages.length) {
          setAnnouncement('End of sample preview.');
        } else {
          setAnnouncement(
            readerState.mode === 'sample'
              ? `Sample: ${next + 1} of ${pages.length} pages`
              : `Page ${next + 1} of ${pages.length}`
          );
        }
        return next;
      });
    },
    [loading, maxIndex, pages.length, readerState]
  );

  useEffect(() => {
    if (!readerState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeReader();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        goPage(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        goPage(-1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [closeReader, goPage, readerState]);

  if (!readerState) return null;

  const { book, mode } = readerState;
  const isEndCard = mode === 'sample' && pageIdx === pages.length && pages.length > 0;
  const currentPage = pages[pageIdx];
  const progressPct =
    pages.length > 0 ? Math.min(100, Math.round(((Math.min(pageIdx + 1, pages.length)) / pages.length) * 100)) : 0;

  const ebookFormat = book.formats.find((f) => f.type === 'ebook') || book.formats[0];
  const onShelf = shelfIds.includes(book.id);

  return (
    <div
      className="fixed inset-0 z-[140] flex items-center justify-center p-4 md:p-8"
      style={{ background: 'rgba(18, 17, 16, 0.72)', backdropFilter: 'blur(10px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="reader-book-title"
      onContextMenu={(e) => {
        if (mode === 'full') {
          e.preventDefault();
          showToast('Right-click save is disabled in the reader');
        }
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) closeReader();
      }}
    >
      <div
        className="w-full max-w-5xl rounded-3xl border overflow-hidden grid grid-cols-1 md:grid-cols-[40%_60%] max-h-[92dvh] overflow-y-auto md:overflow-hidden"
        style={{ background: 'var(--paper)', borderColor: 'var(--line)' }}
      >
        {/* Left: Book stays visible at ~40% width on desktop */}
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
          <h2 id="reader-book-title" className="font-tight font-semibold text-2xl mt-6 text-center">
            {book.title}
          </h2>
          <p className="text-sm mt-1" style={{ color: 'var(--mute-aa)' }}>
            by {book.author.name} · {book.pages} pages
          </p>
        </div>

        {/* Right: Page-turn reader */}
        <div className="flex flex-col justify-between p-5 md:p-8 min-h-[460px] md:min-h-[580px] reader-sheet-wrap">
          <div className="flex items-center justify-between gap-4 mb-3">
            <div className="text-xs font-medium uppercase tracking-wider" style={{ color: 'var(--mute)' }}>
              {mode === 'sample'
                ? `Sample: ${Math.min(pageIdx + 1, Math.max(1, pages.length))} of ${pages.length} pages`
                : `Digital Edition · Page ${pageIdx + 1} of ${pages.length}`}
            </div>
            <button
              ref={closeBtnRef}
              type="button"
              onClick={closeReader}
              className="w-9 h-9 rounded-full flex items-center justify-center text-sm font-medium border"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)', color: 'var(--ink)' }}
              aria-label="Close reader"
            >
              ×
            </button>
          </div>

          {/* Thin progress line */}
          <div className="w-full h-[2px] rounded-full overflow-hidden mb-4" style={{ background: 'var(--line)' }}>
            <div
              className="h-full transition-all duration-300"
              style={{ width: `${progressPct}%`, background: 'var(--ink)' }}
            />
          </div>

          <div aria-live="polite" className="sr-only">
            {announcement}
          </div>

          {/* Interactive Page Surface */}
          {loading ? (
            <div className="flex-1 flex items-center justify-center text-sm" style={{ color: 'var(--mute-aa)' }}>
              Loading pages…
            </div>
          ) : error ? (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 text-center">
              <p className="text-sm">{error}</p>
              <button
                type="button"
                onClick={closeReader}
                className="px-4 py-2 rounded-full text-sm font-medium"
                style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
              >
                Back to book
              </button>
            </div>
          ) : isEndCard ? (
            <div
              key="end-card"
              className={`reader-page-card flex-1 rounded-2xl border p-7 md:p-10 flex flex-col justify-between ${
                turnDir === 'next' ? 'turn-next' : turnDir === 'prev' ? 'turn-prev' : ''
              }`}
              style={{ borderColor: 'var(--line)' }}
            >
              <div>
                <div className="text-xs uppercase tracking-widest mb-3" style={{ color: 'var(--mute-aa)' }}>
                  End of preview
                </div>
                <h3 className="font-tight font-semibold text-2xl md:text-3xl leading-tight mb-3">
                  That&apos;s the sample. Add to shelf to keep reading.
                </h3>
                <p className="text-sm leading-relaxed mb-6" style={{ color: 'var(--mute-aa)' }}>
                  Unlock all {book.pages} pages of <strong>{book.title}</strong> by {book.author.name}, or save it to your shelf for later.
                </p>
                {ebookFormat && (
                  <div className="text-xl font-tight font-semibold mb-6">
                    eBook Edition: {formatMoney(ebookFormat.displayPriceMinor, currency)}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap gap-3">
                {ebookFormat && (
                  <button
                    type="button"
                    onClick={() => {
                      void addToCart(book, ebookFormat.id);
                      closeReader();
                    }}
                    className="h-11 px-6 rounded-full text-sm font-medium"
                    style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                  >
                    Add to cart
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void toggleShelf(book)}
                  className="h-11 px-5 rounded-full text-sm font-medium border"
                  style={{ borderColor: 'var(--line)', color: 'var(--ink)' }}
                >
                  {onShelf ? 'On your shelf ✓' : 'Add to shelf'}
                </button>
                <button
                  type="button"
                  onClick={closeReader}
                  className="h-11 px-5 rounded-full text-sm font-medium border"
                  style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}
                >
                  Back to book
                </button>
              </div>
            </div>
          ) : (
            <div
              key={`page-${pageIdx}`}
              className={`reader-page-card flex-1 rounded-2xl border p-6 md:p-10 flex flex-col justify-between relative select-none ${
                turnDir === 'next' ? 'turn-next' : turnDir === 'prev' ? 'turn-prev' : ''
              }`}
              style={{ borderColor: 'var(--line)' }}
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                const relX = e.clientX - rect.left;
                if (relX < rect.width * 0.42) goPage(-1);
                else goPage(1);
              }}
              onTouchStart={(e) => {
                touchStartX.current = e.touches[0]?.clientX ?? null;
              }}
              onTouchEnd={(e) => {
                if (touchStartX.current === null) return;
                const dx = (e.changedTouches[0]?.clientX ?? touchStartX.current) - touchStartX.current;
                touchStartX.current = null;
                if (dx < -40) goPage(1);
                else if (dx > 40) goPage(-1);
              }}
            >
              {mode === 'sample' && (
                <div
                  className="text-[11px] uppercase tracking-widest mb-4 select-none"
                  style={{ color: 'var(--mute)', opacity: 0.72 }}
                >
                  Folio Room sample
                </div>
              )}

              <div className="flex-1 whitespace-pre-line text-[15px] md:text-[16px] leading-[1.72] font-normal">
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

          {/* Bottom Navigation */}
          <div className="flex items-center justify-between mt-4 pt-1">
            <button
              type="button"
              disabled={pageIdx === 0}
              onClick={() => goPage(-1)}
              className="h-9 px-4 rounded-full text-xs font-medium border disabled:opacity-35"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
            >
              ← Previous
            </button>
            <span className="text-xs hidden sm:inline" style={{ color: 'var(--mute-aa)' }}>
              Click page halves, swipe, or use ← / →
            </span>
            <button
              type="button"
              disabled={pageIdx >= maxIndex}
              onClick={() => goPage(1)}
              className="h-9 px-4 rounded-full text-xs font-medium border disabled:opacity-35"
              style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
