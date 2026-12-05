import { Router } from 'express';
import { z } from 'zod';
import { DbInstance, getPlatformSettings } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { decryptSensitive, encryptSensitive, randomId } from '../crypto.js';
import { calculateCommissionSplit } from '../domain/pricing.js';
import { SEED_BOOKS, coverUrl } from '../../prisma/seedData.js';
import { isRentalEnabled } from '../modules/rental/featureFlag.js';
import { getAuthorRentalNetTotalMinor } from '../modules/rental/service.js';

const bookInputSchema = z.object({
  title: z.string().min(2).max(120),
  category: z.enum(['Layout', 'Posters', 'Branding', 'Typography']),
  year: z.number().int().min(1950).max(2035),
  pages: z.number().int().min(16).max(2000),
  edition: z.string().min(2).max(80).optional().default('Digital & Print Edition'),
  note: z.string().min(10).max(600),
  coverId: z.string().optional(),
  coverImage: z.string().optional(),
  coverColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#efe6d4'),
  spineColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#1f4fd6'),
  endpaperColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#141414'),
  submitForReview: z.boolean().optional().default(false),
  formats: z.object({
    ebookPriceMinor: z.number().int().min(100),
    paperbackPriceMinor: z.number().int().min(100).optional(),
    paperbackStock: z.number().int().min(0).optional(),
    hardcoverPriceMinor: z.number().int().min(100).optional(),
    hardcoverStock: z.number().int().min(0).optional()
  }),
  samples: z.array(z.string().min(10).max(4000)).min(2).max(3)
});

function ensureAuthorProfile(db: DbInstance, userId: string, name: string): string {
  const existing = db.prepare('SELECT id FROM authors WHERE user_id = ?').get(userId) as
    | { id: string }
    | undefined;
  if (existing) return existing.id;

  const id = randomId('auth');
  const slug = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${id.slice(-4)}`;
  db.prepare(
    'INSERT INTO authors (id, user_id, display_name, slug, bio, verified) VALUES (?, ?, ?, ?, ?, 0)'
  ).run(id, userId, name, slug, 'Independent design author on Folio Room.');
  return id;
}

export function createAuthorRouter(db: DbInstance): Router {
  const router = Router();
  router.use(requireRole('author', 'admin'));

  router.get('/author/overview', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const settings = getPlatformSettings(db);

    const salesRows = db
      .prepare(
        `SELECT oi.book_id, oi.format_type, oi.unit_price_minor, oi.quantity,
                o.order_number, o.status, o.created_at, b.title
         FROM order_items oi
         JOIN orders o ON o.id = oi.order_id
         JOIN books b ON b.id = oi.book_id
         WHERE b.author_id = ? AND o.status IN ('paid', 'fulfilled')
         ORDER BY o.created_at DESC`
      )
      .all(authorId) as Array<Record<string, any>>;

    let totalUnits = 0;
    let grossRevenueMinor = 0;
    const byBook = new Map<string, { title: string; units: number; revenueMinor: number }>();
    const byDay = new Map<string, number>();

    for (const r of salesRows) {
      const lineGross = r.unit_price_minor * r.quantity;
      totalUnits += r.quantity;
      grossRevenueMinor += lineGross;

      const cur = byBook.get(r.book_id) || { title: r.title, units: 0, revenueMinor: 0 };
      cur.units += r.quantity;
      cur.revenueMinor += lineGross;
      byBook.set(r.book_id, cur);

      const day = String(r.created_at).slice(0, 10);
      byDay.set(day, (byDay.get(day) || 0) + lineGross);
    }

    const split = calculateCommissionSplit(grossRevenueMinor, settings.commissionPercent);

    const lowStock = db
      .prepare(
        `SELECT f.id AS format_id, f.type, f.stock, b.id AS book_id, b.title
         FROM formats f
         JOIN books b ON b.id = f.book_id
         WHERE b.author_id = ? AND f.stock IS NOT NULL AND f.stock <= 5
         ORDER BY f.stock ASC`
      )
      .all(authorId);

    const payoutsTotal = (
      db
        .prepare('SELECT COALESCE(SUM(amount_minor), 0) AS total FROM payouts WHERE author_id = ?')
        .get(authorId) as { total: number }
    ).total;
    const rentalNetEarningsMinor = isRentalEnabled() ? getAuthorRentalNetTotalMinor(db, authorId) : 0;

    res.json({
      totalSales: totalUnits,
      grossRevenueMinor,
      netEarningsMinor: split.authorEarningsMinor,
      rentalNetEarningsMinor,
      commissionPercent: settings.commissionPercent,
      availablePayoutMinor: Math.max(0, split.authorEarningsMinor + rentalNetEarningsMinor - payoutsTotal),
      topBooks: [...byBook.values()].sort((a, b) => b.revenueMinor - a.revenueMinor).slice(0, 5),
      recentOrders: salesRows.slice(0, 10),
      chartSeries: [...byDay.entries()]
        .map(([date, revenueMinor]) => ({ date, revenueMinor }))
        .sort((a, b) => a.date.localeCompare(b.date)),
      lowStock
    });
  });

  router.get('/author/books', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const books = db
      .prepare('SELECT * FROM books WHERE author_id = ? ORDER BY updated_at DESC')
      .all(authorId) as Array<Record<string, any>>;

    const formatStmt = db.prepare('SELECT * FROM formats WHERE book_id = ?');
    const sampleStmt = db.prepare('SELECT page_number, content FROM samples WHERE book_id = ? ORDER BY page_number ASC');

    res.json({
      books: books.map((b) => ({
        ...b,
        formats: formatStmt.all(b.id),
        samples: sampleStmt.all(b.id)
      }))
    });
  });

  router.post('/author/books', (req, res) => {
    const parsed = bookInputSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid book details.' });
      return;
    }

    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const d = parsed.data;
    const bookId = randomId('book');
    const baseSlug = d.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '');
    const slug = `${baseSlug || 'folio-book'}-${bookId.slice(-4)}`;
    const fallbackCoverId = d.coverId || SEED_BOOKS[0].coverId;
    const imgUrl = d.coverImage?.trim() || coverUrl(fallbackCoverId, 900);
    const status = d.submitForReview ? 'pending_review' : 'draft';

    db.transaction(() => {
      db.prepare(
        `INSERT INTO books (
          id, author_id, title, slug, category, year, pages, edition, curator_score, note,
          cover_id, cover_image, cover_color, spine_color, endpaper_color, base_tilt, status, ebook_s3_key
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 47, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        bookId,
        authorId,
        d.title.trim(),
        slug,
        d.category,
        d.year,
        d.pages,
        d.edition,
        d.note.trim(),
        fallbackCoverId,
        imgUrl,
        d.coverColor,
        d.spineColor,
        d.endpaperColor,
        Math.round((Math.random() - 0.5) * 24),
        status,
        `ebooks/${slug}.pdf`
      );

      db.prepare(
        `INSERT INTO formats (id, book_id, type, price_minor, currency, stock, is_active)
         VALUES (?, ?, 'ebook', ?, 'INR', NULL, 1)`
      ).run(`${bookId}-ebook`, bookId, d.formats.ebookPriceMinor);

      if (d.formats.paperbackPriceMinor) {
        db.prepare(
          `INSERT INTO formats (id, book_id, type, price_minor, currency, stock, is_active)
           VALUES (?, ?, 'paperback', ?, 'INR', ?, 1)`
        ).run(`${bookId}-paperback`, bookId, d.formats.paperbackPriceMinor, d.formats.paperbackStock ?? 10);
      }

      if (d.formats.hardcoverPriceMinor) {
        db.prepare(
          `INSERT INTO formats (id, book_id, type, price_minor, currency, stock, is_active)
           VALUES (?, ?, 'hardcover', ?, 'INR', ?, 1)`
        ).run(`${bookId}-hardcover`, bookId, d.formats.hardcoverPriceMinor, d.formats.hardcoverStock ?? 5);
      }

      d.samples.forEach((content, idx) => {
        db.prepare(
          'INSERT INTO samples (id, book_id, page_number, content, is_preview) VALUES (?, ?, ?, ?, 1)'
        ).run(randomId('smp'), bookId, idx + 1, content.trim());
      });
    })();

    res.status(201).json({ id: bookId, slug, status });
  });

  router.patch('/author/books/:id', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const book = db
      .prepare('SELECT * FROM books WHERE id = ? AND author_id = ?')
      .get(req.params.id, authorId) as Record<string, any> | undefined;

    if (!book) {
      res.status(404).json({ error: 'Book not found in your catalog.' });
      return;
    }

    const { title, note, coverColor, spineColor, endpaperColor, submitForReview, formatUpdates, samples } = req.body || {};

    db.transaction(() => {
      if (title || note || coverColor || spineColor || endpaperColor || submitForReview) {
        const nextStatus = submitForReview ? 'pending_review' : book.status;
        db.prepare(
          `UPDATE books
           SET title = COALESCE(?, title),
               note = COALESCE(?, note),
               cover_color = COALESCE(?, cover_color),
               spine_color = COALESCE(?, spine_color),
               endpaper_color = COALESCE(?, endpaper_color),
               status = ?,
               updated_at = datetime('now')
           WHERE id = ?`
        ).run(
          title ?? null,
          note ?? null,
          coverColor ?? null,
          spineColor ?? null,
          endpaperColor ?? null,
          nextStatus,
          book.id
        );
      }

      if (Array.isArray(formatUpdates)) {
        for (const fu of formatUpdates) {
          const existingFmt = db
            .prepare('SELECT * FROM formats WHERE book_id = ? AND type = ?')
            .get(book.id, fu.type) as Record<string, any> | undefined;
          if (existingFmt) {
            const newPrice = typeof fu.priceMinor === 'number' ? Math.max(100, Math.round(fu.priceMinor)) : existingFmt.price_minor;
            const newSale = fu.salePriceMinor === null ? null : typeof fu.salePriceMinor === 'number' ? Math.max(100, Math.round(fu.salePriceMinor)) : existingFmt.sale_price_minor;
            const newStock = existingFmt.type === 'ebook' ? null : typeof fu.stock === 'number' ? Math.max(0, Math.round(fu.stock)) : existingFmt.stock;

            if (newPrice !== existingFmt.price_minor || newSale !== existingFmt.sale_price_minor) {
              db.prepare(
                `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
                 VALUES (?, ?, 'price.updated', 'format', ?, ?)`
              ).run(
                randomId('aud'),
                req.user!.id,
                existingFmt.id,
                JSON.stringify({
                  bookId: book.id,
                  type: existingFmt.type,
                  from: existingFmt.price_minor,
                  to: newPrice,
                  salePriceMinor: newSale
                })
              );
            }

            db.prepare(
              'UPDATE formats SET price_minor = ?, sale_price_minor = ?, stock = ? WHERE id = ?'
            ).run(newPrice, newSale, newStock, existingFmt.id);
          }
        }
      }

      if (Array.isArray(samples) && samples.length >= 2 && samples.length <= 3) {
        db.prepare('DELETE FROM samples WHERE book_id = ?').run(book.id);
        samples.forEach((content: string, idx: number) => {
          db.prepare(
            'INSERT INTO samples (id, book_id, page_number, content, is_preview) VALUES (?, ?, ?, ?, 1)'
          ).run(randomId('smp'), book.id, idx + 1, String(content).trim());
        });
      }
    })();

    res.json({ ok: true });
  });

  router.get('/author/payouts', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const author = db.prepare('SELECT payout_details_encrypted FROM authors WHERE id = ?').get(authorId) as {
      payout_details_encrypted: string | null;
    };
    const payoutDetailsRaw = decryptSensitive(author?.payout_details_encrypted);
    let payoutDetails = null;
    if (payoutDetailsRaw) {
      try {
        payoutDetails = JSON.parse(payoutDetailsRaw);
      } catch {
        payoutDetails = null;
      }
    }

    const payouts = db
      .prepare('SELECT * FROM payouts WHERE author_id = ? ORDER BY created_at DESC')
      .all(authorId);

    res.json({ payoutDetails, payouts });
  });

  router.put('/author/payout-details', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const bank = String(req.body?.bank || '').trim();
    const accountNumber = String(req.body?.accountNumber || '').trim();
    const ifsc = String(req.body?.ifsc || '').trim().toUpperCase();
    const upiId = String(req.body?.upiId || '').trim();

    if (!bank && !upiId) {
      res.status(400).json({ error: 'Provide bank account or UPI payout details.' });
      return;
    }

    const encrypted = encryptSensitive(
      JSON.stringify({
        bank,
        accountLast4: accountNumber.slice(-4),
        ifsc,
        upiId
      })
    );

    db.prepare('UPDATE authors SET payout_details_encrypted = ? WHERE id = ?').run(encrypted, authorId);
    res.json({ ok: true });
  });

  router.get('/author/reviews', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const reviews = db
      .prepare(
        `SELECT r.*, b.title AS book_title, u.name AS reviewer_name
         FROM reviews r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.user_id
         WHERE b.author_id = ? AND r.status = 'approved'
         ORDER BY r.created_at DESC`
      )
      .all(authorId);
    res.json({ reviews });
  });

  router.post('/author/reviews/:reviewId/reply', (req, res) => {
    const authorId = ensureAuthorProfile(db, req.user!.id, req.user!.name);
    const reply = String(req.body?.reply || '').trim();
    if (reply.length < 2) {
      res.status(400).json({ error: 'Reply cannot be empty.' });
      return;
    }

    const rev = db
      .prepare(
        `SELECT r.id FROM reviews r JOIN books b ON b.id = r.book_id
         WHERE r.id = ? AND b.author_id = ?`
      )
      .get(req.params.reviewId, authorId) as { id: string } | undefined;

    if (!rev) {
      res.status(404).json({ error: 'Review not found.' });
      return;
    }

    db.prepare('UPDATE reviews SET author_reply = ? WHERE id = ?').run(reply, rev.id);
    res.json({ ok: true });
  });

  return router;
}
