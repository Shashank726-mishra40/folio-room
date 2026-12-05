import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from '../api/client';
import { BookDto, CartDto, SupportedCurrency, UserDto, coverUrl } from '../types';

export interface ReaderModalState {
  book: BookDto;
  mode: 'sample' | 'full';
}

interface AppContextValue {
  theme: 'light' | 'dark';
  toggleTheme: () => void;
  currency: SupportedCurrency;
  setCurrency: (next: SupportedCurrency) => Promise<void>;
  reducedMotion: boolean;
  user: UserDto | null;
  setUser: (u: UserDto | null) => void;
  logout: () => Promise<void>;
  books: BookDto[];
  refreshBooks: (cur?: SupportedCurrency) => Promise<void>;
  cart: CartDto | null;
  refreshCart: () => Promise<void>;
  addToCart: (book: BookDto, formatId: string, sourceEl?: HTMLElement | null) => Promise<void>;
  updateCartQty: (cartItemId: string, qty: number) => Promise<void>;
  removeCartItem: (cartItemId: string) => Promise<void>;
  applyCoupon: (code: string) => Promise<void>;
  shelfIds: string[];
  toggleShelf: (book: BookDto, sourceEl?: HTMLElement | null) => Promise<void>;
  moveShelfToCart: (book: BookDto) => Promise<void>;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  checkoutOpen: boolean;
  setCheckoutOpen: (open: boolean) => void;
  authOpen: boolean;
  setAuthOpen: (open: boolean) => void;
  aboutOpen: boolean;
  setAboutOpen: (open: boolean) => void;
  readerState: ReaderModalState | null;
  openSampleReader: (book: BookDto) => void;
  openFullReader: (book: BookDto) => void;
  closeReader: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
  shelfBadgeRef: React.RefObject<HTMLSpanElement>;
  cartBadgeRef: React.RefObject<HTMLSpanElement>;
  shelfBump: boolean;
  cartBump: boolean;
  focusedBookId: string | null;
  setFocusedBookId: (id: string | null) => void;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
  );
  const [currency, setCurrencyState] = useState<SupportedCurrency>('INR');
  const [reducedMotion, setReducedMotion] = useState(
    () => window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const [user, setUser] = useState<UserDto | null>(null);
  const [books, setBooks] = useState<BookDto[]>([]);
  const [cart, setCart] = useState<CartDto | null>(null);
  const [shelfIds, setShelfIds] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('folio_shelf') || '[]');
      return Array.isArray(saved) ? saved : [];
    } catch {
      return [];
    }
  });

  const [cartOpen, setCartOpen] = useState(false);
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [aboutOpen, setAboutOpen] = useState(false);
  const [readerState, setReaderState] = useState<ReaderModalState | null>(null);
  const [focusedBookId, setFocusedBookId] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [shelfBump, setShelfBump] = useState(false);
  const [cartBump, setCartBump] = useState(false);

  const toastTimer = useRef<number | null>(null);
  const shelfBadgeRef = useRef<HTMLSpanElement>(null);
  const cartBadgeRef = useRef<HTMLSpanElement>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2200);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => {
      setReducedMotion(mq.matches);
      document.body.classList.toggle('reduced-motion', mq.matches);
    };
    sync();
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('folio_theme', next);
      } catch {}
      return next;
    });
  }, []);

  const refreshBooks = useCallback(
    async (cur?: SupportedCurrency) => {
      const activeCur = cur || currency;
      const data = await apiFetch<{ items: BookDto[] }>(`/api/books?currency=${activeCur}&limit=50`);
      setBooks(data.items);
    },
    [currency]
  );

  const refreshCart = useCallback(async () => {
    const data = await apiFetch<CartDto>(`/api/cart?currency=${currency}`);
    setCart(data);
  }, [currency]);

  const syncShelfFromServer = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: Array<{ book_id: string }> }>('/api/shelf');
      const ids = data.items.map((i) => i.book_id);
      setShelfIds(ids);
      localStorage.setItem('folio_shelf', JSON.stringify(ids));
    } catch {
      // Guest user keeps localStorage shelf
    }
  }, []);

  useEffect(() => {
    void (async () => {
      try {
        const [me, booksRes, cartRes] = await Promise.all([
          apiFetch<{ user: UserDto | null }>('/api/auth/me'),
          apiFetch<{ items: BookDto[] }>('/api/books?currency=INR&limit=50'),
          apiFetch<CartDto>('/api/cart?currency=INR')
        ]);
        setUser(me.user);
        setBooks(booksRes.items);
        setCart(cartRes);
        if (cartRes.currency) setCurrencyState(cartRes.currency);
        if (me.user) {
          await syncShelfFromServer();
        }
      } catch (err) {
        console.error(err);
      }
    })();
  }, [syncShelfFromServer]);

  const setCurrency = useCallback(
    async (next: SupportedCurrency) => {
      setCurrencyState(next);
      try {
        const updatedCart = await apiFetch<CartDto>('/api/cart/currency', {
          method: 'PATCH',
          json: { currency: next }
        });
        setCart(updatedCart);
      } catch {}
      await refreshBooks(next);
    },
    [refreshBooks]
  );

  const runCoverFly = useCallback(
    (book: BookDto, sourceEl: HTMLElement | null | undefined, targetEl: HTMLElement | null, onDone: () => void) => {
      if (reducedMotion || !sourceEl || !targetEl) {
        onDone();
        return;
      }
      const startRect = sourceEl.getBoundingClientRect();
      const targetRect = targetEl.getBoundingClientRect();
      if (!startRect.width || !targetRect.width) {
        onDone();
        return;
      }

      const clone = document.createElement('div');
      clone.className = 'fly-clone';
      clone.style.width = `${startRect.width}px`;
      clone.style.height = `${startRect.height}px`;
      clone.style.left = `${startRect.left}px`;
      clone.style.top = `${startRect.top}px`;
      clone.style.backgroundColor = book.cover;
      clone.innerHTML = `<img src="${coverUrl(book.coverId, 300)}" alt="${book.title} by ${book.author.name} cover" />`;
      document.body.appendChild(clone);

      const sx = startRect.left + startRect.width / 2;
      const sy = startRect.top + startRect.height / 2;
      const tx = targetRect.left + targetRect.width / 2;
      const ty = targetRect.top + targetRect.height / 2;
      const arcHeight = Math.min(sy, ty) - 120;
      const startTime = performance.now();
      const duration = 900;

      const tick = (now: number) => {
        const raw = Math.max(0, Math.min(1, (now - startTime) / duration));
        const ease = 1 - Math.pow(1 - raw, 3);
        const inv = 1 - ease;
        const cx = (sx + tx) * 0.5;
        const x = inv * inv * sx + 2 * inv * ease * cx + ease * ease * tx;
        const y = inv * inv * sy + 2 * inv * ease * arcHeight + ease * ease * ty;
        const scale = 1 - 0.92 * ease;
        const rot = ease * 340;
        const op = raw > 0.85 ? 1 - (raw - 0.85) / 0.15 : 1;
        clone.style.transform = `translate3d(${x - sx}px, ${y - sy}px, 0) rotate(${rot}deg) scale(${scale})`;
        clone.style.opacity = `${op}`;

        if (raw < 1) {
          requestAnimationFrame(tick);
        } else {
          clone.remove();
          onDone();
        }
      };
      requestAnimationFrame(tick);
    },
    [reducedMotion]
  );

  const addToCart = useCallback(
    async (book: BookDto, formatId: string, sourceEl?: HTMLElement | null) => {
      try {
        const updated = await apiFetch<CartDto>('/api/cart/items', {
          method: 'POST',
          json: { bookId: book.id, formatId, quantity: 1 }
        });
        setCart(updated);
        runCoverFly(book, sourceEl, cartBadgeRef.current, () => {
          setCartBump(true);
          window.setTimeout(() => setCartBump(false), 320);
        });
        showToast(`Added "${book.title}" to cart`);
      } catch (err: any) {
        showToast(err.message || 'Could not add to cart');
      }
    },
    [runCoverFly, showToast]
  );

  const updateCartQty = useCallback(
    async (cartItemId: string, quantity: number) => {
      try {
        const updated = await apiFetch<CartDto>(`/api/cart/items/${cartItemId}`, {
          method: 'PATCH',
          json: { quantity }
        });
        setCart(updated);
      } catch (err: any) {
        showToast(err.message || 'Could not update quantity');
      }
    },
    [showToast]
  );

  const removeCartItem = useCallback(
    async (cartItemId: string) => {
      const updated = await apiFetch<CartDto>(`/api/cart/items/${cartItemId}`, {
        method: 'DELETE'
      });
      setCart(updated);
    },
    []
  );

  const applyCoupon = useCallback(
    async (code: string) => {
      try {
        const updated = await apiFetch<CartDto>('/api/cart/coupon', {
          method: 'POST',
          json: { code }
        });
        setCart(updated);
        showToast(code ? `Coupon ${code.toUpperCase()} applied` : 'Coupon cleared');
      } catch (err: any) {
        showToast(err.message || 'Coupon invalid');
      }
    },
    [showToast]
  );

  const toggleShelf = useCallback(
    async (book: BookDto, sourceEl?: HTMLElement | null) => {
      const exists = shelfIds.includes(book.id);
      const next = exists ? shelfIds.filter((id) => id !== book.id) : [...shelfIds, book.id];
      setShelfIds(next);
      try {
        localStorage.setItem('folio_shelf', JSON.stringify(next));
      } catch {}

      if (user) {
        try {
          if (exists) {
            await apiFetch(`/api/shelf/${book.id}`, { method: 'DELETE' });
          } else {
            await apiFetch(`/api/shelf/${book.id}`, { method: 'POST' });
          }
        } catch {}
      }

      if (!exists) {
        runCoverFly(book, sourceEl, shelfBadgeRef.current, () => {
          setShelfBump(true);
          window.setTimeout(() => setShelfBump(false), 320);
        });
        showToast('Saved to My Shelf');
      } else {
        showToast('Removed from My Shelf');
      }
    },
    [runCoverFly, shelfIds, showToast, user]
  );

  const moveShelfToCart = useCallback(
    async (book: BookDto) => {
      const ebookFmt = book.formats.find((f) => f.type === 'ebook') || book.formats[0];
      if (!ebookFmt) return;
      if (user) {
        try {
          const updated = await apiFetch<CartDto>(`/api/shelf/${book.id}/move-to-cart`, {
            method: 'POST',
            json: { formatId: ebookFmt.id }
          });
          setCart(updated);
          const nextShelf = shelfIds.filter((id) => id !== book.id);
          setShelfIds(nextShelf);
          localStorage.setItem('folio_shelf', JSON.stringify(nextShelf));
          setCartBump(true);
          window.setTimeout(() => setCartBump(false), 320);
          showToast(`Moved "${book.title}" to cart`);
          return;
        } catch (err: any) {
          showToast(err.message || 'Could not move to cart');
          return;
        }
      }
      await addToCart(book, ebookFmt.id);
      const nextShelf = shelfIds.filter((id) => id !== book.id);
      setShelfIds(nextShelf);
      localStorage.setItem('folio_shelf', JSON.stringify(nextShelf));
    },
    [addToCart, shelfIds, showToast, user]
  );

  const logout = useCallback(async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    await refreshCart();
    showToast('Signed out');
  }, [refreshCart, showToast]);

  const openSampleReader = useCallback((book: BookDto) => {
    setReaderState({ book, mode: 'sample' });
  }, []);

  const openFullReader = useCallback((book: BookDto) => {
    setReaderState({ book, mode: 'full' });
  }, []);

  const closeReader = useCallback(() => {
    setReaderState(null);
  }, []);

  return (
    <AppContext.Provider
      value={{
        theme,
        toggleTheme,
        currency,
        setCurrency,
        reducedMotion,
        user,
        setUser,
        logout,
        books,
        refreshBooks,
        cart,
        refreshCart,
        addToCart,
        updateCartQty,
        removeCartItem,
        applyCoupon,
        shelfIds,
        toggleShelf,
        moveShelfToCart,
        cartOpen,
        setCartOpen,
        checkoutOpen,
        setCheckoutOpen,
        authOpen,
        setAuthOpen,
        aboutOpen,
        setAboutOpen,
        readerState,
        openSampleReader,
        openFullReader,
        closeReader,
        toast,
        showToast,
        shelfBadgeRef,
        cartBadgeRef,
        shelfBump,
        cartBump,
        focusedBookId,
        setFocusedBookId
      }}
    >
      {children}
    </AppContext.Provider>
  );
};

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
