import { apiFetch } from '../../api/client';
import { SupportedCurrency } from '../../types';
import {
  AuthorRentalsResponse,
  RentalAccessDto,
  RentalCartItemDto,
  RentalOfferDto,
  RentalRecordDto
} from './types';

export async function fetchPublicOffers(): Promise<Record<string, RentalOfferDto>> {
  const res = await apiFetch<{ offers: Record<string, RentalOfferDto> }>('/api/rentals/offers');
  return res.offers || {};
}

export async function fetchBookRentalOffer(bookId: string): Promise<RentalOfferDto> {
  return apiFetch<RentalOfferDto>(`/api/books/${bookId}/rental-offer`);
}

export async function fetchAuthorBookRentalOffer(bookId: string): Promise<{
  bookId: string;
  bookTitle: string;
  bookStatus: string;
  hasActiveEbook: boolean;
  isEnabled: boolean;
  plans: any[];
}> {
  return apiFetch(`/api/author/books/${bookId}/rental-offer`);
}

export async function putAuthorRentalOffer(
  bookId: string,
  payload: {
    isEnabled: boolean;
    plans: Array<{ id?: string; durationDays: number; pricePaise: number; isActive: boolean }>;
  }
) {
  return apiFetch(`/api/author/books/${bookId}/rental-offer`, {
    method: 'PUT',
    json: payload
  });
}

export async function fetchAuthorRentals(page = 1): Promise<AuthorRentalsResponse> {
  return apiFetch<AuthorRentalsResponse>(`/api/author/rentals?page=${page}&limit=15`);
}

export async function fetchRentalCart(
  currency: SupportedCurrency = 'INR',
  country = 'IN',
  state = 'MH'
): Promise<{
  items: RentalCartItemDto[];
  pricing: {
    subtotalMinor: number;
    taxMinor: number;
    taxBreakdown: { cgstMinor: number; sgstMinor: number; igstMinor: number };
    totalMinor: number;
    currency: SupportedCurrency;
  };
}> {
  return apiFetch(
    `/api/rentals/cart?currency=${currency}&country=${encodeURIComponent(country)}&state=${encodeURIComponent(state)}`
  );
}

export async function addToRentalCart(bookId: string, planId: string) {
  return apiFetch<{ ok: boolean; mode: 'rent' | 'extend'; targetRentalId: string | null }>('/api/rentals/cart', {
    method: 'POST',
    json: { bookId, planId }
  });
}

export async function removeFromRentalCart(cartItemId: string) {
  return apiFetch<{ ok: boolean }>(`/api/rentals/cart/${cartItemId}`, {
    method: 'DELETE'
  });
}

export async function checkoutRentalCart(payload: {
  gateway: 'razorpay' | 'stripe';
  paymentMethod?: string;
  currency: SupportedCurrency;
  includeStoreCart: boolean;
  couponCode?: string | null;
  shippingCountry: string;
  shippingState?: string | null;
  shippingAddress?: any;
}) {
  return apiFetch('/api/rentals/checkout', {
    method: 'POST',
    json: payload
  });
}

export async function cancelPendingRental(rentalId: string) {
  return apiFetch(`/api/rentals/${rentalId}/cancel`, { method: 'POST' });
}

export async function fetchMyRentals(): Promise<{
  active: RentalRecordDto[];
  past: RentalRecordDto[];
  pending: RentalRecordDto[];
}> {
  return apiFetch('/api/rentals/me');
}

export async function checkRentalAccess(rentalId: string): Promise<RentalAccessDto> {
  return apiFetch<RentalAccessDto>(`/api/rentals/${rentalId}/access`);
}

export async function readRentedBook(rentalId: string): Promise<{
  rentalId: string;
  bookId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  secondsLeft: number;
  daysLeft: number;
  warnExpiringTomorrow: boolean;
  contentUrl: string;
  watermark: string;
  pages: Array<{ pageNumber: number; content: string }>;
}> {
  return apiFetch(`/api/rentals/${rentalId}/read`);
}

export async function fetchRentedContentUrl(contentUrl: string) {
  return apiFetch<{
    rentalId: string;
    endsAt: string;
    secondsLeft: number;
    pages: Array<{ pageNumber: number; content: string }>;
  }>(contentUrl);
}

export async function fetchAdminRentals(): Promise<{ rentals: any[] }> {
  return apiFetch('/api/admin/rentals');
}

export async function adminRefundRental(rentalId: string, prorated: boolean, reason: string) {
  return apiFetch(`/api/admin/rentals/${rentalId}/refund`, {
    method: 'POST',
    json: { prorated, reason }
  });
}
