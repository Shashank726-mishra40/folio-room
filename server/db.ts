import Database from 'better-sqlite3';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { SEED_BOOKS, coverUrl } from '../prisma/seedData.js';
import { encryptSensitive, randomId } from './crypto.js';

export type DbInstance = Database.Database;

export function normalizeSearch(str: string): string {
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function createDatabase(dbPath?: string): DbInstance {
  const target =
    dbPath ||
    process.env.FOLIO_DB_PATH ||
    path.resolve(process.cwd(), 'folio_room.db');

  const db = new Database(target);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.function('norm_text', (val: unknown) =>
    typeof val === 'string' ? normalizeSearch(val) : ''
  );

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      google_id TEXT UNIQUE,
      role TEXT NOT NULL DEFAULT 'reader',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS authors (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      bio TEXT NOT NULL,
      avatar TEXT,
      payout_details_encrypted TEXT,
      verified INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      slug TEXT NOT NULL UNIQUE,
      category TEXT NOT NULL,
      year INTEGER NOT NULL,
      pages INTEGER NOT NULL,
      edition TEXT NOT NULL DEFAULT 'Digital & Print Edition',
      curator_score INTEGER NOT NULL DEFAULT 48,
      note TEXT NOT NULL,
      cover_id TEXT NOT NULL,
      cover_image TEXT NOT NULL,
      cover_color TEXT NOT NULL,
      spine_color TEXT NOT NULL,
      endpaper_color TEXT NOT NULL,
      base_tilt INTEGER NOT NULL DEFAULT 0,
      featured_order INTEGER,
      status TEXT NOT NULL DEFAULT 'draft',
      ebook_s3_key TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS formats (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      price_minor INTEGER NOT NULL,
      sale_price_minor INTEGER,
      currency TEXT NOT NULL DEFAULT 'INR',
      stock INTEGER,
      is_active INTEGER NOT NULL DEFAULT 1,
      UNIQUE(book_id, type)
    );

    CREATE TABLE IF NOT EXISTS samples (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL,
      content TEXT NOT NULL,
      is_preview INTEGER NOT NULL DEFAULT 1,
      UNIQUE(book_id, page_number)
    );

    CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      guest_token TEXT UNIQUE,
      currency TEXT NOT NULL DEFAULT 'INR',
      coupon_code TEXT,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      format_id TEXT NOT NULL REFERENCES formats(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1,
      UNIQUE(cart_id, format_id)
    );

    CREATE TABLE IF NOT EXISTS coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      discount_type TEXT NOT NULL,
      discount_value INTEGER NOT NULL,
      min_order_minor INTEGER NOT NULL DEFAULT 0,
      max_uses INTEGER NOT NULL DEFAULT 100,
      used_count INTEGER NOT NULL DEFAULT 0,
      expires_at TEXT,
      applicable_book_ids TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      order_number TEXT NOT NULL UNIQUE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending',
      subtotal_minor INTEGER NOT NULL,
      tax_minor INTEGER NOT NULL,
      cgst_minor INTEGER NOT NULL DEFAULT 0,
      sgst_minor INTEGER NOT NULL DEFAULT 0,
      igst_minor INTEGER NOT NULL DEFAULT 0,
      discount_minor INTEGER NOT NULL DEFAULT 0,
      total_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      coupon_code TEXT,
      gateway TEXT NOT NULL,
      gateway_order_id TEXT,
      gateway_payment_id TEXT,
      shipping_address_encrypted TEXT,
      shipping_state TEXT,
      shipping_country TEXT NOT NULL DEFAULT 'IN',
      shipping_status TEXT,
      tracking_url TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id),
      format_id TEXT NOT NULL REFERENCES formats(id),
      format_type TEXT NOT NULL,
      unit_price_minor INTEGER NOT NULL,
      quantity INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS entitlements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      format_id TEXT NOT NULL REFERENCES formats(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      downloads_used INTEGER NOT NULL DEFAULT 0,
      max_downloads INTEGER NOT NULL DEFAULT 5,
      revoked_at TEXT,
      granted_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, book_id, format_id, order_id)
    );

    CREATE TABLE IF NOT EXISTS shelves (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      PRIMARY KEY (user_id, book_id)
    );

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL,
      text TEXT NOT NULL,
      verified_purchase INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      author_reply TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, book_id)
    );

    CREATE TABLE IF NOT EXISTS webhook_events (
      id TEXT PRIMARY KEY,
      gateway TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      payload_hash TEXT NOT NULL,
      processed_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS payment_logs (
      id TEXT PRIMARY KEY,
      order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      gateway TEXT NOT NULL,
      event TEXT NOT NULL,
      status TEXT NOT NULL,
      reference_id TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      details TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS platform_settings (
      id TEXT PRIMARY KEY DEFAULT 'default',
      commission_percent INTEGER NOT NULL DEFAULT 15,
      india_gst_percent INTEGER NOT NULL DEFAULT 12,
      intl_vat_percent INTEGER NOT NULL DEFAULT 0,
      fx_rates_json TEXT NOT NULL DEFAULT '{"INR":1,"USD":0.012,"EUR":0.011,"GBP":0.0094}'
    );

    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
      amount_minor INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'paid',
      reference TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedIfEmpty(db);
  return db;
}

export function seedIfEmpty(db: DbInstance): void {
  const existingCount = (db.prepare('SELECT COUNT(*) as cnt FROM books').get() as { cnt: number }).cnt;
  if (existingCount > 0) return;

  const passwordHash = bcrypt.hashSync('folioroom123', 10);

  db.transaction(() => {
    db.prepare(`
      INSERT OR IGNORE INTO platform_settings (id, commission_percent, india_gst_percent, intl_vat_percent, fx_rates_json)
      VALUES ('default', 15, 12, 0, '{"INR":1,"USD":0.012,"EUR":0.011,"GBP":0.0094}')
    `).run();

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
    `).run('user-admin', 'Folio Curator Admin', 'admin@folioroom.test', passwordHash, 'admin');

    db.prepare(`
      INSERT INTO users (id, name, email, password_hash, role)
      VALUES (?, ?, ?, ?, ?)
    `).run('user-reader', 'Aarav Mehta', 'reader@folioroom.test', passwordHash, 'reader');

    const insertUser = db.prepare(
      `INSERT INTO users (id, name, email, password_hash, role) VALUES (?, ?, ?, ?, 'author')`
    );
    const insertAuthor = db.prepare(
      `INSERT INTO authors (id, user_id, display_name, slug, bio, payout_details_encrypted, verified) VALUES (?, ?, ?, ?, ?, ?, 1)`
    );
    const insertBook = db.prepare(`
      INSERT INTO books (
        id, author_id, title, slug, category, year, pages, curator_score, note,
        cover_id, cover_image, cover_color, spine_color, endpaper_color, base_tilt,
        featured_order, status, ebook_s3_key
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', ?)
    `);
    const insertFormat = db.prepare(`
      INSERT INTO formats (id, book_id, type, price_minor, sale_price_minor, currency, stock, is_active)
      VALUES (?, ?, ?, ?, ?, 'INR', ?, 1)
    `);
    const insertSample = db.prepare(`
      INSERT INTO samples (id, book_id, page_number, content, is_preview)
      VALUES (?, ?, ?, ?, 1)
    `);

    SEED_BOOKS.forEach((b, i) => {
      const authorUserId = `user-author-${i + 1}`;
      const authorId = `author-${i + 1}`;
      insertUser.run(authorUserId, b.authorName, `${b.authorSlug}@folioroom.test`, passwordHash);
      insertAuthor.run(
        authorId,
        authorUserId,
        b.authorName,
        b.authorSlug,
        b.authorBio,
        encryptSensitive(JSON.stringify({ bank: 'HDFC', accountLast4: '4821', ifsc: 'HDFC0000123' }))
      );
      insertBook.run(
        b.id,
        authorId,
        b.title,
        b.slug,
        b.category,
        b.year,
        b.pages,
        b.scoreTenths,
        b.note,
        b.coverId,
        coverUrl(b.coverId, 900),
        b.coverColor,
        b.spineColor,
        b.endpaperColor,
        b.baseTilt,
        i + 1,
        `ebooks/${b.slug}.pdf`
      );

      insertFormat.run(
        `${b.id}-ebook`,
        b.id,
        'ebook',
        b.pricesMinor.ebook,
        b.saleEbookMinor ?? null,
        null
      );
      insertFormat.run(
        `${b.id}-paperback`,
        b.id,
        'paperback',
        b.pricesMinor.paperback,
        null,
        b.stock.paperback
      );
      insertFormat.run(
        `${b.id}-hardcover`,
        b.id,
        'hardcover',
        b.pricesMinor.hardcover,
        null,
        b.stock.hardcover
      );

      b.samples.forEach((content, pIdx) => {
        insertSample.run(`${b.id}-sample-${pIdx + 1}`, b.id, pIdx + 1, content);
      });
    });

    db.prepare(`
      INSERT INTO coupons (id, code, discount_type, discount_value, min_order_minor, max_uses, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run('coupon-curious15', 'CURIOUS15', 'percent', 15, 100000, 500);

    db.prepare(`
      INSERT INTO coupons (id, code, discount_type, discount_value, min_order_minor, max_uses, is_active)
      VALUES (?, ?, ?, ?, ?, ?, 1)
    `).run('coupon-folio200', 'FOLIO200', 'flat', 20000, 120000, 200);

    // Seed an approved verified review on GRID so book details display reviews right away
    db.prepare(`
      INSERT INTO reviews (id, user_id, book_id, rating, text, verified_purchase, status)
      VALUES (?, 'user-reader', 'book-grid', 5, 'Every layout reconstruction feels like sitting beside an editorial master.', 1, 'approved')
    `).run(randomId('rev'));
  })();
}

export function getPlatformSettings(db: DbInstance): {
  commissionPercent: number;
  indiaGstPercent: number;
  intlVatPercent: number;
  fxRates: Record<string, number>;
} {
  const row = db
    .prepare('SELECT * FROM platform_settings WHERE id = ?')
    .get('default') as {
    commission_percent: number;
    india_gst_percent: number;
    intl_vat_percent: number;
    fx_rates_json: string;
  };
  let fxRates: Record<string, number> = { INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0094 };
  try {
    fxRates = JSON.parse(row.fx_rates_json);
  } catch {
    // keep default
  }
  return {
    commissionPercent: row.commission_percent,
    indiaGstPercent: row.india_gst_percent,
    intlVatPercent: row.intl_vat_percent,
    fxRates
  };
}
