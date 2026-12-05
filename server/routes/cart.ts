import { Router } from 'express';
import { z } from 'zod';
import { DbInstance, getPlatformSettings } from '../db.js';
import { CONFIG, SUPPORTED_CURRENCIES, SupportedCurrency } from '../config.js';
import { calculateOrderTotals, CouponRecord, PriceableFormat } from '../domain/pricing.js';
import { randomId } from '../crypto.js';
import { requireAuth } from '../middleware/auth.js';

function getOrCreateCart(db: DbInstance, userId?: string, guestToken?: string): {
  id: string;
  currency: SupportedCurrency;
  couponCode: string | null;
} {
  let row = userId
    ? (db.prepare('SELECT id, currency, coupon_code FROM carts WHERE user_id = ?').get(userId) as any)
    : (db.prepare('SELECT id, currency, coupon_code FROM carts WHERE guest_token = ?').get(guestToken) as any);

  if (!row) {
    const id = randomId('cart');
    db.prepare('INSERT INTO carts (id, user_id, guest_token, currency) VALUES (?, ?, ?, ?)').run(
      id,
      userId || null,
      userId ? null : guestToken || null,
      'INR'
    );
    row = { id, currency: 'INR', coupon_code: null };
  }

  return {
    id: row.id,
    currency: SUPPORTED_CURRENCIES.includes(row.currency) ? row.currency : 'INR',
    couponCode: row.coupon_code || null
  };
}

export function loadCouponByCode(db: DbInstance, code: string | null): CouponRecord | null {
  if (!code) return null;
  const row = db
    .prepare('SELECT * FROM coupons WHERE UPPER(code) = UPPER(?)')
    .get(code.trim()) as Record<string, any> | undefined;
  if (!row) return null;

  let applicableBookIds: string[] | null = null;
  if (row.applicable_book_ids) {
    try {
      const parsed = JSON.parse(row.applicable_book_ids);
      if (Array.isArray(parsed)) applicableBookIds = parsed;
    } catch {
      applicableBookIds = null;
    }
  }

  return {
    id: row.id,
    code: row.code,
    discountType: row.discount_type,
    discountValue: row.discount_value,
    minOrderMinor: row.min_order_minor,
    maxUses: row.max_uses,
    usedCount: row.used_count,
    expiresAt: row.expires_at,
    applicableBookIds,
    isActive: Boolean(row.is_active)
  };
}

export function buildHydratedCart(
  db: DbInstance,
  cartId: string,
  currency: SupportedCurrency,
  couponCode: string | null,
  shippingCountry = 'IN',
  shippingState: string | null = null
) {
  const settings = getPlatformSettings(db);
  const rawItems = db
    .prepare(
      `SELECT ci.id AS cart_item_id, ci.quantity, ci.book_id, ci.format_id,
              b.title, b.slug, b.cover_id, b.cover_image, b.cover_color, b.spine_color,
              a.display_name AS author_name,
              f.type AS format_type, f.price_minor, f.sale_price_minor, f.stock, f.is_active
       FROM cart_items ci
       JOIN books b ON b.id = ci.book_id
       JOIN authors a ON a.id = b.author_id
       JOIN formats f ON f.id = ci.format_id
       WHERE ci.cart_id = ?`
    )
    .all(cartId) as Array<Record<string, any>>;

  const coupon = loadCouponByCode(db, couponCode);
  const pricing = calculateOrderTotals({
    lines: rawItems.map((r) => ({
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
    shippingCountry,
    shippingState,
    sellerState: CONFIG.sellerState,
    indiaGstPercent: settings.indiaGstPercent,
    intlVatPercent: settings.intlVatPercent
  });

  const items = rawItems.map((r, idx) => ({
    id: r.cart_item_id,
    bookId: r.book_id,
    formatId: r.format_id,
    formatType: r.format_type as 'ebook' | 'paperback' | 'hardcover',
    title: r.title,
    slug: r.slug,
    authorName: r.author_name,
    coverId: r.cover_id,
    coverImage: r.cover_image,
    coverColor: r.cover_color,
    spineColor: r.spine_color,
    stock: r.stock as number | null,
    quantity: r.quantity as number,
    unitPriceMinor: pricing.items[idx]?.unitPriceMinor ?? 0,
    lineTotalMinor: pricing.items[idx]?.lineTotalMinor ?? 0
  }));

  const hasPhysical = items.some((i) => i.formatType !== 'ebook');

  return {
    id: cartId,
    currency,
    couponCode: pricing.couponError ? null : couponCode,
    couponError: pricing.couponError || null,
    hasPhysical,
    items,
    subtotalMinor: pricing.subtotalMinor,
    discountMinor: pricing.discountMinor,
    taxMinor: pricing.taxMinor,
    cgstMinor: pricing.cgstMinor,
    sgstMinor: pricing.sgstMinor,
    igstMinor: pricing.igstMinor,
    totalMinor: pricing.totalMinor
  };
}

export function createCartRouter(db: DbInstance): Router {
  const router = Router();

  router.get('/cart', (req, res) => {
    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    const currency =
      req.query.currency && SUPPORTED_CURRENCIES.includes(String(req.query.currency).toUpperCase() as SupportedCurrency)
        ? (String(req.query.currency).toUpperCase() as SupportedCurrency)
        : cart.currency;
    const country = typeof req.query.country === 'string' ? req.query.country : 'IN';
    const state = typeof req.query.state === 'string' ? req.query.state : null;
    res.json(buildHydratedCart(db, cart.id, currency, cart.couponCode, country, state));
  });

  const addItemSchema = z.object({
    bookId: z.string().min(1),
    formatId: z.string().min(1),
    quantity: z.number().int().min(1).max(20).optional().default(1)
  });

  router.post('/cart/items', (req, res) => {
    const parsed = addItemSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid cart item payload.' });
      return;
    }

    const format = db
      .prepare(
        `SELECT f.*, b.status AS book_status
         FROM formats f JOIN books b ON b.id = f.book_id
         WHERE f.id = ? AND f.book_id = ? AND f.is_active = 1`
      )
      .get(parsed.data.formatId, parsed.data.bookId) as Record<string, any> | undefined;

    if (!format || format.book_status !== 'published') {
      res.status(404).json({ error: 'Selected book format is unavailable.' });
      return;
    }

    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND format_id = ?')
      .get(cart.id, format.id) as { id: string; quantity: number } | undefined;

    const nextQty = format.type === 'ebook' ? 1 : (existing?.quantity || 0) + parsed.data.quantity;

    if (format.stock !== null && format.stock < nextQty) {
      res.status(409).json({
        error: format.stock <= 0 ? 'This edition is currently out of stock.' : `Only ${format.stock} left in stock.`
      });
      return;
    }

    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(nextQty, existing.id);
    } else {
      db.prepare(
        'INSERT INTO cart_items (id, cart_id, book_id, format_id, quantity) VALUES (?, ?, ?, ?, ?)'
      ).run(randomId('ci'), cart.id, parsed.data.bookId, format.id, nextQty);
    }

    db.prepare(`UPDATE carts SET updated_at = datetime('now') WHERE id = ?`).run(cart.id);
    res.json(buildHydratedCart(db, cart.id, cart.currency, cart.couponCode));
  });

  router.patch('/cart/items/:id', (req, res) => {
    const qty = Number(req.body?.quantity);
    if (!Number.isInteger(qty) || qty < 0 || qty > 20) {
      res.status(400).json({ error: 'Quantity must be between 0 and 20.' });
      return;
    }

    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    const item = db
      .prepare(
        `SELECT ci.id, f.type, f.stock
         FROM cart_items ci
         JOIN formats f ON f.id = ci.format_id
         WHERE ci.id = ? AND ci.cart_id = ?`
      )
      .get(req.params.id, cart.id) as { id: string; type: string; stock: number | null } | undefined;

    if (!item) {
      res.status(404).json({ error: 'Cart item not found.' });
      return;
    }

    if (qty === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(item.id);
    } else {
      const clampedQty = item.type === 'ebook' ? 1 : qty;
      if (item.stock !== null && item.stock < clampedQty) {
        res.status(409).json({ error: `Only ${item.stock} left in stock.` });
        return;
      }
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(clampedQty, item.id);
    }

    res.json(buildHydratedCart(db, cart.id, cart.currency, cart.couponCode));
  });

  router.delete('/cart/items/:id', (req, res) => {
    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    db.prepare('DELETE FROM cart_items WHERE id = ? AND cart_id = ?').run(req.params.id, cart.id);
    res.json(buildHydratedCart(db, cart.id, cart.currency, cart.couponCode));
  });

  router.patch('/cart/currency', (req, res) => {
    const currency = String(req.body?.currency || 'INR').toUpperCase();
    if (!SUPPORTED_CURRENCIES.includes(currency as SupportedCurrency)) {
      res.status(400).json({ error: 'Unsupported currency.' });
      return;
    }
    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    db.prepare('UPDATE carts SET currency = ? WHERE id = ?').run(currency, cart.id);
    res.json(buildHydratedCart(db, cart.id, currency as SupportedCurrency, cart.couponCode));
  });

  router.post('/cart/coupon', (req, res) => {
    const code = typeof req.body?.code === 'string' ? req.body.code.trim().toUpperCase() : '';
    const cart = getOrCreateCart(db, req.user?.id, req.guestToken);
    if (!code) {
      db.prepare('UPDATE carts SET coupon_code = NULL WHERE id = ?').run(cart.id);
      res.json(buildHydratedCart(db, cart.id, cart.currency, null));
      return;
    }

    const coupon = loadCouponByCode(db, code);
    if (!coupon) {
      res.status(404).json({ error: 'Coupon code not found.' });
      return;
    }

    const hydrated = buildHydratedCart(db, cart.id, cart.currency, coupon.code);
    if (hydrated.couponError) {
      res.status(400).json({ error: hydrated.couponError });
      return;
    }

    db.prepare('UPDATE carts SET coupon_code = ? WHERE id = ?').run(coupon.code, cart.id);
    res.json(hydrated);
  });

  // Shelf (Wishlist) endpoints for signed-in users
  router.get('/shelf', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        `SELECT s.book_id, s.created_at, b.title, b.slug, b.cover_id, b.cover_image, b.cover_color,
                a.display_name AS author_name,
                (SELECT f.id FROM formats f WHERE f.book_id = b.id AND f.type = 'ebook' AND f.is_active = 1 LIMIT 1) AS ebook_format_id,
                (SELECT COALESCE(f.sale_price_minor, f.price_minor) FROM formats f WHERE f.book_id = b.id AND f.type = 'ebook' AND f.is_active = 1 LIMIT 1) AS ebook_price_minor
         FROM shelves s
         JOIN books b ON b.id = s.book_id
         JOIN authors a ON a.id = b.author_id
         WHERE s.user_id = ?
         ORDER BY s.created_at DESC`
      )
      .all(req.user!.id);
    res.json({ items: rows });
  });

  router.post('/shelf/:bookId', requireAuth, (req, res) => {
    const book = db.prepare('SELECT id FROM books WHERE id = ?').get(req.params.bookId);
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }
    db.prepare('INSERT OR IGNORE INTO shelves (user_id, book_id) VALUES (?, ?)').run(
      req.user!.id,
      req.params.bookId
    );
    res.json({ ok: true });
  });

  router.delete('/shelf/:bookId', requireAuth, (req, res) => {
    db.prepare('DELETE FROM shelves WHERE user_id = ? AND book_id = ?').run(
      req.user!.id,
      req.params.bookId
    );
    res.json({ ok: true });
  });

  router.post('/shelf/:bookId/move-to-cart', requireAuth, (req, res) => {
    const formatId = req.body?.formatId as string | undefined;
    const format = (formatId
      ? db.prepare('SELECT * FROM formats WHERE id = ? AND book_id = ? AND is_active = 1').get(formatId, req.params.bookId)
      : db.prepare(`SELECT * FROM formats WHERE book_id = ? AND type = 'ebook' AND is_active = 1`).get(req.params.bookId)) as Record<string, any> | undefined;

    if (!format) {
      res.status(404).json({ error: 'No purchasable format found for this book.' });
      return;
    }

    if (format.stock !== null && format.stock < 1) {
      res.status(409).json({ error: 'Selected format is out of stock.' });
      return;
    }

    const cart = getOrCreateCart(db, req.user!.id, req.guestToken);
    db.transaction(() => {
      const existing = db
        .prepare('SELECT id, quantity FROM cart_items WHERE cart_id = ? AND format_id = ?')
        .get(cart.id, format.id) as { id: string; quantity: number } | undefined;
      if (!existing) {
        db.prepare(
          'INSERT INTO cart_items (id, cart_id, book_id, format_id, quantity) VALUES (?, ?, ?, ?, 1)'
        ).run(randomId('ci'), cart.id, req.params.bookId, format.id);
      }
      db.prepare('DELETE FROM shelves WHERE user_id = ? AND book_id = ?').run(
        req.user!.id,
        req.params.bookId
      );
    })();

    res.json(buildHydratedCart(db, cart.id, cart.currency, cart.couponCode));
  });

  return router;
}
