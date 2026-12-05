export type CatalogSort = 'featured' | 'newest' | 'price_asc' | 'price_desc' | 'rating';

export interface CatalogQueryFilters {
  category?: string;
  format?: 'hardcover' | 'paperback' | 'ebook';
  year?: number;
  authorId?: string;
  minPricePaise?: number;
  maxPricePaise?: number;
  rentable?: boolean;
  q?: string;
  sort: CatalogSort;
  cursor?: string;
  limit: number;
}

export interface CatalogBookCard {
  id: string;
  slug: string;
  title: string;
  year: number;
  pages: number;
  edition: string | null;
  curatorScore: number | null;
  note: string;
  coverUrl: string | null;
  spineColour: string;
  endpaperColour: string;
  accentColour: string | null;
  publishedAt: string | null;
  category: { id: string; slug: string; name: string };
  author: { id: string; displayName: string; verified: boolean };
  formats: Array<{
    id: string;
    type: 'hardcover' | 'paperback' | 'ebook';
    pricePaise: number;
    currency: string;
    stock: number | null;
  }>;
  minPricePaise: number;
  ratingAvg: number;
  reviewCount: number;
  rentFrom?: { pricePaise: number; durationDays: number };
  rentDurations?: Array<{ durationDays: number; pricePaise: number }>;
}
