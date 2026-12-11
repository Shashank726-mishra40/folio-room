import React, { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { FolioPhysicsEngine, SEARCH_VIEW_ANGLES, Search3DItem, clamp } from '../physics/bookEngine';
import { BookDto, SupportedCurrency, coverUrl, formatMoney } from '../types';
import { RentalCardBadge } from '../features/rental/RentalCardBadge';
import { useRental } from '../features/rental/RentalContext';
import { Book3DMarkup } from './Book3DMarkup';

interface TopBarProps {
  engineRef?: React.MutableRefObject<FolioPhysicsEngine | null>;
  onSelectBookFromSearch?: (book: BookDto) => void;
  onSelectCategoryFromEmpty?: (cat: string) => void;
  onResetHome?: () => void;
}

function escapeRegExp(s: string) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normStr(s: string) {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export const TopBar: React.FC<TopBarProps> = ({
  engineRef,
  onSelectBookFromSearch,
  onSelectCategoryFromEmpty,
  onResetHome
}) => {
  const {
    theme,
    toggleTheme,
    currency,
    setCurrency,
    user,
    logout,
    books,
    cart,
    setCartOpen,
    setAuthOpen,
    shelfIds,
    toggleShelf,
    moveShelfToCart,
    openSampleReader,
    showToast,
    shelfBadgeRef,
    cartBadgeRef,
    shelfBump,
    cartBump,
    reducedMotion,
    focusedBookId
  } = useApp();

  const navigate = useNavigate();
  const location = useLocation();
  const isHome = location.pathname === '/';

  const [query, setQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState('');
  const [sortBy, setSortBy] = useState('relevance');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [showFilters, setShowFilters] = useState(false);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [results, setResults] = useState<BookDto[]>([]);
  const [selectedIdx, setSelectedIdx] = useState(-1);
  const [expandedBook, setExpandedBook] = useState<BookDto | null>(null);
  const [expandedView, setExpandedView] = useState<'front' | 'top' | 'bottom' | 'spine'>('front');
  const [isSmallScreen, setIsSmallScreen] = useState<boolean>(
    () => (typeof window !== 'undefined' ? window.innerWidth < 480 : false)
  );

  useEffect(() => {
    let t: number | null = null;
    const onResize = () => {
      if (t) window.clearTimeout(t);
      t = window.setTimeout(() => setIsSmallScreen(window.innerWidth < 480), 150);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      if (t) window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);
  const [rowViews, setRowViews] = useState<Record<string, 'front' | 'top' | 'bottom' | 'spine'>>({});

  const [shelfOpen, setShelfOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  const headerRef = useRef<HTMLElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchWrapRef = useRef<HTMLDivElement>(null);
  const shelfWrapRef = useRef<HTMLDivElement>(null);
  const accountWrapRef = useRef<HTMLDivElement>(null);
  const hoverTimersRef = useRef<Record<string, number>>({});
  const lastResultsRef = useRef<BookDto[]>([]);
  const searchSeqRef = useRef(0);
  const searchIntentRef = useRef(false);

  // Publish exact measured header height so Focus view, subpages & mobile search clear the top bar
  useEffect(() => {
    const el = headerRef.current;
    if (!el || typeof document === 'undefined') return;
    const syncHeight = () => {
      const h = Math.ceil(el.getBoundingClientRect().height);
      if (h > 0) document.documentElement.style.setProperty('--topbar-h', `${h}px`);
    };
    syncHeight();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncHeight);
    ro.observe(el);
    return () => ro.disconnect();
  }, [query, showFilters, user]);

  // Ensure search dropdown & filters close automatically when a book is focused
  useEffect(() => {
    if (!focusedBookId) return;
    searchIntentRef.current = false;
    searchSeqRef.current += 1;
    setDropdownOpen(false);
    setExpandedBook(null);
    setShowFilters(false);
  }, [focusedBookId]);

  const itemRefs = useRef<Map<string, Search3DItem>>(new Map());
  const expanded3DRef = useRef<Search3DItem>({
    bookIndex: 0,
    miniEl: null,
    shadowEl: null,
    view: 'front',
    rx: 0,
    ry: 0,
    vx: 0,
    vy: 0,
    tx: 0,
    ty: 0,
    dragging: false,
    userPicked: false
  });

  // Fallback local mini rAF loop when TopBar is used on subpages where HeroStage isn't mounted
  useEffect(() => {
    if (engineRef?.current || !dropdownOpen) return;
    let id: number;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = Math.min((now - last) / 1000, 0.033);
      last = now;
      const elapsed = now / 1000;
      const animateItem = (item: Search3DItem) => {
        if (!item.miniEl) return;
        if (item.dragging) {
          item.vx *= Math.pow(0.9, dt * 60);
          item.vy *= Math.pow(0.9, dt * 60);
        } else {
          let targetRy = item.ty;
          if (!reducedMotion && item.view === 'front' && !item.userPicked) {
            targetRy += Math.sin(elapsed * 1.15 + item.bookIndex * 0.9) * 12;
          }
          const subDt = dt / 4;
          for (let s = 0; s < 4; s++) {
            item.vx += ((item.tx - item.rx) * 160 - item.vx * 18) * subDt;
            item.vy += ((targetRy - item.ry) * 160 - item.vy * 18) * subDt;
            item.rx += item.vx * subDt;
            item.ry += item.vy * subDt;
          }
        }
        item.miniEl.style.transform = `rotateX(${item.rx.toFixed(2)}deg) rotateY(${item.ry.toFixed(2)}deg)`;
        item.miniEl.style.setProperty('--gx', (item.ry * 1.4).toFixed(2));
      };
      if (expandedBook) animateItem(expanded3DRef.current);
      itemRefs.current.forEach(animateItem);
      id = requestAnimationFrame(tick);
    };
    id = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(id);
  }, [dropdownOpen, engineRef, expandedBook, reducedMotion]);

  // Global `/` shortcut to focus search
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = document.activeElement?.tagName;
      if (e.key === '/' && tag !== 'INPUT' && tag !== 'TEXTAREA' && tag !== 'SELECT') {
        e.preventDefault();
        searchIntentRef.current = true;
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close dropdowns on outside click
  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
        setExpandedBook(null);
      }
      if (shelfWrapRef.current && !shelfWrapRef.current.contains(e.target as Node)) {
        setShelfOpen(false);
      }
      if (accountWrapRef.current && !accountWrapRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, []);

  // Fetch server-backed search results whenever query or filters change
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed && !formatFilter && !maxPriceFilter && sortBy === 'relevance') {
      setResults([]);
      setDropdownOpen(false);
      setExpandedBook(null);
      return;
    }

    const params = new URLSearchParams({ currency, limit: '6', sort: sortBy });
    if (trimmed) params.set('q', trimmed);
    if (formatFilter) params.set('format', formatFilter);
    if (maxPriceFilter) params.set('maxPrice', String(Number(maxPriceFilter) * 100));

    let cancelled = false;
    const seq = ++searchSeqRef.current;
    void apiFetch<{ items: BookDto[] }>(`/api/books?${params.toString()}`)
      .then((res) => {
        if (cancelled || seq !== searchSeqRef.current) return;
        lastResultsRef.current = res.items;
        setResults(res.items);
        setSelectedIdx(res.items.length ? 0 : -1);
        if (searchIntentRef.current) {
          setDropdownOpen(true);
        }
      })
      .catch(() => {
        if (cancelled || seq !== searchSeqRef.current) return;
        showToast('Search hiccup, try again');
        setResults(lastResultsRef.current);
      });

    return () => {
      cancelled = true;
    };
  }, [query, formatFilter, sortBy, maxPriceFilter, currency, showToast]);

  // Sync Search3DItems with PhysicsEngine
  useEffect(() => {
    if (!engineRef?.current) return;
    engineRef.current.searchItems = dropdownOpen ? [...itemRefs.current.values()] : [];
    engineRef.current.expandedItem = dropdownOpen && expandedBook ? expanded3DRef.current : null;
  }, [dropdownOpen, expandedBook, results, engineRef]);

  const setResultView = (bookId: string, view: 'front' | 'top' | 'bottom' | 'spine', manual: boolean) => {
    setRowViews((prev) => ({ ...prev, [bookId]: view }));
    const item = itemRefs.current.get(bookId);
    if (!item) return;
    item.view = view;
    if (manual) {
      if (hoverTimersRef.current[bookId]) window.clearInterval(hoverTimersRef.current[bookId]);
      item.userPicked = true;
    }
    const ang = SEARCH_VIEW_ANGLES[view];
    item.tx = ang.rx;
    item.ty = ang.ry;
  };

  const openBookTarget = (book: BookDto) => {
    searchIntentRef.current = false;
    searchSeqRef.current += 1;
    setDropdownOpen(false);
    setExpandedBook(null);
    setShowFilters(false);
    searchInputRef.current?.blur();
    if (isHome && onSelectBookFromSearch) {
      onSelectBookFromSearch(book);
    } else {
      navigate(`/books/${book.slug}`);
    }
  };

  const renderHighlight = (text: string) => {
    const q = query.trim();
    if (!q) return text;
    const nText = normStr(text);
    const nQ = normStr(q);
    const idx = nText.indexOf(nQ);
    if (idx === -1) return text;
    const before = text.slice(0, idx);
    const match = text.slice(idx, idx + q.length);
    const after = text.slice(idx + q.length);
    return (
      <>
        {before}
        <mark style={{ background: 'var(--mark-bg)', color: 'var(--mark-ink)' }} className="rounded px-0.5">
          {match}
        </mark>
        {after}
      </>
    );
  };

  const attachDrag = (item: Search3DItem, el: HTMLElement) => {
    let lastX = 0;
    let lastY = 0;
    let lastT = 0;

    const onDown = (e: PointerEvent) => {
      if ((e.target as HTMLElement).closest('button')) return;
      e.preventDefault();
      e.stopPropagation();
      el.setPointerCapture(e.pointerId);
      item.userPicked = true;
      item.dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = performance.now();
      item.vx = 0;
      item.vy = 0;
    };

    const onMove = (e: PointerEvent) => {
      if (!item.dragging) return;
      const now = performance.now();
      const dtMs = Math.max(4, now - lastT);
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      item.ry += dx * 0.85;
      item.rx = clamp(item.rx - dy * 0.85, -85, 85);
      item.ty = item.ry;
      item.tx = item.rx;
      item.vy = (dx / dtMs) * 16.67 * 18;
      item.vx = (-dy / dtMs) * 16.67 * 18;
      lastX = e.clientX;
      lastY = e.clientY;
      lastT = now;
    };

    const onUp = (e: PointerEvent) => {
      if (!item.dragging) return;
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      item.dragging = false;
    };

    el.onpointerdown = onDown;
    el.onpointermove = onMove;
    el.onpointerup = onUp;
    el.onpointercancel = onUp;
  };

  const { rentalEnabled, rentalCart } = useRental();
  const shelfBooks = books.filter((b) => shelfIds.includes(b.id));
  const cartCount =
    (cart?.items.reduce((sum, i) => sum + i.quantity, 0) || 0) + (rentalEnabled ? rentalCart.length : 0);

  const anyPopoverOpen = dropdownOpen || shelfOpen || accountMenuOpen;

  return (
    <header
      ref={headerRef}
      className={`site-topbar fixed top-0 left-0 right-0 py-3 md:py-5 flex flex-wrap items-center justify-between gap-2 md:grid md:grid-cols-[1fr_auto_1fr] md:items-start pointer-events-none ${
        anyPopoverOpen ? 'z-[70]' : 'z-40'
      }`}
    >
      {/* Left: Counter */}
      <div className="pointer-events-auto justify-self-start hidden lg:flex items-center gap-4 pt-2 focus-hide whitespace-nowrap shrink-0">
        <span className="text-[13px] font-medium whitespace-nowrap" style={{ color: 'var(--mute-aa)' }}>
          2,400 books · 186 curators
        </span>
      </div>

      {/* Center: Wordmark + Search Bar */}
      <div className="pointer-events-auto contents md:flex md:flex-col md:items-center md:gap-3">
        <button
          type="button"
          onClick={() => {
            setQuery('');
            setDropdownOpen(false);
            if (onResetHome) onResetHome();
            if (!isHome) navigate('/');
          }}
          className="font-tight font-bold text-[19px] sm:text-[21px] md:text-[25px] leading-[0.9] tracking-[-0.04em] text-left md:text-center px-1.5 py-1 rounded-lg shrink-0"
          aria-label="Folio Room — home"
        >
          <span className="block">Folio</span>
          <span className="block">Room</span>
        </button>

        <div ref={searchWrapRef} className="relative order-3 w-full md:order-none md:w-[340px] max-w-[calc(100vw-24px)] flex justify-center">
          <div
            className="ui-surface w-full flex items-center gap-2 h-[42px] pl-3.5 pr-2 rounded-full border shadow-sm"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', backdropFilter: 'blur(14px)' }}
          >
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" style={{ color: 'var(--mute-aa)' }} aria-hidden="true">
              <circle cx="11" cy="11" r="7.5" />
              <path d="M20 20l-3.8-3.8" />
            </svg>
            <input
              ref={searchInputRef}
              type="text"
              value={query}
              onChange={(e) => {
                searchIntentRef.current = true;
                setQuery(e.target.value);
              }}
              onFocus={() => {
                searchIntentRef.current = true;
                if (query.trim() || formatFilter || maxPriceFilter || showFilters) {
                  setDropdownOpen(true);
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  setQuery('');
                  setDropdownOpen(false);
                  setExpandedBook(null);
                  searchInputRef.current?.blur();
                  return;
                }
                if (!dropdownOpen) return;
                if (e.key === 'ArrowDown' && results.length) {
                  e.preventDefault();
                  const next = (selectedIdx + 1) % results.length;
                  setSelectedIdx(next);
                  const bk = results[next];
                  if (bk) {
                    const item = itemRefs.current.get(bk.id);
                    if (item) item.userPicked = false;
                    setResultView(bk.id, 'front', false);
                  }
                } else if (e.key === 'ArrowUp' && results.length) {
                  e.preventDefault();
                  const prev = (selectedIdx - 1 + results.length) % results.length;
                  setSelectedIdx(prev);
                  const bk = results[prev];
                  if (bk) {
                    const item = itemRefs.current.get(bk.id);
                    if (item) item.userPicked = false;
                    setResultView(bk.id, 'front', false);
                  }
                } else if (e.key === 'Enter' && selectedIdx >= 0 && results[selectedIdx]) {
                  e.preventDefault();
                  openBookTarget(results[selectedIdx]);
                }
              }}
              placeholder={isSmallScreen ? 'Search books' : 'Search 2,400 design books'}
              role="combobox"
              aria-label="Search 2,400 design books"
              aria-expanded={dropdownOpen}
              aria-controls="search-results-listbox"
              aria-activedescendant={selectedIdx >= 0 ? `search-opt-${selectedIdx}` : undefined}
              aria-autocomplete="list"
              className="flex-1 min-w-0 bg-transparent border-none outline-none text-[13.5px]"
              style={{ color: 'var(--ink)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  searchIntentRef.current = false;
                  searchSeqRef.current += 1;
                  setQuery('');
                  setDropdownOpen(false);
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="w-5 h-5 rounded-full text-xs flex items-center justify-center"
                style={{ background: 'var(--line)' }}
              >
                ×
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                searchIntentRef.current = true;
                setShowFilters((v) => !v);
                setDropdownOpen(true);
              }}
              aria-label="Toggle search filters"
              className="px-2 py-0.5 rounded-full text-[11px] font-medium border"
              style={{ borderColor: 'var(--line)', background: showFilters ? 'var(--btn-bg)' : 'var(--paper-2)', color: showFilters ? 'var(--btn-ink)' : 'var(--mute-aa)' }}
            >
              Filter
            </button>
            <kbd
              className="text-[11px] font-medium px-1.5 py-0.5 rounded border hidden sm:inline"
              style={{ borderColor: 'var(--line)', background: 'var(--paper-2)', color: 'var(--mute-aa)' }}
              aria-hidden="true"
            >
              /
            </kbd>
          </div>

          {/* 3D Search Results Dropdown / Mobile Bounded Drawer */}
          {dropdownOpen && (
            <div
              id="search-results-listbox"
              role="listbox"
              aria-label="Book search results"
              className="fixed left-2 right-2 md:left-1/2 md:right-auto md:-translate-x-1/2 top-[calc(var(--topbar-h,104px)+6px)] bottom-3 md:bottom-auto md:w-[min(510px,calc(100vw-32px))] max-h-[calc(100dvh-var(--topbar-h,104px)-20px)] md:max-h-[min(620px,calc(100dvh-var(--topbar-h,110px)-24px))] overflow-y-auto rounded-[22px] border p-3 shadow-2xl z-[80] box-border"
              style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)', backdropFilter: 'blur(18px)' }}
            >
              {/* Filter & Sort Controls */}
              {showFilters && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pb-3 mb-3 border-b text-xs" style={{ borderColor: 'var(--line)' }}>
                  <select
                    value={formatFilter}
                    onChange={(e) => {
                      searchIntentRef.current = true;
                      setFormatFilter(e.target.value);
                    }}
                    aria-label="Filter by format"
                    className="h-8 w-full min-w-0 px-2 rounded-lg border bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="">All Formats</option>
                    <option value="ebook">eBook</option>
                    <option value="paperback">Paperback</option>
                    <option value="hardcover">Hardcover</option>
                  </select>
                  <select
                    value={maxPriceFilter}
                    onChange={(e) => {
                      searchIntentRef.current = true;
                      setMaxPriceFilter(e.target.value);
                    }}
                    aria-label="Filter by max price"
                    className="h-8 w-full min-w-0 px-2 rounded-lg border bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="">Any Price</option>
                    <option value="1200">Under ₹1,200</option>
                    <option value="1500">Under ₹1,500</option>
                    <option value="2000">Under ₹2,000</option>
                  </select>
                  <select
                    value={sortBy}
                    onChange={(e) => {
                      searchIntentRef.current = true;
                      setSortBy(e.target.value);
                    }}
                    aria-label="Sort results"
                    className="h-8 w-full min-w-0 px-2 rounded-lg border bg-transparent"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <option value="relevance">Relevance</option>
                    <option value="price_asc">Price: Low–High</option>
                    <option value="price_desc">Price: High–Low</option>
                    <option value="newest">Newest</option>
                    <option value="rating">Top Rated</option>
                  </select>
                </div>
              )}

              {/* Expanded 260px 3D Preview above results */}
              {expandedBook && (
                <div className="flex flex-col items-center gap-3 pb-4 mb-3 border-b" style={{ borderColor: 'var(--line)' }}>
                  <div className="w-full flex items-center justify-between gap-2 min-w-0">
                    <button
                      type="button"
                      onClick={() => setExpandedBook(null)}
                      className="px-3 py-1 rounded-full border text-xs font-medium shrink-0 whitespace-nowrap"
                      style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                    >
                      Collapse ×
                    </button>
                    <div className="font-tight font-semibold text-sm truncate min-w-0 flex-1 text-center">{expandedBook.title}</div>
                    <button
                      type="button"
                      onClick={() => openBookTarget(expandedBook)}
                      className="px-3 py-1 rounded-full text-xs font-medium shrink-0 whitespace-nowrap"
                      style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                    >
                      Open book
                    </button>
                  </div>

                  <div
                    className="relative w-full h-[360px] grid place-items-center cursor-grab touch-none"
                    style={{ perspective: '1400px' }}
                    ref={(el) => {
                      if (el) attachDrag(expanded3DRef.current, el);
                    }}
                  >
                    <div
                      className="mini3d"
                      style={{ '--w': '260px' } as React.CSSProperties}
                      ref={(el) => {
                        expanded3DRef.current.miniEl = el;
                      }}
                    >
                      <Book3DMarkup book={expandedBook} imgWidth={300} />
                    </div>
                  </div>

                  <div className="inline-flex gap-1 p-1 rounded-full border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                    {(['front', 'top', 'bottom', 'spine'] as const).map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => {
                          setExpandedView(v);
                          const ang = SEARCH_VIEW_ANGLES[v];
                          expanded3DRef.current.view = v;
                          expanded3DRef.current.tx = ang.rx;
                          expanded3DRef.current.ty = ang.ry;
                          expanded3DRef.current.userPicked = true;
                        }}
                        className="px-3 py-1 rounded-full text-xs font-medium capitalize"
                        style={{
                          background: expandedView === v ? 'var(--btn-bg)' : 'transparent',
                          color: expandedView === v ? 'var(--btn-ink)' : 'var(--mute-aa)'
                        }}
                      >
                        {v}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Results Rows */}
              {results.length === 0 ? (
                <div className="py-6 text-center text-sm space-y-3" style={{ color: 'var(--mute-aa)' }}>
                  <p>No books match “{query}”. Try a category:</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    {['Typography', 'Branding', 'Posters', 'Layout'].map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => {
                          setQuery('');
                          setDropdownOpen(false);
                          onSelectCategoryFromEmpty?.(cat);
                        }}
                        className="px-3 py-1 rounded-full border text-xs font-medium"
                        style={{ borderColor: 'var(--line)', background: 'var(--paper-2)', color: 'var(--ink)' }}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {results.map((bk, idx) => {
                    const currentView = rowViews[bk.id] || 'front';
                    const isSelected = idx === selectedIdx;
                    return (
                      <div
                        key={bk.id}
                        id={`search-opt-${idx}`}
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => {
                          if (window.matchMedia('(hover: none)').matches || reducedMotion) return;
                          const item = itemRefs.current.get(bk.id);
                          if (item?.userPicked) return;
                          let step = 0;
                          setResultView(bk.id, 'top', false);
                          hoverTimersRef.current[bk.id] = window.setInterval(() => {
                            step += 1;
                            setResultView(bk.id, step % 2 === 1 ? 'bottom' : 'top', false);
                          }, 1600);
                        }}
                        onMouseLeave={() => {
                          if (hoverTimersRef.current[bk.id]) {
                            window.clearInterval(hoverTimersRef.current[bk.id]);
                          }
                          const item = itemRefs.current.get(bk.id);
                          if (!item?.userPicked) setResultView(bk.id, 'front', false);
                        }}
                        className={`grid grid-cols-[92px_minmax(0,1fr)] sm:grid-cols-[106px_minmax(0,1fr)] gap-3 p-2.5 rounded-2xl border transition min-w-0 box-border ${
                          isSelected ? 'scale-[1.01]' : ''
                        }`}
                        style={{
                          borderColor: isSelected ? 'var(--line)' : 'transparent',
                          background: isSelected ? 'var(--line)' : 'transparent'
                        }}
                      >
                        <div
                          className="relative w-[104px] h-[132px] grid place-items-center cursor-grab touch-none"
                          style={{ perspective: '900px' }}
                          ref={(el) => {
                            if (!el) return;
                            if (!itemRefs.current.has(bk.id)) {
                              itemRefs.current.set(bk.id, {
                                bookIndex: idx,
                                miniEl: null,
                                shadowEl: null,
                                view: 'front',
                                rx: 0,
                                ry: 0,
                                vx: 0,
                                vy: 0,
                                tx: 0,
                                ty: 0,
                                dragging: false,
                                userPicked: false
                              });
                            }
                            attachDrag(itemRefs.current.get(bk.id)!, el);
                          }}
                        >
                          <div
                            className="mini3d"
                            ref={(el) => {
                              const item = itemRefs.current.get(bk.id);
                              if (item) item.miniEl = el;
                            }}
                          >
                            <Book3DMarkup book={bk} imgWidth={120} lazy />
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedBook(bk);
                              setExpandedView(currentView);
                              const ang = SEARCH_VIEW_ANGLES[currentView];
                              expanded3DRef.current.view = currentView;
                              expanded3DRef.current.rx = ang.rx;
                              expanded3DRef.current.ry = ang.ry;
                              expanded3DRef.current.tx = ang.rx;
                              expanded3DRef.current.ty = ang.ry;
                            }}
                            aria-label={`Expand 3D preview of ${bk.title}`}
                            className="absolute top-0.5 right-0.5 w-6 h-6 rounded-full border flex items-center justify-center text-[11px]"
                            style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)' }}
                          >
                            ⤢
                          </button>
                        </div>

                        <div className="flex flex-col justify-between min-w-0">
                          <div>
                            <button
                              type="button"
                              onClick={() => openBookTarget(bk)}
                              className="text-left w-full"
                            >
                              <div className="font-tight font-semibold text-base line-clamp-2 wrap-anywhere">
                                {renderHighlight(bk.title)}
                              </div>
                              <div className="text-xs truncate wrap-anywhere" style={{ color: 'var(--mute-aa)' }}>
                                {renderHighlight(bk.author.name)} · {renderHighlight(bk.category)}
                              </div>
                            </button>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs" style={{ color: 'var(--mute-aa)' }}>
                              <span className="font-semibold no-price-break" style={{ color: 'var(--ink)' }}>
                                {bk.hasMultipleFormats ? 'from ' : ''}
                                {formatMoney(bk.defaultPriceMinor, currency)}
                              </span>
                              <span className="wrap-anywhere">
                                · ★ {bk.avgRating} · {bk.pages} pp. <RentalCardBadge bookId={bk.id} compact />
                              </span>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
                            <div className="inline-flex p-0.5 rounded-full border" style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}>
                              {(['front', 'top', 'bottom', 'spine'] as const).map((v) => (
                                <button
                                  key={v}
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setResultView(bk.id, v, true);
                                  }}
                                  className="px-2 py-0.5 rounded-full text-[11px] font-medium capitalize"
                                  style={{
                                    background: currentView === v ? 'var(--btn-bg)' : 'transparent',
                                    color: currentView === v ? 'var(--btn-ink)' : 'var(--mute-aa)'
                                  }}
                                >
                                  {v}
                                </button>
                              ))}
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                setDropdownOpen(false);
                                openSampleReader(bk);
                              }}
                              className="text-[11px] font-medium underline underline-offset-2"
                            >
                              Read sample
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: Currency, My Shelf, Cart, Account, Theme Toggle */}
      <div className="pointer-events-auto justify-self-end flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 shrink-0 max-w-full">
        <select
          value={currency}
          onChange={(e) => void setCurrency(e.target.value as SupportedCurrency)}
          aria-label="Currency selector"
          className="h-9 px-3 rounded-full border text-xs font-medium hidden sm:inline-flex items-center whitespace-nowrap shrink-0"
          style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
        >
          <option value="INR">INR ₹</option>
          <option value="USD">USD $</option>
          <option value="EUR">EUR €</option>
          <option value="GBP">GBP £</option>
        </select>

        {/* My Shelf */}
        <div ref={shelfWrapRef} className="relative shrink-0">
          <button
            type="button"
            onClick={() => setShelfOpen((v) => !v)}
            aria-expanded={shelfOpen}
            className="ui-surface h-9 sm:h-10 px-3 rounded-full border inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0"
            style={{ background: 'var(--surface)', borderColor: 'var(--line)', backdropFilter: 'blur(12px)' }}
          >
            <span className="hidden sm:inline">My Shelf</span>
            <span className="sm:hidden">Shelf</span>
            <span
              ref={shelfBadgeRef}
              className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold transition-transform duration-300 ${
                shelfBump ? 'scale-125' : ''
              }`}
              style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
            >
              {shelfBooks.length}
            </span>
          </button>

          {shelfOpen && (
            <div
              className="absolute top-[calc(100%+10px)] right-0 w-72 rounded-2xl border p-2.5 shadow-2xl z-[80]"
              style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)', backdropFilter: 'blur(18px)' }}
            >
              {shelfBooks.length === 0 ? (
                <div className="py-5 px-3 text-center text-xs" style={{ color: 'var(--mute-aa)' }}>
                  Your shelf is empty. Save books here while browsing.
                </div>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto">
                  {shelfBooks.map((bk) => (
                    <div key={bk.id} className="flex items-center gap-2 p-1.5 rounded-xl hover:bg-black/5">
                      <button
                        type="button"
                        onClick={() => {
                          setShelfOpen(false);
                          openBookTarget(bk);
                        }}
                        className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                      >
                        <div className="w-8 h-11 rounded overflow-hidden shrink-0" style={{ background: bk.cover }}>
                          <img
                            src={coverUrl(bk.coverId, 200)}
                            alt={`${bk.title} by ${bk.author.name} cover`}
                            loading="lazy"
                            decoding="async"
                            className="w-full h-full object-cover"
                          />
                        </div>
                        <div className="min-w-0">
                          <div className="font-tight font-semibold text-xs truncate">{bk.title}</div>
                          <div className="text-[11px]" style={{ color: 'var(--mute-aa)' }}>
                            {formatMoney(bk.defaultPriceMinor, currency)}
                          </div>
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => void moveShelfToCart(bk)}
                        className="px-2 py-1 rounded-full text-[11px] font-medium shrink-0"
                        style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
                      >
                        Move to cart
                      </button>
                      <button
                        type="button"
                        onClick={() => void toggleShelf(bk)}
                        aria-label={`Remove ${bk.title} from shelf`}
                        className="text-sm px-1"
                        style={{ color: 'var(--mute-aa)' }}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Cart Button */}
        <button
          type="button"
          onClick={() => setCartOpen(true)}
          aria-label="Open cart"
          className="ui-surface h-9 sm:h-10 px-3 rounded-full border inline-flex items-center gap-1.5 text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0"
          style={{ background: 'var(--surface)', borderColor: 'var(--line)', backdropFilter: 'blur(12px)' }}
        >
          <span>Cart</span>
          <span
            ref={cartBadgeRef}
            className={`min-w-[20px] h-5 px-1.5 rounded-full inline-flex items-center justify-center text-[11px] font-semibold transition-transform duration-300 ${
              cartBump ? 'scale-125' : ''
            }`}
            style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
          >
            {cartCount}
          </span>
        </button>

        {/* Account / Library / Author / Admin */}
        <div ref={accountWrapRef} className="relative">
          {user ? (
            <>
              <button
                type="button"
                onClick={() => setAccountMenuOpen((v) => !v)}
                className="ui-surface h-9 sm:h-10 px-3 rounded-full border text-xs font-medium max-w-[110px] truncate"
                style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
              >
                {user.name.split(' ')[0]}
              </button>
              {accountMenuOpen && (
                <div
                  className="absolute top-[calc(100%+10px)] right-0 w-48 rounded-2xl border p-1.5 shadow-2xl z-[80] flex flex-col gap-0.5 text-xs"
                  style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)' }}
                >
                  <Link
                    to="/library"
                    onClick={() => setAccountMenuOpen(false)}
                    className="px-3 py-2 rounded-xl hover:bg-black/5 font-medium"
                  >
                    My Library &amp; Orders
                  </Link>
                  {(user.role === 'author' || user.role === 'admin') && (
                    <Link
                      to="/author"
                      onClick={() => setAccountMenuOpen(false)}
                      className="px-3 py-2 rounded-xl hover:bg-black/5 font-medium"
                    >
                      Author Dashboard
                    </Link>
                  )}
                  {user.role === 'admin' && (
                    <Link
                      to="/admin"
                      onClick={() => setAccountMenuOpen(false)}
                      className="px-3 py-2 rounded-xl hover:bg-black/5 font-medium"
                    >
                      Admin Panel
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setAccountMenuOpen(false);
                      void logout();
                    }}
                    className="px-3 py-2 rounded-xl hover:bg-black/5 text-left"
                    style={{ color: 'var(--mute-aa)' }}
                  >
                    Sign Out
                  </button>
                </div>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="ui-surface h-9 sm:h-10 px-3 rounded-full border text-xs font-medium"
              style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
            >
              Sign in
            </button>
          )}
        </div>

        {/* Theme Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle dark and light theme"
          aria-pressed={theme === 'dark'}
          className="ui-surface w-9 h-9 sm:w-10 sm:h-10 rounded-full border grid place-items-center"
          style={{ background: 'var(--surface)', borderColor: 'var(--line)' }}
        >
          {theme === 'dark' ? (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <circle cx="12" cy="12" r="4" />
              <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
            </svg>
          ) : (
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" aria-hidden="true">
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
          )}
        </button>
      </div>
    </header>
  );
};
