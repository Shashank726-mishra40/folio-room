export interface LibraryPurchasedBookDto {
  bookId: string;
  slug: string;
  title: string;
  pages: number;
  coverUrl: string | null;
  spineColour: string;
  downloadCount: number;
  downloadLimit: number;
  grantedAt: string;
}

export interface LibraryRentalDto {
  id: string;
  bookId: string;
  bookSlug: string;
  bookTitle: string;
  planId: string;
  chainId: string;
  durationDays: number;
  status: 'pending_payment' | 'active' | 'expired' | 'refunded' | 'cancelled';
  pricePaise: number;
  currency: string;
  startsAt: string | null;
  endsAt: string | null;
  remainingSeconds: number;
}
