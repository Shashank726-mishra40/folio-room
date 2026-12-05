import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { DbInstance, getPlatformSettings } from '../../db.js';
import { CONFIG, SUPPORTED_CURRENCIES, SupportedCurrency } from '../../config.js';
import { encryptSensitive, randomId, sha256Hex } from '../../crypto.js';
import { calculateOrderTotals, PriceableFormat } from '../../domain/pricing.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { loadCouponByCode } from '../../routes/cart.js';
import {
  createGatewayOrder,
  verifyRazorpayWebhookSignature,
  verifyStripeWebhookSignature
} from '../../services/payments.js';
import { nowIso, nowMs } from './clock.js';
import { ensureRentalTables, recordRentalEvent } from './db.js';
import {
  MAX_RENTAL_DAYS,
  MAX_RENTAL_PLANS_PER_BOOK,
  MIN_RENTAL_DAYS,
  MIN_RENTAL_PRICE_PAISE,
  MS_PER_DAY,
  calcPerDayPaise,
  calculateRentalPricing,
  computeRentalWindow,
  formatPerDayInrLabel,
  validateRentalPlans
} from './domain.js';
import { isRentalEnabled } from './featureFlag.js';
import {
  activateRentalsForOrder,
  buildFullBookPagesForRental,
  buildPendingExpiryIso,
  checkRentalAccess,
  formatPublicOffer,
  getActiveChainForUserBook,
  refundRental,
  signRentalContentToken,
  verifyRentalContentToken
} from './service.js';
import { calculateCommissionSplit } from '../../domain/pricing.js';

const putOfferSchema = z.object({
  isEnabled: z.boolean(),
  plans: z
    .array(
      z.object({
        id: z.string().optional(),
        durationDays: z.number().int().min(MIN_RENTAL_DAYS).max(MAX_RENTAL_DAYS),
        pricePaise: z.number().int().min(MIN_RENTAL_PRICE_PAISE),
        isActive: z.boolean().default(true)
      })
    )
    .max(MAX_RENTAL_PLANS_PER_BOOK)
});

const rentRequestSchema = z.object({
  bookId: z.string().min(1),
  planId: z.string().min(1),
  gateway: z.enum(['razorpay', 'stripe']).optional().default('razorpay'),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional().default('INR'),
  shippingCountry: z.string().length(2).optional().default('IN'),
  shippingState: z.string().max(40).optional().nullable()
});

const extendRequestSchema = z.object({
  planId: z.string().min(1),
  gateway: z.enum(['razorpay', 'stripe']).optional().default('razorpay'),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional().default('INR'),
  shippingCountry: z.string().length(2).optional().default('IN'),
  shippingState: z.string().max(40).optional().nullable()
});

const addToRentalCartSchema = z.object({
  bookId: z.string().min(1),
  planId: z.string().min(1)
});

const checkoutRentalCartSchema = z.object({
  gateway: z.enum(['razorpay', 'stripe']).optional().default('razorpay'),
  paymentMethod: z.string().min(2).max(40).optional(),
  currency: z.enum(['INR', 'USD', 'EUR', 'GBP']).optional().default('INR'),
  includeStoreCart: z.boolean().optional().default(false),
  couponCode: z.string().max(40).optional().nullable(),
  shippingCountry: z.string().length(2).optional().default('IN'),
  shippingState: z.string().max(40).optional().nullable(),
  shippingAddress: z
    .object({
      fullName: z.string().min(2).max(100),
      phone: z.string().min(6).max(30),
      line1: z.string().min(3).max(200),
      city: z.string().min(2).max(80),
      state: z.string().min(2).max(60),
      postalCode: z.string().min(3).max(20),
      country: z.string().length(2).default('IN')
    })
    .optional()
    .nullable()
});

const refundRentalSchema = z.object({
  prorated: z.boolean().optional().default(false),
  reason: z.string().max(240).optional()
});

function setNoStore(res: any) {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

function getBookAndEbookFormat(db: DbInstance, bookId: string) {
  const book = db
    .prepare('SELECT id, author_id, title, slug, status, category, year, pages, edition FROM books WHERE id = ?')
    .get(bookId) as Record<string, any> | undefined;
  if (!book) return { book: undefined, ebookFormat: undefined };
  const ebookFormat = db
    .prepare(`SELECT id, is_active FROM formats WHERE book_id = ? AND type = 'ebook' AND is_active = 1`)
    .get(bookId) as { id: string; is_active: number } | undefined;
  return { book, ebookFormat };
}

function loadActivePlanForBook(db: DbInstance, bookId: string, planId: string) {
  const offer = db
    .prepare('SELECT id, is_enabled FROM rental_offers WHERE book_id = ?')
    .get(bookId) as { id: string; is_enabled: number } | undefined;
  if (!offer || !offer.is_enabled) {
    return { errorCode: 'OFFER_DISABLED' as const, error: 'Rentals are not enabled for this book.' };
  }
  const plan = db
    .prepare('SELECT * FROM rental_plans WHERE id = ? AND offer_id = ? AND is_active = 1')
    .get(planId, offer.id) as Record<string, any> | undefined;
  if (!plan) {
    return { errorCode: 'PLAN_NOT_FOUND' as const, error: 'Selected rental plan is unavailable.' };
  }
  return { offer, plan };
}

export function createRentalRouter(db: DbInstance): Router {
  const router = Router();

  const accessLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false
  });

  // Feature flag gate: only intercept rental paths, return 404 with zero DB calls when RENTAL_ENABLED=false
  router.use((req, res, next) => {
    const p = req.path;
    const isRentalPath =
      p.startsWith('/rentals') ||
      p.endsWith('/rental-offer') ||
      p === '/author/rentals' ||
      p === '/admin/rentals' ||
      /^\/admin\/rentals\/[^/]+\/refund$/.test(p) ||
      p === '/webhooks/payments';

    if (!isRentalPath) {
      next();
      return;
    }
    if (!isRentalEnabled()) {
      res.status(404).json({ code: 'RENTAL_DISABLED', error: 'Rental library is disabled.' });
      return;
    }
    ensureRentalTables(db);
    next();
  });

  // --------------------------------------------------------------------------
  // PUBLIC RENTAL OFFERS
  // --------------------------------------------------------------------------
  router.get('/rentals/offers', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT ro.book_id, rp.id AS plan_id, rp.duration_days, rp.price_paise, rp.is_active
         FROM rental_offers ro
         JOIN books b ON b.id = ro.book_id
         JOIN formats f ON f.book_id = b.id AND f.type = 'ebook' AND f.is_active = 1
         JOIN rental_plans rp ON rp.offer_id = ro.id AND rp.is_active = 1
         WHERE ro.is_enabled = 1 AND b.status = 'published'
         ORDER BY rp.duration_days ASC`
      )
      .all() as Array<Record<string, any>>;

    const byBook = new Map<string, Array<Record<string, any>>>();
    for (const r of rows) {
      const list = byBook.get(r.book_id) || [];
      list.push(r);
      byBook.set(r.book_id, list);
    }

    const offers: Record<string, ReturnType<typeof formatPublicOffer>> = {};
    for (const [bookId, plans] of byBook.entries()) {
      const normalized = plans.map((p) => ({
        id: p.plan_id,
        duration_days: p.duration_days,
        price_paise: p.price_paise,
        is_active: p.is_active
      }));
      offers[bookId] = formatPublicOffer(bookId, normalized);
    }

    res.json({ offers });
  });

  router.get('/books/:bookId/rental-offer', (req, res) => {
    const { book, ebookFormat } = getBookAndEbookFormat(db, String(req.params.bookId));
    if (!book || book.status !== 'published' || !ebookFormat) {
      res.status(404).json({ code: 'FORMAT_NOT_RENTABLE', error: 'Book is not available for rent.' });
      return;
    }

    const offer = db
      .prepare('SELECT id, is_enabled FROM rental_offers WHERE book_id = ?')
      .get(book.id) as { id: string; is_enabled: number } | undefined;
    if (!offer || !offer.is_enabled) {
      res.status(404).json({ code: 'OFFER_DISABLED', error: 'Rentals are not enabled for this book.' });
      return;
    }

    const plans = db
      .prepare('SELECT * FROM rental_plans WHERE offer_id = ? AND is_active = 1 ORDER BY duration_days ASC')
      .all(offer.id) as Array<Record<string, any>>;

    const formatted = formatPublicOffer(book.id, plans);
    if (!formatted.plans.length) {
      res.status(404).json({ code: 'OFFER_DISABLED', error: 'No active rental plans for this book.' });
      return;
    }

    res.json(formatted);
  });

  // --------------------------------------------------------------------------
  // SELLER / AUTHOR MANAGEMENT
  // --------------------------------------------------------------------------
  router.get('/author/books/:bookId/rental-offer', requireRole('author', 'admin'), (req, res) => {
    const { book, ebookFormat } = getBookAndEbookFormat(db, String(req.params.bookId));
    if (!book) {
      res.status(404).json({ code: 'BOOK_NOT_FOUND', error: 'Book not found.' });
      return;
    }

    if (req.user!.role !== 'admin') {
      const author = db
        .prepare('SELECT id FROM authors WHERE user_id = ?')
        .get(req.user!.id) as { id: string } | undefined;
      if (!author || book.author_id !== author.id) {
        res.status(403).json({ code: 'FORBIDDEN', error: 'You do not own this book.' });
        return;
      }
    }

    const offer = db
      .prepare('SELECT * FROM rental_offers WHERE book_id = ?')
      .get(book.id) as Record<string, any> | undefined;

    const plans = offer
      ? (db
          .prepare('SELECT * FROM rental_plans WHERE offer_id = ? ORDER BY duration_days ASC')
          .all(offer.id) as Array<Record<string, any>>)
      : [];

    const activeCountStmt = db.prepare(
      `SELECT COUNT(*) AS c FROM rentals WHERE plan_id = ? AND status IN ('active', 'pending_payment')`
    );

    res.json({
      bookId: book.id,
      bookTitle: book.title,
      bookStatus: book.status,
      hasActiveEbook: Boolean(ebookFormat),
      isEnabled: Boolean(offer?.is_enabled),
      plans: plans.map((p) => ({
        id: p.id,
        durationDays: p.duration_days,
        pricePaise: p.price_paise,
        isActive: Boolean(p.is_active),
        perDayLabel: formatPerDayInrLabel(p.price_paise, p.duration_days),
        hasActiveRentals: (activeCountStmt.get(p.id) as { c: number }).c > 0
      }))
    });
  });

  router.put('/author/books/:bookId/rental-offer', requireRole('author', 'admin'), (req, res) => {
    const parsed = putOfferSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        code: 'INVALID_INPUT',
        error: parsed.error.issues[0]?.message || 'Invalid rental offer payload.'
      });
      return;
    }

    const { book, ebookFormat } = getBookAndEbookFormat(db, String(req.params.bookId));
    if (!book) {
      res.status(404).json({ code: 'BOOK_NOT_FOUND', error: 'Book not found.' });
      return;
    }

    if (req.user!.role !== 'admin') {
      const author = db
        .prepare('SELECT id FROM authors WHERE user_id = ?')
        .get(req.user!.id) as { id: string } | undefined;
      if (!author || book.author_id !== author.id) {
        res.status(403).json({ code: 'FORBIDDEN', error: 'Only the book owner can manage rentals.' });
        return;
      }
    }

    if (book.status !== 'published') {
      res.status(400).json({
        code: 'BOOK_NOT_PUBLISHED',
        error: 'Only published books can be listed for rent.'
      });
      return;
    }

    if (!ebookFormat) {
      res.status(400).json({
        code: 'FORMAT_NOT_RENTABLE',
        error: 'Only books with an active eBook format can be rented.'
      });
      return;
    }

    const validation = validateRentalPlans(parsed.data.plans, parsed.data.isEnabled);
    if (!validation.ok) {
      res.status(400).json({ code: validation.code, error: validation.error });
      return;
    }

    const existingOffer = db
      .prepare('SELECT * FROM rental_offers WHERE book_id = ?')
      .get(book.id) as Record<string, any> | undefined;

    const existingPlans = existingOffer
      ? (db
          .prepare('SELECT * FROM rental_plans WHERE offer_id = ?')
          .all(existingOffer.id) as Array<Record<string, any>>)
      : [];

    const incomingIds = new Set(validation.sortedPlans.map((p) => p.id).filter(Boolean));
    for (const oldPlan of existingPlans) {
      if (!incomingIds.has(oldPlan.id)) {
        const refCount = (
          db
            .prepare(
              `SELECT COUNT(*) AS c FROM rentals WHERE plan_id = ? AND status IN ('active', 'pending_payment')`
            )
            .get(oldPlan.id) as { c: number }
        ).c;
        if (refCount > 0) {
          res.status(409).json({
            code: 'PLAN_HAS_ACTIVE_RENTALS',
            error: `Plan (${oldPlan.duration_days} days) has active rentals and cannot be deleted. Deactivate it instead.`
          });
          return;
        }
      }
    }

    const ts = nowIso();
    let offerId = existingOffer?.id;

    try {
      db.transaction(() => {
        if (!offerId) {
          offerId = randomId('ro');
          db.prepare(
            'INSERT INTO rental_offers (id, book_id, is_enabled, created_at, updated_at) VALUES (?, ?, ?, ?, ?)'
          ).run(offerId, book.id, parsed.data.isEnabled ? 1 : 0, ts, ts);
        } else {
          db.prepare(
            'UPDATE rental_offers SET is_enabled = ?, updated_at = ? WHERE id = ?'
          ).run(parsed.data.isEnabled ? 1 : 0, ts, offerId);
        }

        // First deactivate or delete removed unused plans (preserving historical ended/refunded references safely)
        for (const oldPlan of existingPlans) {
          if (!incomingIds.has(oldPlan.id)) {
            const anyHistory = (
              db.prepare('SELECT COUNT(*) AS c FROM rentals WHERE plan_id = ?').get(oldPlan.id) as { c: number }
            ).c;
            if (anyHistory > 0) {
              db.prepare('UPDATE rental_plans SET is_active = 0 WHERE id = ?').run(oldPlan.id);
            } else {
              db.prepare('DELETE FROM rental_plans WHERE id = ?').run(oldPlan.id);
            }
          } else {
            // Temporarily deactivate updated plans so re-ordering active duration unique index never collides mid-tx
            db.prepare('UPDATE rental_plans SET is_active = 0 WHERE id = ?').run(oldPlan.id);
          }
        }

        for (const p of validation.sortedPlans) {
          if (p.id && existingPlans.some((ep) => ep.id === p.id)) {
            db.prepare(
              'UPDATE rental_plans SET duration_days = ?, price_paise = ?, is_active = ? WHERE id = ? AND offer_id = ?'
            ).run(p.durationDays, p.pricePaise, p.isActive ? 1 : 0, p.id, offerId);
          } else {
            db.prepare(
              'INSERT INTO rental_plans (id, offer_id, duration_days, price_paise, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?)'
            ).run(randomId('rp'), offerId, p.durationDays, p.pricePaise, p.isActive ? 1 : 0, ts);
          }
        }
      })();
    } catch (err: any) {
      res.status(400).json({ code: 'OFFER_SAVE_FAILED', error: err.message || 'Could not save rental offer.' });
      return;
    }

    const updatedPlans = db
      .prepare('SELECT * FROM rental_plans WHERE offer_id = ? ORDER BY duration_days ASC')
      .all(offerId) as Array<Record<string, any>>;

    const activeCountStmt = db.prepare(
      `SELECT COUNT(*) AS c FROM rentals WHERE plan_id = ? AND status IN ('active', 'pending_payment')`
    );

    res.json({
      bookId: book.id,
      isEnabled: parsed.data.isEnabled,
      plans: updatedPlans.map((p) => ({
        id: p.id,
        durationDays: p.duration_days,
        pricePaise: p.price_paise,
        isActive: Boolean(p.is_active),
        perDayPaise: calcPerDayPaise(p.price_paise, p.duration_days),
        perDayLabel: formatPerDayInrLabel(p.price_paise, p.duration_days),
        hasActiveRentals: (activeCountStmt.get(p.id) as { c: number }).c > 0
      }))
    });
  });

  router.get('/author/rentals', requireRole('author', 'admin'), (req, res) => {
    const author = db
      .prepare('SELECT id FROM authors WHERE user_id = ?')
      .get(req.user!.id) as { id: string } | undefined;

    if (!author) {
      res.json({
        items: [],
        total: 0,
        page: 1,
        limit: 20,
        totals: {
          currentMonthGrossPaise: 0,
          currentMonthCommissionPaise: 0,
          currentMonthNetPaise: 0,
          allTimeGrossPaise: 0,
          allTimeCommissionPaise: 0,
          allTimeNetPaise: 0
        },
        commissionPercent: getPlatformSettings(db).commissionPercent
      });
      return;
    }

    const page = Math.max(1, Number(req.query.page || 1));
    const limit = Math.min(50, Math.max(1, Number(req.query.limit || 20)));
    const offset = (page - 1) * limit;
    const settings = getPlatformSettings(db);

    const allRows = db
      .prepare(
        `SELECT r.id, r.book_id, r.plan_id, r.price_paise, r.duration_days,
                r.starts_at, r.ends_at, r.status, r.created_at,
                u.name AS reader_name, b.title AS book_title
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.user_id
         WHERE b.author_id = ? AND r.status IN ('active', 'ended', 'refunded')
         ORDER BY r.created_at DESC`
      )
      .all(author.id) as Array<Record<string, any>>;

    const curMonthPrefix = nowIso().slice(0, 7); // YYYY-MM UTC

    let currentMonthGrossPaise = 0;
    let currentMonthCommissionPaise = 0;
    let currentMonthNetPaise = 0;
    let allTimeGrossPaise = 0;
    let allTimeCommissionPaise = 0;
    let allTimeNetPaise = 0;

    const mapped = allRows.map((row) => {
      const isSettled = row.status !== 'refunded';
      const split = isSettled
        ? calculateCommissionSplit(row.price_paise, settings.commissionPercent)
        : { platformFeeMinor: 0, authorEarningsMinor: 0 };
      const gross = isSettled ? row.price_paise : 0;

      allTimeGrossPaise += gross;
      allTimeCommissionPaise += split.platformFeeMinor;
      allTimeNetPaise += split.authorEarningsMinor;

      const dateStr = String(row.starts_at || row.created_at);
      if (dateStr.startsWith(curMonthPrefix)) {
        currentMonthGrossPaise += gross;
        currentMonthCommissionPaise += split.platformFeeMinor;
        currentMonthNetPaise += split.authorEarningsMinor;
      }

      return {
        id: row.id,
        date: dateStr,
        readerName: row.reader_name, // Name only, never email
        bookId: row.book_id,
        bookTitle: row.book_title,
        planId: row.plan_id,
        durationDays: row.duration_days,
        grossPaise: row.price_paise,
        commissionPercent: settings.commissionPercent,
        commissionPaise: split.platformFeeMinor,
        netPaise: split.authorEarningsMinor,
        status: row.status
      };
    });

    res.json({
      items: mapped.slice(offset, offset + limit),
      total: mapped.length,
      page,
      limit,
      commissionPercent: settings.commissionPercent,
      totals: {
        currentMonthGrossPaise,
        currentMonthCommissionPaise,
        currentMonthNetPaise,
        allTimeGrossPaise,
        allTimeCommissionPaise,
        allTimeNetPaise
      }
    });
  });

  // --------------------------------------------------------------------------
  // READER RENTAL CART (separate from normal store bag)
  // --------------------------------------------------------------------------
  router.get('/rentals/cart', requireAuth, (req, res) => {
    const currency = ((req.query.currency as string) || 'INR').toUpperCase() as SupportedCurrency;
    const rows = db
      .prepare(
        `SELECT rc.id, rc.book_id, rc.plan_id, rc.mode, rc.target_rental_id,
                b.title, b.slug, b.cover_id, b.cover_color, a.display_name AS author_name,
                rp.duration_days, rp.price_paise, rp.is_active AS plan_active,
                ro.is_enabled AS offer_enabled
         FROM rental_cart_items rc
         JOIN books b ON b.id = rc.book_id
         JOIN authors a ON a.id = b.author_id
         JOIN rental_plans rp ON rp.id = rc.plan_id
         JOIN rental_offers ro ON ro.id = rp.offer_id
         WHERE rc.user_id = ?
         ORDER BY rc.created_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, any>>;

    const currentMs = nowMs();
    const settings = getPlatformSettings(db);
    const items = rows
      .filter((r) => Boolean(r.plan_active) && Boolean(r.offer_enabled))
      .map((r) => {
        const activeChain = getActiveChainForUserBook(db, req.user!.id, r.book_id, currentMs);
        const win = computeRentalWindow({
          confirmedAtMs: currentMs,
          durationDays: r.duration_days,
          existingEndsAtMs: activeChain ? activeChain.endsAtMs : null
        });
        return {
          id: r.id,
          bookId: r.book_id,
          planId: r.plan_id,
          title: r.title,
          slug: r.slug,
          coverId: r.cover_id,
          coverColor: r.cover_color,
          authorName: r.author_name,
          durationDays: r.duration_days,
          pricePaise: r.price_paise,
          perDayLabel: formatPerDayInrLabel(r.price_paise, r.duration_days),
          isExtension: Boolean(activeChain),
          targetRentalId: activeChain ? activeChain.headRentalId : null,
          currentEndsAt: activeChain ? activeChain.endsAt : null,
          previewStartsAt: new Date(win.startsAtMs).toISOString(),
          previewEndsAt: new Date(win.endsAtMs).toISOString()
        };
      });

    const pricing = calculateRentalPricing({
      pricesPaise: items.map((i) => i.pricePaise),
      currency: SUPPORTED_CURRENCIES.includes(currency) ? currency : 'INR',
      fxRates: settings.fxRates,
      shippingCountry: String(req.query.country || 'IN').toUpperCase(),
      shippingState: req.query.state ? String(req.query.state) : 'MH',
      sellerState: CONFIG.sellerState,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });

    res.json({ items, pricing });
  });

  router.post('/rentals/cart', requireAuth, (req, res) => {
    const parsed = addToRentalCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid rental cart payload.' });
      return;
    }

    const { book, ebookFormat } = getBookAndEbookFormat(db, parsed.data.bookId);
    if (!book || book.status !== 'published' || !ebookFormat) {
      res.status(404).json({ code: 'FORMAT_NOT_RENTABLE', error: 'Only published eBooks can be rented.' });
      return;
    }

    const loaded = loadActivePlanForBook(db, book.id, parsed.data.planId);
    if ('errorCode' in loaded) {
      res.status(400).json({ code: loaded.errorCode, error: loaded.error });
      return;
    }

    const activeChain = getActiveChainForUserBook(db, req.user!.id, book.id, nowMs());
    const mode = activeChain ? 'extend' : 'rent';
    const targetRentalId = activeChain ? activeChain.headRentalId : null;

    db.prepare(
      `INSERT INTO rental_cart_items (id, user_id, book_id, plan_id, mode, target_rental_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, book_id) DO UPDATE SET
         plan_id = excluded.plan_id,
         mode = excluded.mode,
         target_rental_id = excluded.target_rental_id`
    ).run(randomId('rci'), req.user!.id, book.id, loaded.plan.id, mode, targetRentalId, nowIso());

    res.status(200).json({ ok: true, mode, targetRentalId });
  });

  router.delete('/rentals/cart/:id', requireAuth, (req, res) => {
    db.prepare('DELETE FROM rental_cart_items WHERE id = ? AND user_id = ?').run(
      req.params.id,
      req.user!.id
    );
    res.json({ ok: true });
  });

  // --------------------------------------------------------------------------
  // COMBINED OR RENTAL-ONLY CHECKOUT (reusing payment gateways & GST)
  // --------------------------------------------------------------------------
  router.post('/rentals/checkout', requireAuth, async (req, res) => {
    const parsed = checkoutRentalCartSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid input.' });
      return;
    }

    const rentalRows = db
      .prepare(
        `SELECT rc.id AS cart_item_id, rc.book_id, rc.plan_id, rc.mode, rc.target_rental_id,
                b.status AS book_status, b.title,
                rp.duration_days, rp.price_paise, rp.is_active AS plan_active,
                ro.is_enabled AS offer_enabled
         FROM rental_cart_items rc
         JOIN books b ON b.id = rc.book_id
         JOIN rental_plans rp ON rp.id = rc.plan_id
         JOIN rental_offers ro ON ro.id = rp.offer_id
         WHERE rc.user_id = ?`
      )
      .all(req.user!.id) as Array<Record<string, any>>;

    if (!rentalRows.length) {
      res.status(400).json({ code: 'EMPTY_RENTAL_CART', error: 'No rental plans selected.' });
      return;
    }

    for (const r of rentalRows) {
      const { ebookFormat } = getBookAndEbookFormat(db, r.book_id);
      if (r.book_status !== 'published' || !ebookFormat || !r.offer_enabled || !r.plan_active) {
        res.status(409).json({
          code: 'PLAN_NOT_FOUND',
          error: `Selected rental plan for "${r.title}" is no longer available.`
        });
        return;
      }
    }

    let storeRawItems: Array<Record<string, any>> = [];
    let storeCart: Record<string, any> | undefined;
    if (parsed.data.includeStoreCart) {
      storeCart = db.prepare('SELECT * FROM carts WHERE user_id = ?').get(req.user!.id) as
        | Record<string, any>
        | undefined;
      if (storeCart) {
        storeRawItems = db
          .prepare(
            `SELECT ci.quantity, ci.book_id, ci.format_id,
                    f.type AS format_type, f.price_minor, f.sale_price_minor, f.stock, f.is_active,
                    b.status AS book_status, b.title
             FROM cart_items ci
             JOIN formats f ON f.id = ci.format_id
             JOIN books b ON b.id = ci.book_id
             WHERE ci.cart_id = ?`
          )
          .all(storeCart.id) as Array<Record<string, any>>;
      }
    }

    const hasPhysical = storeRawItems.some((r) => r.format_type !== 'ebook');
    if (hasPhysical && !parsed.data.shippingAddress) {
      res.status(400).json({ code: 'ADDRESS_REQUIRED', error: 'Shipping address is required for physical books.' });
      return;
    }

    for (const r of storeRawItems) {
      if (r.book_status !== 'published' || !r.is_active) {
        res.status(409).json({ error: `${r.title} is no longer available.` });
        return;
      }
      if (r.stock !== null && r.stock < r.quantity) {
        res.status(409).json({ error: `${r.title} (${r.format_type}) has insufficient stock.` });
        return;
      }
    }

    const currency: SupportedCurrency = SUPPORTED_CURRENCIES.includes(parsed.data.currency)
      ? parsed.data.currency
      : 'INR';
    const country = (parsed.data.shippingAddress?.country || parsed.data.shippingCountry || 'IN').toUpperCase();
    const state = parsed.data.shippingAddress?.state || parsed.data.shippingState || 'MH';
    const settings = getPlatformSettings(db);

    const rentalPricing = calculateRentalPricing({
      pricesPaise: rentalRows.map((r) => r.price_paise),
      currency,
      fxRates: settings.fxRates,
      shippingCountry: country,
      shippingState: state,
      sellerState: CONFIG.sellerState,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });

    const couponCode = parsed.data.couponCode !== undefined ? parsed.data.couponCode : storeCart?.coupon_code;
    const coupon = loadCouponByCode(db, couponCode || null);

    let storeSubtotal = 0;
    let storeDiscount = 0;
    let storeTax = 0;
    let storeCgst = 0;
    let storeSgst = 0;
    let storeIgst = 0;
    let storeItems: Array<any> = [];
    if (storeRawItems.length > 0) {
      const storeTotals = calculateOrderTotals({
        lines: storeRawItems.map((r) => ({
          bookId: r.book_id,
          quantity: r.quantity,
          format: {
            id: r.format_id,
            bookId: r.book_id,
            type: r.format_type,
            priceMinor: r.price_minor,
            salePriceMinor: r.sale_price_minor,
            stock: r.stock,
            isActive: Boolean(r.is_active)
          } satisfies PriceableFormat
        })),
        coupon,
        currency,
        fxRates: settings.fxRates,
        shippingCountry: country,
        shippingState: state,
        sellerState: CONFIG.sellerState,
        indiaGstPercent: settings.indiaGstPercent,
        intlVatPercent: settings.intlVatPercent
      });
      if (couponCode && storeTotals.couponError) {
        res.status(400).json({ error: storeTotals.couponError });
        return;
      }
      storeSubtotal = storeTotals.subtotalMinor;
      storeDiscount = storeTotals.discountMinor;
      storeTax = storeTotals.taxMinor;
      storeCgst = storeTotals.cgstMinor;
      storeSgst = storeTotals.sgstMinor;
      storeIgst = storeTotals.igstMinor;
      storeItems = storeTotals.items;
    }

    const subtotalMinor = rentalPricing.subtotalMinor + storeSubtotal;
    const discountMinor = storeDiscount;
    const cgstMinor = rentalPricing.taxBreakdown.cgstMinor + storeCgst;
    const sgstMinor = rentalPricing.taxBreakdown.sgstMinor + storeSgst;
    const igstMinor = rentalPricing.taxBreakdown.igstMinor + storeIgst;
    const taxMinor = cgstMinor + sgstMinor + igstMinor;
    const totalMinor = Math.max(0, subtotalMinor - discountMinor) + taxMinor;

    const orderId = randomId('ord');
    const orderNumber = `FR-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const gatewayOrder = await createGatewayOrder({
      gateway: parsed.data.gateway,
      orderId,
      orderNumber,
      amountMinor: totalMinor,
      currency,
      customerEmail: req.user!.email
    });

    const encryptedAddress = parsed.data.shippingAddress
      ? encryptSensitive(JSON.stringify(parsed.data.shippingAddress))
      : null;

    const currentMs = nowMs();
    const pendingExpiresAt = buildPendingExpiryIso(currentMs);
    const createdRentalIds: string[] = [];

    db.transaction(() => {
      db.prepare(
        `INSERT INTO orders (
          id, order_number, user_id, status, subtotal_minor, tax_minor, cgst_minor, sgst_minor,
          igst_minor, discount_minor, total_minor, currency, coupon_code, gateway, gateway_order_id,
          shipping_address_encrypted, shipping_state, shipping_country, shipping_status
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        orderNumber,
        req.user!.id,
        subtotalMinor,
        taxMinor,
        cgstMinor,
        sgstMinor,
        igstMinor,
        discountMinor,
        totalMinor,
        currency,
        storeItems.length && coupon ? coupon.code : null,
        parsed.data.gateway,
        gatewayOrder.gatewayOrderId,
        encryptedAddress,
        state,
        country,
        hasPhysical ? 'processing' : null
      );

      const insItem = db.prepare(
        `INSERT INTO order_items (id, order_id, book_id, format_id, format_type, unit_price_minor, quantity)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of storeItems) {
        insItem.run(randomId('oi'), orderId, item.bookId, item.formatId, item.formatType, item.unitPriceMinor, item.quantity);
      }

      const insRental = db.prepare(
        `INSERT INTO rentals (
          id, user_id, book_id, plan_id, price_paise, duration_days, status,
          order_id, parent_rental_id, pending_expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?)`
      );
      for (const r of rentalRows) {
        const activeChain = getActiveChainForUserBook(db, req.user!.id, r.book_id, currentMs);
        const rentalId = randomId('ren');
        createdRentalIds.push(rentalId);
        insRental.run(
          rentalId,
          req.user!.id,
          r.book_id,
          r.plan_id,
          r.price_paise,
          r.duration_days,
          orderId,
          activeChain ? activeChain.headRentalId : null,
          pendingExpiresAt,
          new Date(currentMs).toISOString()
        );
        recordRentalEvent(db, rentalId, 'created', {
          bookId: r.book_id,
          planId: r.plan_id,
          pricePaise: r.price_paise,
          durationDays: r.duration_days,
          orderId,
          isExtension: Boolean(activeChain)
        });
      }

      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, ?, 'order.created', 'pending', ?)`
      ).run(randomId('plog'), orderId, parsed.data.gateway, gatewayOrder.gatewayOrderId);
    })();

    res.status(201).json({
      orderId,
      orderNumber,
      status: 'pending',
      rentalIds: createdRentalIds,
      hasPhysical,
      pricing: {
        subtotalMinor,
        discountMinor,
        taxMinor,
        cgstMinor,
        sgstMinor,
        igstMinor,
        totalMinor,
        currency
      },
      gateway: gatewayOrder
    });
  });

  // --------------------------------------------------------------------------
  // DIRECT RENT & EXTEND ENDPOINTS (Section 4.4)
  // --------------------------------------------------------------------------
  router.post('/rentals', requireAuth, async (req, res) => {
    const parsed = rentRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid rental request.' });
      return;
    }

    const { book, ebookFormat } = getBookAndEbookFormat(db, parsed.data.bookId);
    if (!book || book.status !== 'published' || !ebookFormat) {
      res.status(400).json({ code: 'FORMAT_NOT_RENTABLE', error: 'Only published eBooks can be rented.' });
      return;
    }

    const loaded = loadActivePlanForBook(db, book.id, parsed.data.planId);
    if ('errorCode' in loaded) {
      res.status(404).json({ code: loaded.errorCode, error: loaded.error });
      return;
    }

    const currentMs = nowMs();
    const existingActive = getActiveChainForUserBook(db, req.user!.id, book.id, currentMs);
    if (existingActive) {
      res.status(409).json({
        code: 'ALREADY_ACTIVE',
        error: 'You already have an active rental for this book. Extend your current rental instead.',
        activeRentalId: existingActive.headRentalId,
        endsAt: existingActive.endsAt
      });
      return;
    }

    const settings = getPlatformSettings(db);
    const currency = parsed.data.currency as SupportedCurrency;
    const country = parsed.data.shippingCountry.toUpperCase();
    const state = parsed.data.shippingState || 'MH';

    const pricing = calculateRentalPricing({
      pricesPaise: [loaded.plan.price_paise],
      currency,
      fxRates: settings.fxRates,
      shippingCountry: country,
      shippingState: state,
      sellerState: CONFIG.sellerState,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });

    const rentalId = randomId('ren');
    const orderId = randomId('ord');
    const orderNumber = `FR-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const gatewayOrder = await createGatewayOrder({
      gateway: parsed.data.gateway,
      orderId,
      orderNumber,
      amountMinor: pricing.totalMinor,
      currency: pricing.currency,
      customerEmail: req.user!.email
    });

    const winPreview = computeRentalWindow({
      confirmedAtMs: currentMs,
      durationDays: loaded.plan.duration_days,
      existingEndsAtMs: null
    });

    db.transaction(() => {
      db.prepare(
        `INSERT INTO orders (
          id, order_number, user_id, status, subtotal_minor, tax_minor, cgst_minor, sgst_minor,
          igst_minor, discount_minor, total_minor, currency, gateway, gateway_order_id,
          shipping_state, shipping_country
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        orderNumber,
        req.user!.id,
        pricing.subtotalMinor,
        pricing.taxMinor,
        pricing.taxBreakdown.cgstMinor,
        pricing.taxBreakdown.sgstMinor,
        pricing.taxBreakdown.igstMinor,
        pricing.totalMinor,
        pricing.currency,
        parsed.data.gateway,
        gatewayOrder.gatewayOrderId,
        state,
        country
      );

      db.prepare(
        `INSERT INTO rentals (
          id, user_id, book_id, plan_id, price_paise, duration_days, status,
          order_id, pending_expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?)`
      ).run(
        rentalId,
        req.user!.id,
        book.id,
        loaded.plan.id,
        loaded.plan.price_paise,
        loaded.plan.duration_days,
        orderId,
        buildPendingExpiryIso(currentMs),
        new Date(currentMs).toISOString()
      );

      recordRentalEvent(db, rentalId, 'created', {
        bookId: book.id,
        planId: loaded.plan.id,
        pricePaise: loaded.plan.price_paise,
        durationDays: loaded.plan.duration_days,
        orderId
      });

      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, ?, 'order.created', 'pending', ?)`
      ).run(randomId('plog'), orderId, parsed.data.gateway, gatewayOrder.gatewayOrderId);
    })();

    res.status(201).json({
      rentalId,
      orderId,
      orderNumber,
      status: 'pending_payment',
      pricePaise: loaded.plan.price_paise,
      durationDays: loaded.plan.duration_days,
      startsAtPreview: new Date(winPreview.startsAtMs).toISOString(),
      endsAtPreview: new Date(winPreview.endsAtMs).toISOString(),
      pricing,
      gateway: gatewayOrder
    });
  });

  router.post('/rentals/:id/extend', requireAuth, async (req, res) => {
    const parsed = extendRequestSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: parsed.error.issues[0]?.message || 'Invalid extension request.' });
      return;
    }

    const baseRental = db
      .prepare('SELECT * FROM rentals WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, any> | undefined;
    if (!baseRental) {
      res.status(404).json({ code: 'RENTAL_NOT_FOUND', error: 'Rental not found.' });
      return;
    }

    const currentMs = nowMs();
    const activeChain = getActiveChainForUserBook(db, req.user!.id, baseRental.book_id, currentMs);
    if (!activeChain) {
      res.status(403).json({
        code: 'RENTAL_EXPIRED',
        error: 'Only active rentals can be extended. Start a new rental instead.'
      });
      return;
    }

    const { book, ebookFormat } = getBookAndEbookFormat(db, baseRental.book_id);
    if (!book || book.status !== 'published' || !ebookFormat) {
      res.status(400).json({ code: 'FORMAT_NOT_RENTABLE', error: 'Book is no longer rentable.' });
      return;
    }

    const loaded = loadActivePlanForBook(db, book.id, parsed.data.planId);
    if ('errorCode' in loaded) {
      res.status(404).json({ code: loaded.errorCode, error: loaded.error });
      return;
    }

    const settings = getPlatformSettings(db);
    const currency = parsed.data.currency as SupportedCurrency;
    const country = parsed.data.shippingCountry.toUpperCase();
    const state = parsed.data.shippingState || 'MH';

    const pricing = calculateRentalPricing({
      pricesPaise: [loaded.plan.price_paise],
      currency,
      fxRates: settings.fxRates,
      shippingCountry: country,
      shippingState: state,
      sellerState: CONFIG.sellerState,
      indiaGstPercent: settings.indiaGstPercent,
      intlVatPercent: settings.intlVatPercent
    });

    const extensionRentalId = randomId('ren');
    const orderId = randomId('ord');
    const orderNumber = `FR-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const gatewayOrder = await createGatewayOrder({
      gateway: parsed.data.gateway,
      orderId,
      orderNumber,
      amountMinor: pricing.totalMinor,
      currency: pricing.currency,
      customerEmail: req.user!.email
    });

    const winPreview = computeRentalWindow({
      confirmedAtMs: currentMs,
      durationDays: loaded.plan.duration_days,
      existingEndsAtMs: activeChain.endsAtMs
    });

    db.transaction(() => {
      db.prepare(
        `INSERT INTO orders (
          id, order_number, user_id, status, subtotal_minor, tax_minor, cgst_minor, sgst_minor,
          igst_minor, discount_minor, total_minor, currency, gateway, gateway_order_id,
          shipping_state, shipping_country
        ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`
      ).run(
        orderId,
        orderNumber,
        req.user!.id,
        pricing.subtotalMinor,
        pricing.taxMinor,
        pricing.taxBreakdown.cgstMinor,
        pricing.taxBreakdown.sgstMinor,
        pricing.taxBreakdown.igstMinor,
        pricing.totalMinor,
        pricing.currency,
        parsed.data.gateway,
        gatewayOrder.gatewayOrderId,
        state,
        country
      );

      db.prepare(
        `INSERT INTO rentals (
          id, user_id, book_id, plan_id, price_paise, duration_days, status,
          order_id, parent_rental_id, pending_expires_at, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending_payment', ?, ?, ?, ?)`
      ).run(
        extensionRentalId,
        req.user!.id,
        book.id,
        loaded.plan.id,
        loaded.plan.price_paise,
        loaded.plan.duration_days,
        orderId,
        activeChain.headRentalId,
        buildPendingExpiryIso(currentMs),
        new Date(currentMs).toISOString()
      );

      recordRentalEvent(db, extensionRentalId, 'created', {
        bookId: book.id,
        planId: loaded.plan.id,
        pricePaise: loaded.plan.price_paise,
        durationDays: loaded.plan.duration_days,
        orderId,
        parentRentalId: activeChain.headRentalId
      });
    })();

    res.status(201).json({
      rentalId: extensionRentalId,
      parentRentalId: activeChain.headRentalId,
      orderId,
      orderNumber,
      status: 'pending_payment',
      pricePaise: loaded.plan.price_paise,
      durationDays: loaded.plan.duration_days,
      currentEndsAt: activeChain.endsAt,
      startsAtPreview: new Date(winPreview.startsAtMs).toISOString(),
      endsAtPreview: new Date(winPreview.endsAtMs).toISOString(),
      pricing,
      gateway: gatewayOrder
    });
  });

  // Pending rental cancellation (active rentals cannot be cancelled by reader)
  router.post('/rentals/:id/cancel', requireAuth, (req, res) => {
    const rental = db
      .prepare('SELECT * FROM rentals WHERE id = ? AND user_id = ?')
      .get(req.params.id, req.user!.id) as Record<string, any> | undefined;

    if (!rental) {
      res.status(404).json({ code: 'RENTAL_NOT_FOUND', error: 'Rental not found.' });
      return;
    }
    if (rental.status !== 'pending_payment') {
      res.status(409).json({
        code: 'CANNOT_CANCEL_ACTIVE',
        error: 'Active or completed rentals cannot be cancelled by a reader.'
      });
      return;
    }

    db.transaction(() => {
      db.prepare(`UPDATE rentals SET status = 'cancelled', pending_expires_at = NULL WHERE id = ?`).run(rental.id);
      recordRentalEvent(db, rental.id, 'cancelled', { reason: 'reader_cancelled_pending' });
    })();

    res.json({ ok: true, status: 'cancelled' });
  });

  // --------------------------------------------------------------------------
  // READER LIBRARY & ACCESS CHECKS
  // --------------------------------------------------------------------------
  router.get('/rentals/me', requireAuth, (req, res) => {
    const currentMs = nowMs();
    const rows = db
      .prepare(
        `SELECT r.*, b.title, b.slug, b.cover_id, b.cover_color, b.pages, a.display_name AS author_name
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         JOIN authors a ON a.id = b.author_id
         WHERE r.user_id = ?
         ORDER BY r.created_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, any>>;

    const seenActiveBooks = new Set<string>();
    const active: Array<any> = [];
    const past: Array<any> = [];
    const pending: Array<any> = [];

    for (const r of rows) {
      if (r.status === 'pending_payment') {
        const expMs = r.pending_expires_at ? Date.parse(r.pending_expires_at) : 0;
        if (!expMs || currentMs < expMs) {
          pending.push({
            id: r.id,
            bookId: r.book_id,
            title: r.title,
            slug: r.slug,
            coverId: r.cover_id,
            coverColor: r.cover_color,
            authorName: r.author_name,
            durationDays: r.duration_days,
            pricePaise: r.price_paise,
            orderId: r.order_id,
            status: 'pending_payment',
            pendingExpiresAt: r.pending_expires_at
          });
        }
        continue;
      }

      if (r.status === 'active') {
        if (seenActiveBooks.has(r.book_id)) continue;
        const chain = getActiveChainForUserBook(db, req.user!.id, r.book_id, currentMs);
        if (chain) {
          seenActiveBooks.add(r.book_id);
          active.push({
            id: chain.headRentalId,
            bookId: r.book_id,
            title: r.title,
            slug: r.slug,
            coverId: r.cover_id,
            coverColor: r.cover_color,
            authorName: r.author_name,
            durationDays: chain.segments.reduce((s, seg) => s + seg.duration_days, 0),
            pricePaise: r.price_paise,
            startsAt: chain.startsAt,
            endsAt: chain.endsAt,
            secondsLeft: chain.secondsLeft,
            daysLeft: chain.daysLeft,
            warnExpiringTomorrow: chain.secondsLeft <= 86400,
            status: 'active'
          });
        } else {
          // Past its ends_at even before 5-minute expiry sweep runs
          past.push({
            id: r.id,
            bookId: r.book_id,
            title: r.title,
            slug: r.slug,
            coverId: r.cover_id,
            coverColor: r.cover_color,
            authorName: r.author_name,
            durationDays: r.duration_days,
            pricePaise: r.price_paise,
            startsAt: r.starts_at,
            endsAt: r.ends_at,
            status: 'ended'
          });
        }
        continue;
      }

      if (r.status === 'ended' || r.status === 'refunded' || r.status === 'cancelled') {
        past.push({
          id: r.id,
          bookId: r.book_id,
          title: r.title,
          slug: r.slug,
          coverId: r.cover_id,
          coverColor: r.cover_color,
          authorName: r.author_name,
          durationDays: r.duration_days,
          pricePaise: r.price_paise,
          startsAt: r.starts_at,
          endsAt: r.ends_at,
          status: r.status
        });
      }
    }

    res.json({ active, past, pending });
  });

  router.get('/rentals/:id/access', requireAuth, accessLimiter, (req, res) => {
    setNoStore(res);
    const currentMs = nowMs();
    const check = checkRentalAccess(db, String(req.params.id), req.user!.id, currentMs);
    if (!check.allowed) {
      res.status(check.code === 'RENTAL_NOT_FOUND' ? 404 : 403).json({
        allowed: false,
        code: check.code,
        error: check.error
      });
      return;
    }

    const signedToken = signRentalContentToken({
      rentalId: check.rental.id,
      userId: req.user!.id,
      bookId: check.chain.bookId,
      endsAtMs: check.chain.endsAtMs
    });

    res.json({
      allowed: true,
      rentalId: check.chain.headRentalId,
      bookId: check.chain.bookId,
      startsAt: check.chain.startsAt,
      endsAt: check.chain.endsAt,
      secondsLeft: check.chain.secondsLeft,
      daysLeft: check.chain.daysLeft,
      warnExpiringTomorrow: check.chain.secondsLeft <= 86400,
      contentUrl: `/api/rentals/${check.rental.id}/content?token=${encodeURIComponent(signedToken)}`
    });
  });

  router.get('/rentals/:id/read', requireAuth, accessLimiter, (req, res) => {
    setNoStore(res);
    const currentMs = nowMs();
    const check = checkRentalAccess(db, String(req.params.id), req.user!.id, currentMs);
    if (!check.allowed) {
      res.status(check.code === 'RENTAL_NOT_FOUND' ? 404 : 403).json({
        code: check.code,
        error: check.error
      });
      return;
    }

    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(check.chain.bookId) as Record<string, any>;
    const samples = db
      .prepare('SELECT page_number, content FROM samples WHERE book_id = ? ORDER BY page_number ASC')
      .all(book.id) as Array<{ page_number: number; content: string }>;

    const signedToken = signRentalContentToken({
      rentalId: check.rental.id,
      userId: req.user!.id,
      bookId: book.id,
      endsAtMs: check.chain.endsAtMs
    });

    res.json({
      rentalId: check.chain.headRentalId,
      bookId: book.id,
      title: book.title,
      startsAt: check.chain.startsAt,
      endsAt: check.chain.endsAt,
      secondsLeft: check.chain.secondsLeft,
      daysLeft: check.chain.daysLeft,
      warnExpiringTomorrow: check.chain.secondsLeft <= 86400,
      contentUrl: `/api/rentals/${check.rental.id}/content?token=${encodeURIComponent(signedToken)}`,
      watermark: `Folio Room Rental · Reader ${req.user!.name}`,
      pages: buildFullBookPagesForRental(book, samples)
    });
  });

  router.get('/rentals/:id/content', accessLimiter, (req, res) => {
    setNoStore(res);
    const token = String(req.query.token || '');
    const currentMs = nowMs();
    const payload = verifyRentalContentToken(token, currentMs);
    if (!payload || payload.rentalId !== req.params.id) {
      res.status(403).json({ code: 'RENTAL_EXPIRED', error: 'Signed content token expired or invalid.' });
      return;
    }

    const check = checkRentalAccess(db, payload.rentalId, payload.userId, currentMs);
    if (!check.allowed) {
      res.status(403).json({ code: 'RENTAL_EXPIRED', error: check.error });
      return;
    }

    const book = db.prepare('SELECT * FROM books WHERE id = ?').get(check.chain.bookId) as Record<string, any>;
    const samples = db
      .prepare('SELECT page_number, content FROM samples WHERE book_id = ? ORDER BY page_number ASC')
      .all(book.id) as Array<{ page_number: number; content: string }>;

    res.json({
      rentalId: check.chain.headRentalId,
      endsAt: check.chain.endsAt,
      secondsLeft: check.chain.secondsLeft,
      pages: buildFullBookPagesForRental(book, samples)
    });
  });

  // --------------------------------------------------------------------------
  // ADMIN RENTAL MANAGEMENT & REFUNDS
  // --------------------------------------------------------------------------
  router.get('/admin/rentals', requireRole('admin'), (_req, res) => {
    const rows = db
      .prepare(
        `SELECT r.*, u.name AS reader_name, b.title AS book_title
         FROM rentals r
         JOIN users u ON u.id = r.user_id
         JOIN books b ON b.id = r.book_id
         ORDER BY r.created_at DESC
         LIMIT 100`
      )
      .all();
    res.json({ rentals: rows });
  });

  router.post('/admin/rentals/:id/refund', requireRole('admin'), (req, res) => {
    const parsed = refundRentalSchema.safeParse(req.body || {});
    if (!parsed.success) {
      res.status(400).json({ code: 'INVALID_INPUT', error: 'Invalid refund payload.' });
      return;
    }
    try {
      const result = refundRental(db, {
        rentalId: String(req.params.id),
        actorUserId: req.user!.id,
        prorated: parsed.data.prorated,
        reason: parsed.data.reason
      });
      res.json(result);
    } catch (err: any) {
      res.status(err.statusCode || 400).json({ code: err.code || 'REFUND_FAILED', error: err.message });
    }
  });

  // --------------------------------------------------------------------------
  // DEDICATED PAYMENTS WEBHOOK (`rental.paid` event)
  // --------------------------------------------------------------------------
  router.post('/webhooks/payments', (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from(JSON.stringify(req.body || {}));
    const rzpSig = req.get('x-razorpay-signature');
    const stripeSig = req.get('stripe-signature');

    const sigValid = rzpSig
      ? verifyRazorpayWebhookSignature(rawBody, rzpSig)
      : stripeSig
        ? verifyStripeWebhookSignature(rawBody, stripeSig)
        : false;

    if (!sigValid) {
      res.status(400).json({ code: 'INVALID_SIGNATURE', error: 'Invalid webhook signature.' });
      return;
    }

    const payload = JSON.parse(rawBody.toString('utf8')) as Record<string, any>;
    const eventType = payload.event || payload.type;
    if (eventType !== 'rental.paid') {
      res.json({ received: true, ignored: true });
      return;
    }

    const orderId = String(payload.data?.orderId || payload.orderId || '');
    const paymentId = String(payload.data?.paymentId || payload.paymentId || randomId('pay'));
    const eventId = String(payload.event_id || payload.id || `rental_paid_${orderId}_${paymentId}`);

    if (!orderId) {
      res.status(400).json({ code: 'MISSING_ORDER_ID', error: 'Missing orderId in rental.paid payload.' });
      return;
    }

    const existingEvent = db
      .prepare('SELECT id FROM webhook_events WHERE event_id = ?')
      .get(eventId) as { id: string } | undefined;

    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(orderId) as Record<string, any> | undefined;
    if (!order) {
      res.status(404).json({ code: 'ORDER_NOT_FOUND', error: 'Order not found.' });
      return;
    }

    if (existingEvent) {
      res.json({ received: true, alreadyProcessed: true });
      return;
    }

    db.transaction(() => {
      db.prepare('INSERT INTO webhook_events (id, gateway, event_id, payload_hash) VALUES (?, ?, ?, ?)').run(
        randomId('whe'),
        rzpSig ? 'razorpay' : 'stripe',
        eventId,
        sha256Hex(rawBody)
      );
      db.prepare(
        `UPDATE orders SET status = 'paid', gateway_payment_id = ?, updated_at = datetime('now')
         WHERE id = ? AND status = 'pending'`
      ).run(paymentId, orderId);
    })();

    const activated = activateRentalsForOrder(db, {
      orderId,
      gateway: 'payments',
      gatewayPaymentId: paymentId
    });

    res.json({ received: true, alreadyProcessed: false, activatedCount: activated.length });
  });

  return router;
}
