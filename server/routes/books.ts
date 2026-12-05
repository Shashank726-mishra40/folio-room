import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { DbInstance, getPlatformSettings, normalizeSearch } from '../db.js';
import { SUPPORTED_CURRENCIES, SupportedCurrency } from '../config.js';
import { convertInrMinor, effectiveFormatPriceMinor } from '../domain/pricing.js';
import { requireAuth } from '../middleware/auth.js';
import { randomId } from '../crypto.js';

export interface HydratedBook {
  id: string;
  slug: string;
  title: string;
  category: string;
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
  formats: Array<{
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
  }>;
  defaultPriceMinor: number;
  defaultOriginalMinor: number | null;
  hasMultipleFormats: boolean;
  avgRating: number;
  reviewCount: number;
}

export function hydrateBooks(
  db: DbInstance,
  currency: SupportedCurrency = 'INR',
  onlyPublished = true
): HydratedBook[] {
  const settings = getPlatformSettings(db);
  const where = onlyPublished ? `WHERE b.status = 'published'` : '';
  const rows = db
    .prepare(
      `SELECT b.*, a.display_name AS author_name, a.slug AS author_slug, a.bio AS author_bio, a.verified AS author_verified
       FROM books b
       JOIN authors a ON a.id = b.author_id
       ${where}
       ORDER BY COALESCE(b.featured_order, 9999) ASC, b.created_at DESC`
    )
    .all() as Array<Record<string, any>>;

  const formatsAll = db
    .prepare('SELECT * FROM formats WHERE is_active = 1')
    .all() as Array<Record<string, any>>;
  const reviewStats = db
    .prepare(
      `SELECT book_id, AVG(rating) AS avg_rating, COUNT(*) AS cnt
       FROM reviews WHERE status = 'approved' GROUP BY book_id`
    )
    .all() as Array<{ book_id: string; avg_rating: number; cnt: number }>;

  const formatMap = new Map<string, Array<Record<string, any>>>();
  for (const f of formatsAll) {
    if (!formatMap.has(f.book_id)) formatMap.set(f.book_id, []);
    formatMap.get(f.book_id)!.push(f);
  }
  const reviewMap = new Map(reviewStats.map((r) => [r.book_id, r]));

  return rows.map((b) => {
    const rawFormats = formatMap.get(b.id) || [];
    const formats = rawFormats
      .map((f) => {
        const effInr = effectiveFormatPriceMinor({
          id: f.id,
          bookId: f.book_id,
          type: f.type,
          priceMinor: f.price_minor,
          salePriceMinor: f.sale_price_minor,
          stock: f.stock,
          isActive: Boolean(f.is_active)
        });
        const displayPriceMinor = convertInrMinor(effInr, currency, settings.fxRates);
        const displayOriginalMinor =
          f.sale_price_minor && f.sale_price_minor < f.price_minor
            ? convertInrMinor(f.price_minor, currency, settings.fxRates)
            : null;
        return {
          id: f.id as string,
          type: f.type as 'ebook' | 'paperback' | 'hardcover',
          priceMinor: f.price_minor as number,
          salePriceMinor: (f.sale_price_minor as number | null) ?? null,
          effectiveMinor: effInr,
          displayPriceMinor,
          displayOriginalMinor,
          currency,
          stock: (f.stock as number | null) ?? null,
          isActive: Boolean(f.is_active)
        };
      })
      .sort((a, c) => {
        const order = { ebook: 0, paperback: 1, hardcover: 2 };
        return order[a.type] - order[c.type];
      });

    const defaultFormat =
      formats.find((f) => f.type === 'ebook') || formats[0] || null;
    const rev = reviewMap.get(b.id);
    const avgRating = rev ? Number(rev.avg_rating.toFixed(1)) : b.curator_score / 10;

    return {
      id: b.id,
      slug: b.slug,
      title: b.title,
      category: b.category,
      year: b.year,
      pages: b.pages,
      edition: b.edition,
      score: (b.curator_score / 10).toFixed(1),
      scoreTenths: b.curator_score,
      note: b.note,
      coverId: b.cover_id,
      coverImage: b.cover_image,
      cover: b.cover_color,
      spine: b.spine_color,
      end: b.endpaper_color,
      baseTilt: b.base_tilt,
      featuredOrder: b.featured_order ?? null,
      author: {
        id: b.author_id,
        name: b.author_name,
        slug: b.author_slug,
        bio: b.author_bio,
        verified: Boolean(b.author_verified)
      },
      formats,
      defaultPriceMinor: defaultFormat ? defaultFormat.displayPriceMinor : 0,
      defaultOriginalMinor: defaultFormat ? defaultFormat.displayOriginalMinor : null,
      hasMultipleFormats: formats.length > 1,
      avgRating,
      reviewCount: rev ? rev.cnt : 0
    };
  });
}

export function createBooksRouter(db: DbInstance): Router {
  const router = Router();

  const sampleRateLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many sample requests. Please pause a moment before continuing.' }
  });

  router.get('/books', (req, res) => {
    const rawCurrency = String(req.query.currency || 'INR').toUpperCase();
    const currency: SupportedCurrency = SUPPORTED_CURRENCIES.includes(rawCurrency as SupportedCurrency)
      ? (rawCurrency as SupportedCurrency)
      : 'INR';

    const settings = getPlatformSettings(db);
    let items = hydrateBooks(db, currency, true);

    const q = typeof req.query.q === 'string' ? normalizeSearch(req.query.q.trim()) : '';
    const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
    const format = typeof req.query.format === 'string' ? req.query.format.trim() : '';
    const author = typeof req.query.author === 'string' ? normalizeSearch(req.query.author.trim()) : '';
    const year = req.query.year ? Number(req.query.year) : null;
    const minRating = req.query.minRating ? Number(req.query.minRating) : null;
    const minPrice = req.query.minPrice ? Number(req.query.minPrice) : null;
    const maxPrice = req.query.maxPrice ? Number(req.query.maxPrice) : null;
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'relevance';
    const cursor = typeof req.query.cursor === 'string' ? req.query.cursor : '';
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 24)));

    if (q) {
      items = items.filter((b) =>
        normalizeSearch(`${b.title} ${b.author.name} ${b.category} ${b.note}`).includes(q)
      );
    }
    if (category) {
      items = items.filter((b) => b.category.toLowerCase() === category.toLowerCase());
    }
    if (format) {
      items = items.filter((b) => b.formats.some((f) => f.type === format && f.isActive));
    }
    if (author) {
      items = items.filter(
        (b) =>
          normalizeSearch(b.author.name).includes(author) ||
          b.author.slug === author
      );
    }
    if (year) {
      items = items.filter((b) => b.year === year);
    }
    if (minRating !== null && !Number.isNaN(minRating)) {
      items = items.filter((b) => b.avgRating >= minRating);
    }
    if (minPrice !== null && !Number.isNaN(minPrice)) {
      items = items.filter((b) => b.defaultPriceMinor >= minPrice);
    }
    if (maxPrice !== null && !Number.isNaN(maxPrice)) {
      items = items.filter((b) => b.defaultPriceMinor <= maxPrice);
    }

    if (sort === 'price_asc') {
      items.sort((a, b) => a.defaultPriceMinor - b.defaultPriceMinor);
    } else if (sort === 'price_desc') {
      items.sort((a, b) => b.defaultPriceMinor - a.defaultPriceMinor);
    } else if (sort === 'newest') {
      items.sort((a, b) => b.year - a.year || a.title.localeCompare(b.title));
    } else if (sort === 'rating') {
      items.sort((a, b) => b.avgRating - a.avgRating || b.scoreTenths - a.scoreTenths);
    }

    const total = items.length;
    let startIdx = 0;
    if (cursor) {
      const idx = items.findIndex((b) => b.id === cursor);
      if (idx !== -1) startIdx = idx + 1;
    }
    const page = items.slice(startIdx, startIdx + limit);
    const nextCursor =
      startIdx + limit < items.length && page.length > 0 ? page[page.length - 1].id : null;

    res.json({
      items: page,
      total,
      nextCursor,
      currency,
      fxRates: settings.fxRates
    });
  });

  router.get('/books/:slug', (req, res) => {
    const rawCurrency = String(req.query.currency || 'INR').toUpperCase();
    const currency: SupportedCurrency = SUPPORTED_CURRENCIES.includes(rawCurrency as SupportedCurrency)
      ? (rawCurrency as SupportedCurrency)
      : 'INR';

    const all = hydrateBooks(db, currency, true);
    const book = all.find((b) => b.slug === req.params.slug || b.id === req.params.slug);
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }

    const reviews = db
      .prepare(
        `SELECT r.id, r.rating, r.text, r.verified_purchase, r.author_reply, r.created_at, u.name AS user_name
         FROM reviews r
         JOIN users u ON u.id = r.user_id
         WHERE r.book_id = ? AND r.status = 'approved'
         ORDER BY r.created_at DESC`
      )
      .all(book.id);

    res.json({ book, reviews });
  });

  router.get('/books/:id/samples', sampleRateLimiter, (req, res) => {
    const book = db
      .prepare('SELECT id, title, slug, pages, status FROM books WHERE id = ? OR slug = ?')
      .get(req.params.id, req.params.id) as
      | { id: string; title: string; slug: string; pages: number; status: string }
      | undefined;

    if (!book || book.status !== 'published') {
      res.status(404).json({ error: 'Sample not available.' });
      return;
    }

    const pages = db
      .prepare(
        `SELECT page_number, content
         FROM samples
         WHERE book_id = ? AND is_preview = 1 AND page_number <= 3
         ORDER BY page_number ASC`
      )
      .all(book.id) as Array<{ page_number: number; content: string }>;

    res.json({
      bookId: book.id,
      title: book.title,
      watermark: 'Folio Room sample',
      totalBookPages: book.pages,
      totalSamplePages: pages.length,
      pages: pages.map((p) => ({
        pageNumber: p.page_number,
        content: p.content
      }))
    });
  });

  router.get('/authors/:slug', (req, res) => {
    const author = db
      .prepare('SELECT id, display_name, slug, bio, avatar, verified FROM authors WHERE slug = ?')
      .get(req.params.slug) as Record<string, any> | undefined;

    if (!author) {
      res.status(404).json({ error: 'Author not found.' });
      return;
    }

    const books = hydrateBooks(db, 'INR', true).filter((b) => b.author.id === author.id);
    res.json({
      author: {
        id: author.id,
        name: author.display_name,
        slug: author.slug,
        bio: author.bio,
        avatar: author.avatar,
        verified: Boolean(author.verified)
      },
      books
    });
  });

  const reviewSchema = z.object({
    rating: z.number().int().min(1).max(5),
    text: z.string().min(6).max(1000)
  });

  router.post('/books/:id/reviews', requireAuth, (req, res) => {
    const parsed = reviewSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid review.' });
      return;
    }

    const book = db.prepare('SELECT id FROM books WHERE id = ?').get(req.params.id) as { id: string } | undefined;
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }

    // Only verified buyers can leave a review
    const purchase = db
      .prepare(
        `SELECT o.id
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         WHERE o.user_id = ? AND oi.book_id = ? AND o.status IN ('paid', 'fulfilled')
         LIMIT 1`
      )
      .get(req.user!.id, book.id);

    if (!purchase) {
      res.status(403).json({ error: 'Only verified buyers of this book can leave a review.' });
      return;
    }

    const existing = db
      .prepare('SELECT id FROM reviews WHERE user_id = ? AND book_id = ?')
      .get(req.user!.id, book.id) as { id: string } | undefined;

    if (existing) {
      db.prepare(
        `UPDATE reviews SET rating = ?, text = ?, verified_purchase = 1, status = 'pending' WHERE id = ?`
      ).run(parsed.data.rating, parsed.data.text.trim(), existing.id);
      res.json({ ok: true, status: 'pending', message: 'Review updated and queued for moderation.' });
      return;
    }

    db.prepare(
      `INSERT INTO reviews (id, user_id, book_id, rating, text, verified_purchase, status)
       VALUES (?, ?, ?, ?, ?, 1, 'pending')`
    ).run(randomId('rev'), req.user!.id, book.id, parsed.data.rating, parsed.data.text.trim());

    res.status(201).json({
      ok: true,
      status: 'pending',
      message: 'Review submitted for moderation with Verified purchase badge.'
    });
  });

  router.get('/rates', (_req, res) => {
    const settings = getPlatformSettings(db);
    res.json({
      base: 'INR',
      rates: settings.fxRates,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });
  });

  return router;
}
