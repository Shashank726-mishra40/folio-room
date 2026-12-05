import { DbInstance, getPlatformSettings } from '../../db.js';
import { CONFIG, SupportedCurrency } from '../../config.js';
import { hmacSha256Hex, randomId, safeCompareHex } from '../../crypto.js';
import { calculateCommissionSplit } from '../../domain/pricing.js';
import { nowIso, nowMs } from './clock.js';
import { ensureRentalTables, recordRentalEvent } from './db.js';
import {
  MS_PER_DAY,
  PENDING_RENTAL_TIMEOUT_MS,
  calcPerDayPaise,
  computeRentalRefundPaise,
  computeRentalWindow,
  formatPerDayInrLabel
} from './domain.js';

export interface ActiveRentalChain {
  headRentalId: string;
  userId: string;
  bookId: string;
  startsAtMs: number;
  endsAtMs: number;
  startsAt: string;
  endsAt: string;
  secondsLeft: number;
  daysLeft: number;
  segments: Array<Record<string, any>>;
}

/**
 * Resolves the active non-expired chain of rentals for a reader + book.
 * Handles renewals/extensions seamlessly with zero gap and a single unified endsAt.
 */
export function getActiveChainForUserBook(
  db: DbInstance,
  userId: string,
  bookId: string,
  currentMs: number = nowMs()
): ActiveRentalChain | null {
  ensureRentalTables(db);
  const rows = db
    .prepare(
      `SELECT * FROM rentals
       WHERE user_id = ? AND book_id = ? AND status = 'active'
       ORDER BY starts_at ASC, created_at ASC`
    )
    .all(userId, bookId) as Array<Record<string, any>>;

  if (!rows.length) return null;

  // Filter segments whose UTC timestamps are valid; an access chain exists if at least one
  // segment has already started (starts_at <= currentMs) AND not all segments have expired (max ends_at > currentMs).
  let minStartMs: number | null = null;
  let maxEndMs: number | null = null;
  let hasStartedSegment = false;
  let headRentalId = rows[0].id;

  const validSegments: Array<Record<string, any>> = [];
  for (const r of rows) {
    if (!r.starts_at || !r.ends_at) continue;
    const s = Date.parse(r.starts_at);
    const e = Date.parse(r.ends_at);
    if (Number.isNaN(s) || Number.isNaN(e)) continue;
    if (e <= currentMs) continue; // already past this segment
    validSegments.push(r);
    if (minStartMs === null || s < minStartMs) {
      minStartMs = s;
      headRentalId = r.id;
    }
    if (maxEndMs === null || e > maxEndMs) {
      maxEndMs = e;
    }
    if (s <= currentMs && currentMs < e) {
      hasStartedSegment = true;
      headRentalId = r.id;
    }
  }

  if (!hasStartedSegment || minStartMs === null || maxEndMs === null || currentMs >= maxEndMs) {
    return null;
  }

  const secondsLeft = Math.max(0, Math.floor((maxEndMs - currentMs) / 1000));
  const daysLeft = Math.max(1, Math.ceil((maxEndMs - currentMs) / MS_PER_DAY));

  return {
    headRentalId,
    userId,
    bookId,
    startsAtMs: minStartMs,
    endsAtMs: maxEndMs,
    startsAt: new Date(minStartMs).toISOString(),
    endsAt: new Date(maxEndMs).toISOString(),
    secondsLeft,
    daysLeft,
    segments: validSegments
  };
}

/**
 * Checks whether a specific rental (or its active extension chain) grants live access right now.
 * Strictly rejects any request where status != 'active' or currentMs >= ends_at,
 * independent of whether the background expiry sweep has run yet.
 */
export function checkRentalAccess(
  db: DbInstance,
  rentalId: string,
  userId: string,
  currentMs: number = nowMs()
):
  | {
      allowed: true;
      rental: Record<string, any>;
      chain: ActiveRentalChain;
    }
  | {
      allowed: false;
      code: 'RENTAL_NOT_FOUND' | 'RENTAL_EXPIRED' | 'PAYMENT_PENDING';
      error: string;
      rental?: Record<string, any>;
    } {
  ensureRentalTables(db);
  const rental = db
    .prepare('SELECT * FROM rentals WHERE id = ? AND user_id = ?')
    .get(rentalId, userId) as Record<string, any> | undefined;

  if (!rental) {
    return { allowed: false, code: 'RENTAL_NOT_FOUND', error: 'Rental not found.' };
  }

  if (rental.status === 'pending_payment') {
    return { allowed: false, code: 'PAYMENT_PENDING', error: 'Rental payment is still pending.', rental };
  }

  if (rental.status !== 'active') {
    return {
      allowed: false,
      code: 'RENTAL_EXPIRED',
      error: 'Your rental has ended. Rent again or buy the eBook.',
      rental
    };
  }

  const chain = getActiveChainForUserBook(db, userId, rental.book_id, currentMs);
  if (!chain) {
    return {
      allowed: false,
      code: 'RENTAL_EXPIRED',
      error: 'Your rental has ended. Rent again or buy the eBook.',
      rental
    };
  }

  return { allowed: true, rental, chain };
}

/**
 * Activates all pending_payment rentals attached to a verified paid order.
 * Idempotent: already-active rentals are skipped cleanly.
 */
export function activateRentalsForOrder(
  db: DbInstance,
  params: {
    orderId: string;
    gateway: 'razorpay' | 'stripe' | 'payments';
    gatewayPaymentId: string;
    confirmedAtMs?: number;
  }
): Array<Record<string, any>> {
  ensureRentalTables(db);
  const confirmedAtMs = params.confirmedAtMs ?? nowMs();

  const pendingRentals = db
    .prepare(
      `SELECT * FROM rentals
       WHERE order_id = ? AND status = 'pending_payment'
       ORDER BY created_at ASC`
    )
    .all(params.orderId) as Array<Record<string, any>>;

  if (!pendingRentals.length) return [];

  const activated: Array<Record<string, any>> = [];

  db.transaction(() => {
    for (const r of pendingRentals) {
      // Find any existing active rental end date for this user + book so renewals chain with zero gap
      const latestActive = db
        .prepare(
          `SELECT id, ends_at FROM rentals
           WHERE user_id = ? AND book_id = ? AND status = 'active' AND ends_at IS NOT NULL
           ORDER BY ends_at DESC LIMIT 1`
        )
        .get(r.user_id, r.book_id) as { id: string; ends_at: string } | undefined;

      const existingEndsAtMs = latestActive ? Date.parse(latestActive.ends_at) : null;
      const win = computeRentalWindow({
        confirmedAtMs,
        durationDays: r.duration_days,
        existingEndsAtMs: existingEndsAtMs && !Number.isNaN(existingEndsAtMs) ? existingEndsAtMs : null
      });

      const startsAtIso = new Date(win.startsAtMs).toISOString();
      const endsAtIso = new Date(win.endsAtMs).toISOString();
      const parentId = win.isExtension && latestActive ? latestActive.id : r.parent_rental_id;

      db.prepare(
        `UPDATE rentals
         SET status = 'active',
             starts_at = ?,
             ends_at = ?,
             parent_rental_id = ?,
             pending_expires_at = NULL
         WHERE id = ? AND status = 'pending_payment'`
      ).run(startsAtIso, endsAtIso, parentId ?? null, r.id);

      recordRentalEvent(db, r.id, win.isExtension ? 'extended' : 'paid', {
        orderId: params.orderId,
        gateway: params.gateway,
        durationDays: r.duration_days,
        pricePaise: r.price_paise,
        startsAt: startsAtIso,
        endsAt: endsAtIso,
        parentRentalId: parentId || null
      });

      const updated = db.prepare('SELECT * FROM rentals WHERE id = ?').get(r.id) as Record<string, any>;
      activated.push(updated);
    }

    // Clear rental cart lines matching the activated bookIds for this user
    for (const act of activated) {
      db.prepare('DELETE FROM rental_cart_items WHERE user_id = ? AND book_id = ?').run(
        act.user_id,
        act.book_id
      );
    }
  })();

  return activated;
}

/**
 * Refunds a rental (default: full refund; prorated: unused remaining duration only)
 * and immediately ends access for that rental and any chained active extensions tied to it.
 */
export function refundRental(
  db: DbInstance,
  params: {
    rentalId: string;
    actorUserId: string;
    prorated?: boolean;
    reason?: string;
    currentMs?: number;
  }
): { ok: true; refundPaise: number; rental: Record<string, any> } {
  ensureRentalTables(db);
  const currentMs = params.currentMs ?? nowMs();
  const prorated = Boolean(params.prorated);

  const rental = db.prepare('SELECT * FROM rentals WHERE id = ?').get(params.rentalId) as
    | Record<string, any>
    | undefined;

  if (!rental) {
    throw Object.assign(new Error('Rental not found.'), { statusCode: 404, code: 'RENTAL_NOT_FOUND' });
  }
  if (rental.status === 'refunded') {
    throw Object.assign(new Error('Rental has already been refunded.'), {
      statusCode: 400,
      code: 'ALREADY_REFUNDED'
    });
  }
  if (rental.status === 'pending_payment' || rental.status === 'cancelled') {
    throw Object.assign(new Error('Only paid rentals can be refunded.'), {
      statusCode: 400,
      code: 'RENTAL_NOT_PAID'
    });
  }

  const startsAtMs = rental.starts_at ? Date.parse(rental.starts_at) : null;
  const endsAtMs = rental.ends_at ? Date.parse(rental.ends_at) : null;
  const refundPaise = computeRentalRefundPaise({
    pricePaise: rental.price_paise,
    startsAtMs: startsAtMs && !Number.isNaN(startsAtMs) ? startsAtMs : null,
    endsAtMs: endsAtMs && !Number.isNaN(endsAtMs) ? endsAtMs : null,
    nowMs: currentMs,
    prorated
  });

  db.transaction(() => {
    // End access immediately for this rental (and any downstream extension chained to it)
    db.prepare(`UPDATE rentals SET status = 'refunded' WHERE id = ?`).run(rental.id);
    db.prepare(
      `UPDATE rentals SET status = 'refunded'
       WHERE user_id = ? AND book_id = ? AND status = 'active' AND parent_rental_id = ?`
    ).run(rental.user_id, rental.book_id, rental.id);

    recordRentalEvent(db, rental.id, 'refunded', {
      actorUserId: params.actorUserId,
      prorated,
      refundPaise,
      reason: params.reason || 'Admin refund'
    });

    if (rental.order_id) {
      // Only mark the parent order refunded if the order contains no un-refunded non-rental items
      const otherOrderItems = (
        db.prepare('SELECT COUNT(*) AS c FROM order_items WHERE order_id = ?').get(rental.order_id) as {
          c: number;
        }
      ).c;
      if (otherOrderItems === 0) {
        db.prepare(
          `UPDATE orders SET status = 'refunded', updated_at = datetime('now') WHERE id = ?`
        ).run(rental.order_id);
      }
      db.prepare(
        `INSERT INTO payment_logs (id, order_id, gateway, event, status, reference_id)
         VALUES (?, ?, 'admin', 'rental.refunded', 'refunded', ?)`
      ).run(randomId('plog'), rental.order_id, rental.id);
    }

    db.prepare(
      `INSERT INTO audit_logs (id, actor_user_id, action, entity_type, entity_id, details)
       VALUES (?, ?, 'rental.refunded', 'rental', ?, ?)`
    ).run(
      randomId('aud'),
      params.actorUserId,
      rental.id,
      JSON.stringify({ prorated, refundPaise, reason: params.reason || 'Admin refund' })
    );
  })();

  const updated = db.prepare('SELECT * FROM rentals WHERE id = ?').get(rental.id) as Record<string, any>;
  return { ok: true, refundPaise, rental: updated };
}

/**
 * Periodic expiry sweep: marks expired active rentals as 'ended' and abandons
 * unpaid pending_payment rentals past 30 minutes as 'cancelled'.
 */
export function runRentalExpirySweep(
  db: DbInstance,
  currentMs: number = nowMs()
): { expiredCount: number; cancelledPendingCount: number } {
  ensureRentalTables(db);
  const nowStr = new Date(currentMs).toISOString();

  const expiredActives = db
    .prepare(
      `SELECT id, user_id, book_id, ends_at FROM rentals
       WHERE status = 'active' AND ends_at IS NOT NULL AND ends_at <= ?`
    )
    .all(nowStr) as Array<{ id: string; user_id: string; book_id: string; ends_at: string }>;

  const stalePending = db
    .prepare(
      `SELECT id FROM rentals
       WHERE status = 'pending_payment' AND pending_expires_at IS NOT NULL AND pending_expires_at <= ?`
    )
    .all(nowStr) as Array<{ id: string }>;

  if (!expiredActives.length && !stalePending.length) {
    return { expiredCount: 0, cancelledPendingCount: 0 };
  }

  db.transaction(() => {
    for (const r of expiredActives) {
      db.prepare(`UPDATE rentals SET status = 'ended' WHERE id = ? AND status = 'active'`).run(r.id);
      recordRentalEvent(db, r.id, 'expired', { endsAt: r.ends_at, sweptAt: nowStr });
    }
    for (const p of stalePending) {
      db.prepare(
        `UPDATE rentals SET status = 'cancelled' WHERE id = ? AND status = 'pending_payment'`
      ).run(p.id);
      recordRentalEvent(db, p.id, 'cancelled', { reason: 'pending_payment_timeout', sweptAt: nowStr });
    }
  })();

  return {
    expiredCount: expiredActives.length,
    cancelledPendingCount: stalePending.length
  };
}

/**
 * Returns aggregated author rental net payout minor units for the shared payout ledger.
 */
export function getAuthorRentalNetTotalMinor(db: DbInstance, authorId: string): number {
  ensureRentalTables(db);
  const settings = getPlatformSettings(db);
  const rows = db
    .prepare(
      `SELECT r.price_paise
       FROM rentals r
       JOIN books b ON b.id = r.book_id
       WHERE b.author_id = ? AND r.status IN ('active', 'ended')`
    )
    .all(authorId) as Array<{ price_paise: number }>;

  let gross = 0;
  for (const r of rows) gross += r.price_paise;
  return calculateCommissionSplit(gross, settings.commissionPercent).authorEarningsMinor;
}

/**
 * Creates a short-lived signed content token strictly bounded by rental ends_at.
 */
export function signRentalContentToken(params: {
  rentalId: string;
  userId: string;
  bookId: string;
  endsAtMs: number;
}): string {
  const current = nowMs();
  const expMs = Math.min(params.endsAtMs, current + 60_000);
  const payloadB64 = Buffer.from(
    JSON.stringify({
      rentalId: params.rentalId,
      userId: params.userId,
      bookId: params.bookId,
      expMs
    }),
    'utf8'
  ).toString('base64url');
  const sig = hmacSha256Hex(payloadB64, CONFIG.jwtSecret);
  return `${payloadB64}.${sig}`;
}

export function verifyRentalContentToken(
  token: string,
  currentMs: number = nowMs()
): { rentalId: string; userId: string; bookId: string; expMs: number } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sig] = parts;
  const expected = hmacSha256Hex(payloadB64, CONFIG.jwtSecret);
  if (!safeCompareHex(sig, expected)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      rentalId: string;
      userId: string;
      bookId: string;
      expMs: number;
    };
    if (!parsed.expMs || currentMs >= parsed.expMs) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function formatPublicOffer(bookId: string, plans: Array<Record<string, any>>) {
  const sortedActive = plans
    .filter((p) => Boolean(p.is_active))
    .sort((a, b) => a.duration_days - b.duration_days)
    .map((p) => ({
      id: p.id,
      durationDays: p.duration_days,
      pricePaise: p.price_paise,
      perDayPaise: calcPerDayPaise(p.price_paise, p.duration_days),
      perDayLabel: formatPerDayInrLabel(p.price_paise, p.duration_days),
      isActive: true
    }));

  const shortest = sortedActive[0] || null;
  return {
    bookId,
    isEnabled: sortedActive.length > 0,
    minPricePaise: shortest ? shortest.pricePaise : null,
    minDurationDays: shortest ? shortest.durationDays : null,
    plans: sortedActive
  };
}

export function buildPendingExpiryIso(baseMs: number = nowMs()): string {
  return new Date(baseMs + PENDING_RENTAL_TIMEOUT_MS).toISOString();
}

export function buildFullBookPagesForRental(book: Record<string, any>, samples: Array<{ page_number: number; content: string }>) {
  const basePages = samples.map((s) => ({
    pageNumber: s.page_number,
    content: s.content
  }));
  return [
    ...basePages,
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
      content: `Rental Reading Colophon\n\nThank you for renting ${book.title} on Folio Room. Access lasts until your UTC expiry window closes.`
    }
  ];
}

export function startRentalExpiryScheduler(db: DbInstance): () => void {
  const timer = setInterval(() => {
    try {
      runRentalExpirySweep(db);
    } catch {
      // ignore closed-db in tests
    }
  }, 5 * 60 * 1000);
  if (typeof timer.unref === 'function') timer.unref();
  return () => clearInterval(timer);
}
