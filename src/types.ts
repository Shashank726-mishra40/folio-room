export type SupportedCurrency = 'INR' | 'USD' | 'EUR' | 'GBP';

export interface FormatDto {
  id: string;
  type: 'ebook' | 'paperback' | 'hardcover';
  priceMinor: number;
  salePriceMinor: number | null;
  effectiveMinor: number;
  displayPriceMinor: number;
  displayOriginalMinor: number | null;
  currency: SupportedCurrency;
  stock: number | null;
  isActive: boolean;
}

export interface BookDto {
  id: string;
  slug: string;
  title: string;
  category: 'Layout' | 'Posters' | 'Branding' | 'Typography';
  year: number;
  pages: number;
  edition: string;
  score: string;
  scoreTenths: number;
  note: string;
  coverId: string;
  coverImage: string;
  cover: string;
  spine: string;
  end: string;
  baseTilt: number;
  featuredOrder: number | null;
  author: {
    id: string;
    name: string;
    slug: string;
    bio: string;
    verified: boolean;
  };
  formats: FormatDto[];
  defaultPriceMinor: number;
  defaultOriginalMinor: number | null;
  hasMultipleFormats: boolean;
  avgRating: number;
  reviewCount: number;
}

export interface UserDto {
  id: string;
  name: string;
  email: string;
  role: 'reader' | 'author' | 'admin';
  authorId?: string | null;
}

export interface CartItemDto {
  id: string;
  bookId: string;
  formatId: string;
  formatType: 'ebook' | 'paperback' | 'hardcover';
  title: string;
  slug: string;
  authorName: string;
  coverId: string;
  coverImage: string;
  coverColor: string;
  spineColor: string;
  stock: number | null;
  quantity: number;
  unitPriceMinor: number;
  lineTotalMinor: number;
}

export interface CartDto {
  id: string;
  currency: SupportedCurrency;
  couponCode: string | null;
  couponError: string | null;
  hasPhysical: boolean;
  items: CartItemDto[];
  subtotalMinor: number;
  discountMinor: number;
  taxMinor: number;
  cgstMinor: number;
  sgstMinor: number;
  igstMinor: number;
  totalMinor: number;
}

export interface SamplePageDto {
  pageNumber: number;
  content: string;
}

export function coverUrl(coverId: string, w = 900): string {
  const png = `https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_${coverId}.png`;
  return `https://images.higgs.ai/?default=1&output=webp&url=${encodeURIComponent(png)}&w=${w}&q=85`;
}

export function formatMoney(minor: number, currency: SupportedCurrency = 'INR'): string {
  const locale = currency === 'INR' ? 'en-IN' : currency === 'GBP' ? 'en-GB' : 'en-US';
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    maximumFractionDigits: minor % 100 === 0 ? 0 : 2
  }).format(minor / 100);
}

export function contrastInk(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return '#141414';
  const r = parseInt(h.slice(0, 2), 16);
  const g = parseInt(h.slice(2, 4), 16);
  const b = parseInt(h.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.56 ? '#141414' : '#f4f1ea';
}
