export interface RentalPlanDto {
  id: string;
  durationDays: number;
  pricePaise: number;
  perDayPaise: number;
  perDayLabel: string;
  isActive: boolean;
  hasActiveRentals?: boolean;
}

export interface RentalOfferDto {
  bookId: string;
  isEnabled: boolean;
  minPricePaise: number | null;
  minDurationDays: number | null;
  plans: RentalPlanDto[];
}

export interface RentalCartItemDto {
  id: string;
  bookId: string;
  planId: string;
  title: string;
  slug: string;
  coverId: string;
  coverColor: string;
  authorName: string;
  durationDays: number;
  pricePaise: number;
  perDayLabel: string;
  isExtension: boolean;
  targetRentalId: string | null;
  currentEndsAt: string | null;
  previewStartsAt: string;
  previewEndsAt: string;
}

export interface RentalRecordDto {
  id: string;
  bookId: string;
  title: string;
  slug: string;
  coverId: string;
  coverColor: string;
  authorName: string;
  durationDays: number;
  pricePaise: number;
  startsAt?: string | null;
  endsAt?: string | null;
  secondsLeft?: number;
  daysLeft?: number;
  warnExpiringTomorrow?: boolean;
  pendingExpiresAt?: string | null;
  orderId?: string | null;
  status: 'pending_payment' | 'active' | 'ended' | 'cancelled' | 'refunded';
}

export interface RentalAccessDto {
  allowed: boolean;
  rentalId: string;
  bookId: string;
  startsAt: string;
  endsAt: string;
  secondsLeft: number;
  daysLeft: number;
  warnExpiringTomorrow: boolean;
  contentUrl: string;
}

export interface AuthorRentalRowDto {
  id: string;
  date: string;
  readerName: string;
  bookId: string;
  bookTitle: string;
  planId: string;
  durationDays: number;
  grossPaise: number;
  commissionPercent: number;
  commissionPaise: number;
  netPaise: number;
  status: string;
}

export interface AuthorRentalsResponse {
  items: AuthorRentalRowDto[];
  total: number;
  page: number;
  limit: number;
  commissionPercent: number;
  totals: {
    currentMonthGrossPaise: number;
    currentMonthCommissionPaise: number;
    currentMonthNetPaise: number;
    allTimeGrossPaise: number;
    allTimeCommissionPaise: number;
    allTimeNetPaise: number;
  };
}

export function formatRentalDateTime(iso: string | null | undefined, timeZone = 'Asia/Kolkata'): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const resolvedTz =
    (typeof Intl !== 'undefined' && Intl.DateTimeFormat().resolvedOptions().timeZone) || timeZone || 'Asia/Kolkata';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: resolvedTz || 'Asia/Kolkata'
    }).format(d);
  } catch {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Asia/Kolkata'
    }).format(d);
  }
}

export function formatCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  return `${m}m ${sec}s`;
}
