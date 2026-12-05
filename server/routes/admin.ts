import { Router } from 'express';
import { z } from 'zod';
import { DbInstance, getPlatformSettings } from '../db.js';
import { requireRole } from '../middleware/auth.js';
import { randomId } from '../crypto.js';

export function createAdminRouter(db: DbInstance): Router {
  const router = Router();
  router.use(requireRole('admin'));

  router.get('/admin/books', (_req, res) => {
    const books = db
      .prepare(
        `SELECT b.*, a.display_name AS author_name
         FROM books b
         JOIN authors a ON a.id = b.author_id
         ORDER BY CASE b.status WHEN 'pending_review' THEN 0 WHEN 'published' THEN 1 ELSE 2 END, b.created_at DESC`
      )
      .all() as Array<Record<string, any>>;
    const fmtStmt = db.prepare('SELECT * FROM formats WHERE book_id = ?');
    res.json({
      books: books.map((b) => ({
        ...b,
        formats: fmtStmt.all(b.id)
      }))
    });
  });

  router.patch('/admin/books/:id/status', (req, res) => {
    const status = String(req.body?.status || '');
    const featuredOrder = req.body?.featuredOrder;
    if (!['published', 'rejected', 'archived', 'draft'].includes(status)) {
      res.status(400).json({ error: 'Invalid status.' });
      return;
    }

    const book = db.prepare('SELECT id, status FROM books WHERE id = ?').get(req.params.id) as
      | { id: string; status: string }
      | undefined;
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }

    db.transaction(() => {
      db.prepare(
        `UPDATE books SET status = ?, featured_order = COALESCE(?, featured_order), updated_at = datetime('now') WHERE id = ?`
      ).run(status, typeof featuredOrder === 'number' ? featuredOrder : null, book.id);

      db.prepare(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'book.moderated', 'book', ?, ?)`
      ).run(
        randomId('aud'),
        req.user!.id,
        book.id,
        JSON.stringify({ from: book.status, to: status, featuredOrder })
      );
    })();

    res.json({ ok: true, status });
  });

  router.patch('/admin/formats/:id/price', (req, res) => {
    const priceMinor = Number(req.body?.priceMinor);
    const salePriceMinor =
      req.body?.salePriceMinor === null || req.body?.salePriceMinor === undefined
        ? null
        : Number(req.body.salePriceMinor);

    if (!Number.isInteger(priceMinor) || priceMinor < 100) {
      res.status(400).json({ error: 'Price must be an integer in minor units (>= 100).' });
      return;
    }

    const fmt = db.prepare('SELECT * FROM formats WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;
    if (!fmt) {
      res.status(404).json({ error: 'Format not found.' });
      return;
    }

    db.transaction(() => {
      db.prepare('UPDATE formats SET price_minor = ?, sale_price_minor = ? WHERE id = ?').run(
        priceMinor,
        salePriceMinor,
        fmt.id
      );

      db.prepare(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'price.updated', 'format', ?, ?)`
      ).run(
        randomId('aud'),
        req.user!.id,
        fmt.id,
        JSON.stringify({
          bookId: fmt.book_id,
          type: fmt.type,
          fromPriceMinor: fmt.price_minor,
          toPriceMinor: priceMinor,
          salePriceMinor
        })
      );
    })();

    res.json({ ok: true });
  });

  // Coupons
  router.get('/admin/coupons', (_req, res) => {
    const coupons = db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all();
    res.json({ coupons });
  });

  const couponSchema = z.object({
    code: z.string().min(3).max(32),
    discountType: z.enum(['percent', 'flat']),
    discountValue: z.number().int().min(1),
    minOrderMinor: z.number().int().min(0).optional().default(0),
    maxUses: z.number().int().min(1).optional().default(100),
    expiresAt: z.string().nullable().optional()
  });

  router.post('/admin/coupons', (req, res) => {
    const parsed = couponSchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid coupon data.' });
      return;
    }
    const code = parsed.data.code.trim().toUpperCase();
    const exists = db.prepare('SELECT id FROM coupons WHERE UPPER(code) = ?').get(code);
    if (exists) {
      res.status(409).json({ error: 'Coupon code already exists.' });
      return;
    }

    const id = randomId('cpn');
    db.prepare(
      `INSERT INTO coupons (id, code, discount_type, discount_value, min_order_minor, max_uses, expires_at, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 1)`
    ).run(
      id,
      code,
      parsed.data.discountType,
      parsed.data.discountValue,
      parsed.data.minOrderMinor,
      parsed.data.maxUses,
      parsed.data.expiresAt ?? null
    );
    res.status(201).json({ id, code });
  });

  router.patch('/admin/coupons/:id', (req, res) => {
    const isActive = req.body?.isActive ? 1 : 0;
    db.prepare('UPDATE coupons SET is_active = ? WHERE id = ?').run(isActive, req.params.id);
    res.json({ ok: true });
  });

  // Orders, Shipping & Refunds
  router.get('/admin/orders', (_req, res) => {
    const orders = db
      .prepare(
        `SELECT o.*, u.name AS customer_name, u.email AS customer_email
         FROM orders o
         JOIN users u ON u.id = o.user_id
         ORDER BY o.created_at DESC`
      )
      .all() as Array<Record<string, any>>;

    const itemStmt = db.prepare(
      `SELECT oi.*, b.title FROM order_items oi JOIN books b ON b.id = oi.book_id WHERE oi.order_id = ?`
    );
    res.json({
      orders: orders.map((o) => ({
        ...o,
        items: itemStmt.all(o.id)
      }))
    });
  });

  router.patch('/admin/orders/:id/shipping', (req, res) => {
    const shippingStatus = String(req.body?.shippingStatus || '');
    const trackingUrl = req.body?.trackingUrl ? String(req.body.trackingUrl).trim() : null;
    if (!['processing', 'shipped', 'delivered'].includes(shippingStatus)) {
      res.status(400).json({ error: 'Invalid shipping status.' });
      return;
    }

    const order = db.prepare('SELECT id, status FROM orders WHERE id = ?').get(req.params.id) as
      | { id: string; status: string }
      | undefined;
    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    const nextOrderStatus = shippingStatus === 'delivered' ? 'fulfilled' : order.status;
    db.prepare(
      `UPDATE orders SET shipping_status = ?, tracking_url = COALESCE(?, tracking_url), status = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(shippingStatus, trackingUrl, nextOrderStatus, order.id);

    res.json({ ok: true });
  });

  router.post('/admin/orders/:id/refund', (req, res) => {
    const reason = String(req.body?.reason || 'Customer refund requested').trim();
    const order = db.prepare('SELECT * FROM orders WHERE id = ?').get(req.params.id) as
      | Record<string, any>
      | undefined;

    if (!order) {
      res.status(404).json({ error: 'Order not found.' });
      return;
    }

    if (order.status !== 'paid' && order.status !== 'fulfilled') {
      res.status(400).json({ error: 'Only paid or fulfilled orders can be refunded.' });
      return;
    }

    const items = db
      .prepare('SELECT * FROM order_items WHERE order_id = ?')
      .all(order.id) as Array<Record<string, any>>;

    db.transaction(() => {
      db.prepare(`UPDATE orders SET status = 'refunded', updated_at = datetime('now') WHERE id = ?`).run(
        order.id
      );

      // Revoke ebook entitlements immediately
      db.prepare(`UPDATE entitlements SET revoked_at = datetime('now') WHERE order_id = ?`).run(
        order.id
      );

      // Restore physical stock
      for (const item of items) {
        if (item.format_type !== 'ebook') {
          db.prepare('UPDATE formats SET stock = COALESCE(stock, 0) + ? WHERE id = ?').run(
            item.quantity,
            item.format_id
          );
        }
      }

      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, ?, 'order.refunded', 'refunded', ?)`
      ).run(randomId('plog'), order.id, order.gateway, order.gateway_payment_id || order.order_number);

      db.prepare(
        `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
         VALUES (?, ?, 'order.refunded', 'order', ?, ?)`
      ).run(
        randomId('aud'),
        req.user!.id,
        order.id,
        JSON.stringify({ orderNumber: order.order_number, totalMinor: order.total_minor, reason })
      );
    })();

    res.json({ ok: true, status: 'refunded', entitlementsRevoked: true });
  });

  // Reviews moderation
  router.get('/admin/reviews', (_req, res) => {
    const reviews = db
      .prepare(
        `SELECT r.*, b.title AS book_title, u.name AS user_name
         FROM reviews r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.user_id
         ORDER BY CASE r.status WHEN 'pending' THEN 0 ELSE 1 END, r.created_at DESC`
      )
      .all();
    res.json({ reviews });
  });

  router.patch('/admin/reviews/:id', (req, res) => {
    const status = String(req.body?.status || '');
    if (!['approved', 'rejected'].includes(status)) {
      res.status(400).json({ error: 'Invalid review status.' });
      return;
    }
    db.prepare('UPDATE reviews SET status = ? WHERE id = ?').run(status, req.params.id);
    res.json({ ok: true });
  });

  // Users & Roles
  router.get('/admin/users', (_req, res) => {
    const users = db
      .prepare('SELECT id, name, email, role, created_at FROM users ORDER BY created_at DESC')
      .all();
    res.json({ users });
  });

  router.patch('/admin/users/:id/role', (req, res) => {
    const role = String(req.body?.role || '');
    if (!['reader', 'author', 'admin'].includes(role)) {
      res.status(400).json({ error: 'Invalid role.' });
      return;
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, req.params.id);
    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'user.role_changed', 'user', ?, ?)`
    ).run(randomId('aud'), req.user!.id, req.params.id, JSON.stringify({ role }));
    res.json({ ok: true });
  });

  // Platform settings
  router.get('/admin/settings', (_req, res) => {
    res.json(getPlatformSettings(db));
  });

  router.put('/admin/settings', (req, res) => {
    const commissionPercent = Math.max(0, Math.min(50, Math.round(Number(req.body?.commissionPercent ?? 15))));
    const indiaGstPercent = Math.max(0, Math.min(28, Math.round(Number(req.body?.indiaGstPercent ?? 12))));
    const intlVatPercent = Math.max(0, Math.min(28, Math.round(Number(req.body?.intlVatPercent ?? 0))));

    db.prepare(
      `UPDATE platform_settings SET commission_percent = ?, india_gst_percent = ?, intl_vat_percent = ? WHERE id = 'default'`
    ).run(commissionPercent, indiaGstPercent, intlVatPercent);

    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'settings.updated', 'platform_settings', 'default', ?)`
    ).run(
      randomId('aud'),
      req.user!.id,
      JSON.stringify({ commissionPercent, indiaGstPercent, intlVatPercent })
    );

    res.json(getPlatformSettings(db));
  });

  // Audit logs
  router.get('/admin/audit-logs', (_req, res) => {
    const logs = db
      .prepare(
        `SELECT al.*, u.name AS actor_name, u.email AS actor_email
         FROM audit_logs al
         JOIN users u ON u.id = al.actor_user_id
         ORDER BY al.created_at DESC
         LIMIT 100`
      )
      .all();
    res.json({ logs });
  });

  return router;
}
