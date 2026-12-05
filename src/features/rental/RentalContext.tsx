import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { getRentalFlagFromHeaders, subscribeRentalFlag } from '../../api/client';
import { useApp } from '../../context/AppContext';
import { BookDto } from '../../types';
import {
  addToRentalCart,
  fetchMyRentals,
  fetchPublicOffers,
  fetchRentalCart,
  removeFromRentalCart
} from './rentalApi';
import { RentalCartItemDto, RentalOfferDto, RentalRecordDto } from './types';

export type RentalCheckoutMode = 'store' | 'rental' | 'combined';

export interface ActiveRentalReaderTarget {
  rentalId: string;
  book: BookDto;
}

interface PendingRentReturn {
  bookId: string;
  planId: string;
}

interface RentalContextValue {
  rentalEnabled: boolean;
  offersByBookId: Record<string, RentalOfferDto>;
  refreshOffers: () => Promise<void>;
  myRentals: {
    active: RentalRecordDto[];
    past: RentalRecordDto[];
    pending: RentalRecordDto[];
  };
  refreshMyRentals: () => Promise<void>;
  rentalCart: RentalCartItemDto[];
  rentalCartTotals: {
    subtotalMinor: number;
    taxMinor: number;
    totalMinor: number;
  } | null;
  refreshRentalCart: () => Promise<void>;
  queueRentOrExtend: (book: BookDto, planId: string, openDrawer?: boolean) => Promise<boolean>;
  removeRentalLine: (cartItemId: string) => Promise<void>;
  checkoutMode: RentalCheckoutMode;
  setCheckoutMode: (m: RentalCheckoutMode) => void;
  rentalReader: ActiveRentalReaderTarget | null;
  openRentalReader: (rentalId: string, book: BookDto) => void;
  closeRentalReader: () => void;
  pendingRentReturn: PendingRentReturn | null;
  clearPendingRentReturn: () => void;
}

const RentalContext = createContext<RentalContextValue | null>(null);

export const RentalProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, currency, setAuthOpen, setCartOpen, setFocusedBookId, showToast } = useApp();

  const [rentalEnabled, setRentalEnabled] = useState<boolean>(() => getRentalFlagFromHeaders());
  const [offersByBookId, setOffersByBookId] = useState<Record<string, RentalOfferDto>>({});
  const [myRentals, setMyRentals] = useState<{
    active: RentalRecordDto[];
    past: RentalRecordDto[];
    pending: RentalRecordDto[];
  }>({ active: [], past: [], pending: [] });
  const [rentalCart, setRentalCart] = useState<RentalCartItemDto[]>([]);
  const [rentalCartTotals, setRentalCartTotals] = useState<{
    subtotalMinor: number;
    taxMinor: number;
    totalMinor: number;
  } | null>(null);
  const [checkoutMode, setCheckoutMode] = useState<RentalCheckoutMode>('store');
  const [rentalReader, setRentalReader] = useState<ActiveRentalReaderTarget | null>(null);
  const [pendingRentReturn, setPendingRentReturn] = useState<PendingRentReturn | null>(null);

  useEffect(() => {
    return subscribeRentalFlag((enabled) => {
      setRentalEnabled(enabled);
    });
  }, []);

  const refreshOffers = useCallback(async () => {
    if (!rentalEnabled) return;
    try {
      const offers = await fetchPublicOffers();
      setOffersByBookId(offers);
    } catch {
      // ignore
    }
  }, [rentalEnabled]);

  const refreshMyRentals = useCallback(async () => {
    if (!rentalEnabled || !user) {
      setMyRentals({ active: [], past: [], pending: [] });
      return;
    }
    try {
      const res = await fetchMyRentals();
      setMyRentals(res);
    } catch {
      // ignore
    }
  }, [rentalEnabled, user]);

  const refreshRentalCart = useCallback(async () => {
    if (!rentalEnabled || !user) {
      setRentalCart([]);
      setRentalCartTotals(null);
      return;
    }
    try {
      const res = await fetchRentalCart(currency);
      setRentalCart(res.items);
      setRentalCartTotals(res.pricing);
    } catch {
      // ignore
    }
  }, [currency, rentalEnabled, user]);

  useEffect(() => {
    if (!rentalEnabled) {
      setOffersByBookId({});
      setMyRentals({ active: [], past: [], pending: [] });
      setRentalCart([]);
      setRentalCartTotals(null);
      return;
    }
    void refreshOffers();
  }, [rentalEnabled, refreshOffers]);

  useEffect(() => {
    if (!rentalEnabled) return;
    void refreshMyRentals();
    void refreshRentalCart();
  }, [rentalEnabled, user, currency, refreshMyRentals, refreshRentalCart]);

  // If user just signed in after clicking Rent on a plan while unauthenticated,
  // focus back on that same book & pre-select their plan cleanly.
  useEffect(() => {
    if (!rentalEnabled || !user || !pendingRentReturn) return;
    setFocusedBookId(pendingRentReturn.bookId);
    showToast('Signed in — complete your selected rental plan below');
  }, [pendingRentReturn, rentalEnabled, setFocusedBookId, showToast, user]);

  const queueRentOrExtend = useCallback(
    async (book: BookDto, planId: string, openDrawer = true): Promise<boolean> => {
      if (!rentalEnabled) return false;
      if (!user) {
        setPendingRentReturn({ bookId: book.id, planId });
        showToast('Please sign in first to rent this book');
        setAuthOpen(true);
        return false;
      }
      try {
        const res = await addToRentalCart(book.id, planId);
        await refreshRentalCart();
        setCheckoutMode('rental');
        showToast(res.mode === 'extend' ? `Rental extension added for "${book.title}"` : `Rental plan added for "${book.title}"`);
        if (openDrawer) setCartOpen(true);
        return true;
      } catch (err: any) {
        showToast(err.message || 'Unable to add rental plan');
        return false;
      }
    },
    [refreshRentalCart, rentalEnabled, setAuthOpen, setCartOpen, showToast, user]
  );

  const removeRentalLine = useCallback(
    async (cartItemId: string) => {
      if (!rentalEnabled) return;
      await removeFromRentalCart(cartItemId);
      await refreshRentalCart();
      showToast('Removed rental from bag');
    },
    [refreshRentalCart, rentalEnabled, showToast]
  );

  const openRentalReader = useCallback((rentalId: string, book: BookDto) => {
    setRentalReader({ rentalId, book });
  }, []);

  const closeRentalReader = useCallback(() => {
    setRentalReader(null);
  }, []);

  const clearPendingRentReturn = useCallback(() => {
    setPendingRentReturn(null);
  }, []);

  return (
    <RentalContext.Provider
      value={{
        rentalEnabled,
        offersByBookId,
        refreshOffers,
        myRentals,
        refreshMyRentals,
        rentalCart,
        rentalCartTotals,
        refreshRentalCart,
        queueRentOrExtend,
        removeRentalLine,
        checkoutMode,
        setCheckoutMode,
        rentalReader,
        openRentalReader,
        closeRentalReader,
        pendingRentReturn,
        clearPendingRentReturn
      }}
    >
      {children}
    </RentalContext.Provider>
  );
};

export function useRental(): RentalContextValue {
  const ctx = useContext(RentalContext);
  if (!ctx) {
    throw new Error('useRental must be used inside RentalProvider');
  }
  return ctx;
}
