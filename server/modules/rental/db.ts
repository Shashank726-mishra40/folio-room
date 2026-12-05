import { DbInstance } from '../../db.js';
import { randomId } from '../../crypto.js';
import { nowIso } from './clock.js';

const initializedDbs = new WeakSet<DbInstance>();

const DEMO_OFFERS: Array<{
  bookId: string;
  plans: Array<{ durationDays: number; pricePaise: number }>;
}> = [
  {
    bookId: 'book-grid',
    plans: [
      { durationDays: 7, pricePaise: 19900 },
      { durationDays: 30, pricePaise: 49900 },
      { durationDays: 90, pricePaise: 99900 }
    ]
  },
  {
    bookId: 'book-loud',
    plans: [
      { durationDays: 7, pricePaise: 14900 },
      { durationDays: 30, pricePaise: 39900 }
    ]
  },
  {
    bookId: 'book-rules-of-marks',
    plans: [
      { durationDays: 7, pricePaise: 17900 },
      { durationDays: 30, pricePaise: 44900 },
      { durationDays: 60, pricePaise: 74900 }
    ]
  },
  {
    bookId: 'book-type-weather',
    plans: [
      { durationDays: 14, pricePaise: 24900 },
      { durationDays: 30, pricePaise: 44900 }
    ]
  }
];

/**
 * Ensures additive rental module tables & indexes exist.
 * Invoked only when RENTAL_ENABLED is active.
 */
export function ensureRentalTables(db: DbInstance): void {
  if (initializedDbs.has(db)) return;

  db.exec(`
    CREATE TABLE IF NOT EXISTS rental_offers (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL UNIQUE REFERENCES books(id) ON DELETE CASCADE,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS rental_plans (
      id TEXT PRIMARY KEY,
      offer_id TEXT NOT NULL REFERENCES rental_offers(id) ON DELETE CASCADE,
      duration_days INTEGER NOT NULL,
      price_paise INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE UNIQUE INDEX IF NOT EXISTS idx_rental_plans_offer_duration_active
      ON rental_plans(offer_id, duration_days)
      WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS rentals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES rental_plans(id),
      price_paise INTEGER NOT NULL,
      duration_days INTEGER NOT NULL,
      starts_at TEXT,
      ends_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending_payment',
      order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      parent_rental_id TEXT REFERENCES rentals(id) ON DELETE SET NULL,
      pending_expires_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_rentals_user_book_status
      ON rentals(user_id, book_id, status);

    CREATE INDEX IF NOT EXISTS idx_rentals_ends_at
      ON rentals(ends_at);

    CREATE TABLE IF NOT EXISTS rental_events (
      id TEXT PRIMARY KEY,
      rental_id TEXT NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_rental_events_rental_created
      ON rental_events(rental_id, created_at);

    CREATE TABLE IF NOT EXISTS rental_cart_items (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES rental_plans(id) ON DELETE CASCADE,
      mode TEXT NOT NULL DEFAULT 'rent',
      target_rental_id TEXT REFERENCES rentals(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_id, book_id)
    );
  `);

  const count = (db.prepare('SELECT COUNT(*) AS c FROM rental_offers').get() as { c: number }).c;
  if (count === 0) {
    const insOffer = db.prepare(
      'INSERT INTO rental_offers (id, book_id, is_enabled) VALUES (?, ?, 1)'
    );
    const insPlan = db.prepare(
      'INSERT INTO rental_plans (id, offer_id, duration_days, price_paise, is_active) VALUES (?, ?, ?, ?, 1)'
    );
    db.transaction(() => {
      for (const demo of DEMO_OFFERS) {
        const bookExists = db.prepare('SELECT id FROM books WHERE id = ?').get(demo.bookId);
        if (!bookExists) continue;
        const offerId = `ro_${demo.bookId}`;
        insOffer.run(offerId, demo.bookId);
        for (const p of demo.plans) {
          insPlan.run(`rp_${demo.bookId}_${p.durationDays}d`, offerId, p.durationDays, p.pricePaise);
        }
      }
    })();
  }

  initializedDbs.add(db);
}

const SENSITIVE_KEYS = new Set(['email', 'card', 'cardNumber', 'pan', 'cvv', 'token', 'password']);

export function sanitizeEventPayload(raw: Record<string, unknown>): string {
  const safe: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (SENSITIVE_KEYS.has(k)) continue;
    safe[k] = v;
  }
  return JSON.stringify(safe);
}

export function recordRentalEvent(
  db: DbInstance,
  rentalId: string,
  type: 'created' | 'paid' | 'extended' | 'expired' | 'refunded' | 'cancelled',
  payload: Record<string, unknown>
): void {
  db.prepare(
    'INSERT INTO rental_events (id, rental_id, type, payload, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(randomId('revt'), rentalId, type, sanitizeEventPayload(payload), nowIso());
}
