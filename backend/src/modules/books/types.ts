export type BookStatus = 'draft' | 'in_review' | 'published' | 'archived';
export type BookFormatType = 'hardcover' | 'paperback' | 'ebook';
export type BookFileKind = 'ebook_pdf' | 'sample_pdf' | 'cover_image';

export interface BookRecord {
  id: string;
  author_id: string;
  category_id: string;
  title: string;
  slug: string;
  year: number;
  pages: number;
  edition: string;
  curator_score: string;
  note: string;
  cover_key: string;
  spine_colour: string;
  endpaper_colour: string;
  accent_colour: string | null;
  status: BookStatus;
  rejection_reason: string | null;
  published_at: string | null;
  deleted_at: string | null;
  search_vector: string | null;
  created_at: string;
  updated_at: string;
}

export interface BookFormatRecord {
  id: string;
  book_id: string;
  type: BookFormatType;
  price_paise: number;
  currency: 'INR' | 'USD' | 'EUR';
  stock: number | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

export interface BookFileRecord {
  id: string;
  book_id: string;
  kind: BookFileKind;
  storage_key: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  uploaded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface SamplePageRecord {
  id: string;
  book_id: string;
  page_number: number;
  content: string;
  watermark_text: string;
  created_at: string;
  updated_at: string;
}
