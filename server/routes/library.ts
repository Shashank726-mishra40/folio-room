import { Router } from 'express';
import { DbInstance } from '../db.js';
import { CONFIG } from '../config.js';
import { requireAuth } from '../middleware/auth.js';
import {
  buildPdfBuffer,
  createSignedDownloadUrl,
  verifySignedDownloadToken
} from '../services/storage.js';

function buildFullBookPages(book: Record<string, any>, samples: Array<{ page_number: number; content: string }>): Array<{ pageNumber: number; content: string }> {
  const basePages = samples.map((s) => ({
    pageNumber: s.page_number,
    content: s.content
  }));

  const extraChapters = [
    {
      pageNumber: basePages.length + 1,
      content: `Part II · Studio Field Notes\n\nEvery layout in ${book.title} begins with physical constraints: paper grain, margin proportion, and reading distance. Apply a disciplined column rhythm and check optical balance across spreads before finalising colour plates.`
    },
    {
      pageNumber: basePages.length + 2,
      content: `Part III · Production & Print Specification\n\nEdition: ${book.edition}\nTotal Volume Length: ${book.pages} pages\nCategory: ${book.category}\n\nKeep line measures comfortable (55–68 characters), maintain accessible luminance contrast, and verify ink coverage against uncoated stock proofs.`
    },
    {
      pageNumber: basePages.length + 3,
      content: `Colophon & Reader License\n\nThank you for supporting independent design publishing on Folio Room. Licensed exclusively for personal digital reading under order confirmation.`
    }
  ];

  return [...basePages, ...extraChapters];
}

export function createLibraryRouter(db: DbInstance): Router {
  const router = Router();

  router.get('/library', requireAuth, (req, res) => {
    const entitlements = db
      .prepare(
        `SELECT e.id AS entitlement_id, e.book_id, e.downloads_used, e.max_downloads, e.granted_at,
                b.title, b.slug, b.category, b.year, b.pages, b.cover_id, b.cover_image,
                b.cover_color, b.spine_color, b.endpaper_color, b.note,
                a.display_name AS author_name, a.slug AS author_slug,
                o.order_number
         FROM entitlements e
         JOIN books b ON b.id = e.book_id
         JOIN authors a ON a.id = b.author_id
         JOIN orders o ON o.id = e.order_id
         WHERE e.user_id = ? AND e.revoked_at IS NULL
         ORDER BY e.granted_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, any>>;

    const physicalOrders = db
      .prepare(
        `SELECT o.id AS order_id, o.order_number, o.status AS order_status,
                o.shipping_status, o.tracking_url, o.created_at,
                oi.format_type, oi.quantity, oi.unit_price_minor,
                b.id AS book_id, b.title, b.slug, b.cover_image, b.cover_color,
                a.display_name AS author_name
         FROM orders o
         JOIN order_items oi ON oi.order_id = o.id
         JOIN books b ON b.id = oi.book_id
         JOIN authors a ON a.id = b.author_id
         WHERE o.user_id = ? AND oi.format_type != 'ebook' AND o.status IN ('paid', 'fulfilled')
         ORDER BY o.created_at DESC`
      )
      .all(req.user!.id);

    res.json({ ebooks: entitlements, physicalOrders });
  });

  router.get('/orders', requireAuth, (req, res) => {
    const orders = db
      .prepare(
        `SELECT id, order_number, status, subtotal_minor, tax_minor, cgst_minor, sgst_minor,
                igst_minor, discount_minor, total_minor, currency, coupon_code, gateway,
                shipping_status, tracking_url, created_at
         FROM orders
         WHERE user_id = ?
         ORDER BY created_at DESC`
      )
      .all(req.user!.id) as Array<Record<string, any>>;

    const itemStmt = db.prepare(
      `SELECT oi.book_id, oi.format_type, oi.unit_price_minor, oi.quantity, b.title, b.slug
       FROM order_items oi
       JOIN books b ON b.id = oi.book_id
       WHERE oi.order_id = ?`
    );

    const hydrated = orders.map((o) => ({
      ...o,
      items: itemStmt.all(o.id)
    }));

    res.json({ orders: hydrated });
  });

  router.get('/orders/:id/invoice.pdf', requireAuth, (req, res) => {
    const order = db
      .prepare('SELECT * FROM orders WHERE (id = ? OR order_number = ?) AND user_id = ?')
      .get(req.params.id, req.params.id, req.user!.id) as Record<string, any> | undefined;

    if (!order) {
      res.status(404).json({ error: 'Invoice not found.' });
      return;
    }

    const items = db
      .prepare(
        `SELECT oi.*, b.title
         FROM order_items oi
         JOIN books b ON b.id = oi.book_id
         WHERE oi.order_id = ?`
      )
      .all(order.id) as Array<Record<string, any>>;

    const fmt = (minor: number) => `${order.currency} ${(minor / 100).toFixed(2)}`;
    const lines = [
      `Tax Invoice / Receipt — ${order.order_number}`,
      `Seller: ${CONFIG.sellerName}`,
      `GSTIN: ${CONFIG.sellerGstin} | State: ${CONFIG.sellerState}`,
      `Customer: ${req.user!.name} (${req.user!.email})`,
      `Date: ${order.created_at} | Status: ${String(order.status).toUpperCase()}`,
      `Gateway: ${order.gateway} | Ref: ${order.gateway_payment_id || 'Pending'}`,
      '------------------------------------------------------------',
      ...items.map(
        (it) =>
          `${it.title} (${it.format_type}) x${it.quantity} — ${fmt(it.unit_price_minor * it.quantity)}`
      ),
      '------------------------------------------------------------',
      `Subtotal: ${fmt(order.subtotal_minor)}`,
      `Discount${order.coupon_code ? ` (${order.coupon_code})` : ''}: -${fmt(order.discount_minor)}`,
      ...(order.cgst_minor > 0 || order.sgst_minor > 0
        ? [`CGST: ${fmt(order.cgst_minor)}`, `SGST: ${fmt(order.sgst_minor)}`]
        : order.igst_minor > 0
          ? [`IGST: ${fmt(order.igst_minor)}`]
          : [`Tax: ${fmt(order.tax_minor)}`]),
      `Total Paid: ${fmt(order.total_minor)}`
    ];

    const pdf = buildPdfBuffer(`Folio Room Tax Invoice ${order.order_number}`, [lines]);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="invoice-${order.order_number}.pdf"`);
    res.send(pdf);
  });

  router.get('/library/:bookId/read', requireAuth, (req, res) => {
    const ent = db
      .prepare(
        `SELECT e.*, b.title, b.slug, b.pages, b.edition, b.category, b.ebook_s3_key,
                a.display_name AS author_name
         FROM entitlements e
         JOIN books b ON b.id = e.book_id
         JOIN authors a ON a.id = b.author_id
         WHERE e.user_id = ? AND (e.book_id = ? OR b.slug = ?) AND e.revoked_at IS NULL
         LIMIT 1`
      )
      .get(req.user!.id, req.params.bookId, req.params.bookId) as Record<string, any> | undefined;

    if (!ent) {
      res.status(403).json({ error: 'Purchase required to read the full ebook.' });
      return;
    }

    const samples = db
      .prepare('SELECT page_number, content FROM samples WHERE book_id = ? ORDER BY page_number ASC')
      .all(ent.book_id) as Array<{ page_number: number; content: string }>;

    const fullPages = buildFullBookPages(ent, samples);
    const signed = createSignedDownloadUrl({
      entitlementId: ent.id,
      userId: req.user!.id,
      bookId: ent.book_id,
      s3Key: ent.ebook_s3_key || `ebooks/${ent.slug}.pdf`,
      ttlSeconds: 300
    });

    res.json({
      bookId: ent.book_id,
      title: ent.title,
      authorName: ent.author_name,
      downloadsUsed: ent.downloads_used,
      maxDownloads: ent.max_downloads,
      signedUrl: signed.url,
      expiresAt: signed.expiresAt,
      pages: fullPages
    });
  });

  router.post('/library/:bookId/download-link', requireAuth, (req, res) => {
    const ent = db
      .prepare(
        `SELECT e.*, b.slug, b.ebook_s3_key
         FROM entitlements e
         JOIN books b ON b.id = e.book_id
         WHERE e.user_id = ? AND (e.book_id = ? OR b.slug = ?) AND e.revoked_at IS NULL
         LIMIT 1`
      )
      .get(req.user!.id, req.params.bookId, req.params.bookId) as Record<string, any> | undefined;

    if (!ent) {
      res.status(403).json({ error: 'No active ebook entitlement found.' });
      return;
    }

    if (ent.downloads_used >= ent.max_downloads) {
      res.status(429).json({
        error: `Download limit reached (${ent.max_downloads} of ${ent.max_downloads} used).`
      });
      return;
    }

    const signed = createSignedDownloadUrl({
      entitlementId: ent.id,
      userId: req.user!.id,
      bookId: ent.book_id,
      s3Key: ent.ebook_s3_key || `ebooks/${ent.slug}.pdf`,
      ttlSeconds: 300
    });

    res.json({
      url: signed.url,
      expiresAt: signed.expiresAt,
      downloadsUsed: ent.downloads_used,
      maxDownloads: ent.max_downloads
    });
  });

  router.get('/downloads/signed', (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : '';
    const payload = verifySignedDownloadToken(token);
    if (!payload) {
      res.status(403).json({ error: 'Signed download link is invalid or expired.' });
      return;
    }

    const ent = db
      .prepare(
        `SELECT e.*, b.title, b.slug, b.pages, b.edition, b.category
         FROM entitlements e
         JOIN books b ON b.id = e.book_id
         WHERE e.id = ? AND e.user_id = ? AND e.revoked_at IS NULL`
      )
      .get(payload.entitlementId, payload.userId) as Record<string, any> | undefined;

    if (!ent) {
      res.status(403).json({ error: 'Entitlement revoked or unavailable.' });
      return;
    }

    if (ent.downloads_used >= ent.max_downloads) {
      res.status(429).json({ error: 'Maximum download limit (5) exceeded for this purchase.' });
      return;
    }

    db.prepare('UPDATE entitlements SET downloads_used = downloads_used + 1 WHERE id = ?').run(ent.id);

    const samples = db
      .prepare('SELECT page_number, content FROM samples WHERE book_id = ? ORDER BY page_number ASC')
      .all(ent.book_id) as Array<{ page_number: number; content: string }>;

    const fullPages = buildFullBookPages(ent, samples).map((p) =>
      p.content.split('\n').flatMap((line) => {
        if (!line) return [' '];
        const chunks: string[] = [];
        for (let i = 0; i < line.length; i += 78) {
          chunks.push(line.slice(i, i + 78));
        }
        return chunks;
      })
    );

    const pdf = buildPdfBuffer(`${ent.title} — Folio Room Digital Edition`, fullPages);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${ent.slug}.pdf"`);
    res.send(pdf);
  });

  return router;
}
