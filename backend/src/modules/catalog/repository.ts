import type { DbConnection } from '../../db/client.js';

function foldAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export function findMatchRanges(text: string, term: string): Array<{ start: number; end: number }> {
  const foldedText = foldAccents(text);
  const foldedTerm = foldAccents(term).trim();
  if (!foldedTerm) return [];
  const ranges: Array<{ start: number; end: number }> = [];
  let startIndex = 0;
  while (startIndex < foldedText.length) {
    const idx = foldedText.indexOf(foldedTerm, startIndex);
    if (idx === -1) break;
    ranges.push({ start: idx, end: idx + foldedTerm.length });
    startIndex = idx + foldedTerm.length;
  }
  return ranges;
}

export class CatalogRepository {
  constructor(private readonly db: DbConnection) {}

  listCategories() {
    return this.db
      .prepare('SELECT id, slug, name, sort_order AS sortOrder FROM categories ORDER BY sort_order ASC')
      .all() as Array<{ id: string; slug: string; name: string; sortOrder: number }>;
  }

  loadAllPublishedRows(includeRentals: boolean) {
    const rows = this.db
      .prepare(
        `SELECT
           b.id, b.slug, b.title, b.year, b.pages, b.edition, b.curator_score, b.note,
           b.cover_key, b.spine_colour, b.endpaper_colour, b.accent_colour, b.published_at,
           c.id AS category_id, c.slug AS category_slug, c.name AS category_name,
           a.id AS author_id, a.display_name AS author_display_name, a.is_verified AS author_verified,
           COALESCE((SELECT AVG(r.rating) FROM reviews r WHERE r.book_id = b.id AND r.status = 'approved'), 0) AS rating_avg,
           COALESCE((SELECT COUNT(*) FROM reviews r WHERE r.book_id = b.id AND r.status = 'approved'), 0) AS review_count
         FROM books b
         JOIN categories c ON c.id = b.category_id
         JOIN authors a ON a.id = b.author_id
         WHERE b.status = 'published' AND b.deleted_at IS NULL`,
      )
      .all() as Array<any>;

    const formatStmt = this.db.prepare(
      `SELECT id, type, price_paise AS pricePaise, currency, stock
       FROM book_formats WHERE book_id = ? AND is_active = 1 ORDER BY price_paise ASC`,
    );
    const rentalPlanStmt = includeRentals
      ? this.db.prepare(
          `SELECT rp.duration_days AS durationDays, rp.price_paise AS pricePaise
           FROM rental_offers ro
           JOIN rental_plans rp ON rp.offer_id = ro.id
           WHERE ro.book_id = ? AND ro.is_enabled = 1 AND rp.is_active = 1
           ORDER BY rp.price_paise ASC, rp.duration_days ASC`,
        )
      : null;

    return rows.map((row) => {
      const formats = formatStmt.all(row.id) as Array<{
        id: string;
        type: 'hardcover' | 'paperback' | 'ebook';
        pricePaise: number;
        currency: string;
        stock: number | null;
      }>;
      const minPricePaise = formats.length > 0 ? Math.min(...formats.map((f) => f.pricePaise)) : 0;
      const rentalPlans = rentalPlanStmt
        ? (rentalPlanStmt.all(row.id) as Array<{ durationDays: number; pricePaise: number }>)
        : [];
      const numericScore = row.curator_score !== null ? Number(row.curator_score) : null;
      return {
        id: row.id as string,
        slug: row.slug as string,
        title: row.title as string,
        year: row.year as number,
        pages: row.pages as number,
        edition: row.edition as string | null,
        curatorScore: Number.isFinite(numericScore) ? numericScore : null,
        note: row.note as string,
        coverUrl: row.cover_key as string | null,
        spineColour: row.spine_colour as string,
        endpaperColour: row.endpaper_colour as string,
        accentColour: row.accent_colour as string | null,
        publishedAt: row.published_at as string | null,
        category: {
          id: row.category_id as string,
          slug: row.category_slug as string,
          name: row.category_name as string,
        },
        author: {
          id: row.author_id as string,
          displayName: row.author_display_name as string,
          verified: Boolean(row.author_verified),
        },
        formats,
        minPricePaise,
        ratingAvg: Math.round(Number(row.rating_avg ?? 0) * 100) / 100,
        reviewCount: Number(row.review_count ?? 0),
        ...(includeRentals && rentalPlans.length > 0
          ? {
              rentFrom: rentalPlans[0],
              rentDurations: rentalPlans,
            }
          : {}),
      };
    });
  }

  findPublishedBySlug(slug: string, includeRentals: boolean) {
    const row = this.db
      .prepare(
        `SELECT
           b.*,
           c.id AS category_id, c.slug AS category_slug, c.name AS category_name,
           a.id AS author_id, a.display_name AS author_display_name, a.bio AS author_bio,
           a.avatar_key AS author_avatar_url, a.is_verified AS author_verified
         FROM books b
         JOIN categories c ON c.id = b.category_id
         JOIN authors a ON a.id = b.author_id
         WHERE b.slug = ? AND b.status = 'published' AND b.deleted_at IS NULL`,
      )
      .get(slug) as any | undefined;
    if (!row) return null;

    const formats = this.db
      .prepare(
        `SELECT id, type, price_paise AS pricePaise, currency, stock
         FROM book_formats WHERE book_id = ? AND is_active = 1 ORDER BY price_paise ASC`,
      )
      .all(row.id);

    const samples = this.db
      .prepare(
        'SELECT page_number AS pageNumber FROM book_samples WHERE book_id = ? ORDER BY page_number ASC',
      )
      .all(row.id);

    const ratingSummary = this.db
      .prepare(
        `SELECT COALESCE(AVG(rating), 0) AS avgRating, COUNT(*) AS count
         FROM reviews WHERE book_id = ? AND status = 'approved'`,
      )
      .get(row.id) as { avgRating: number; count: number };

    const rentalPlans = includeRentals
      ? (this.db
          .prepare(
            `SELECT rp.id, rp.duration_days AS durationDays, rp.price_paise AS pricePaise, rp.currency
             FROM rental_offers ro
             JOIN rental_plans rp ON rp.offer_id = ro.id
             WHERE ro.book_id = ? AND ro.is_enabled = 1 AND rp.is_active = 1
             ORDER BY rp.duration_days ASC`,
          )
          .all(row.id) as Array<{ id: string; durationDays: number; pricePaise: number; currency: string }>)
      : [];

    const numericScore = row.curator_score !== null ? Number(row.curator_score) : null;

    return {
      id: row.id,
      slug: row.slug,
      title: row.title,
      year: row.year,
      pages: row.pages,
      edition: row.edition,
      curatorScore: Number.isFinite(numericScore) ? numericScore : null,
      note: row.note,
      coverUrl: row.cover_key,
      spineColour: row.spine_colour,
      endpaperColour: row.endpaper_colour,
      accentColour: row.accent_colour,
      publishedAt: row.published_at,
      category: { id: row.category_id, slug: row.category_slug, name: row.category_name },
      author: {
        id: row.author_id,
        displayName: row.author_display_name,
        bio: row.author_bio,
        avatarUrl: row.author_avatar_url,
        verified: Boolean(row.author_verified),
      },
      formats,
      samples,
      ratingAvg: Math.round(Number(ratingSummary.avgRating ?? 0) * 100) / 100,
      reviewCount: Number(ratingSummary.count ?? 0),
      ...(includeRentals && rentalPlans.length > 0
        ? {
            rentFrom: { pricePaise: rentalPlans[0]!.pricePaise, durationDays: rentalPlans[0]!.durationDays },
            rentalPlans,
          }
        : {}),
    };
  }
}
