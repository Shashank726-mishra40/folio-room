import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { EntitlementRecord } from './types.js';

export class EntitlementsRepository {
  constructor(private readonly db: DbConnection) {}

  findByUserAndBook(userId: string, bookId: string): EntitlementRecord | undefined {
    return this.db
      .prepare('SELECT * FROM entitlements WHERE user_id = ? AND book_id = ? AND revoked_at IS NULL')
      .get(userId, bookId) as EntitlementRecord | undefined;
  }

  listByUser(userId: string): EntitlementRecord[] {
    return this.db
      .prepare(
        'SELECT * FROM entitlements WHERE user_id = ? AND revoked_at IS NULL ORDER BY granted_at DESC',
      )
      .all(userId) as EntitlementRecord[];
  }

  grant(userId: string, bookId: string, bookFormatId: string, orderItemId: string, downloadLimit = 10): void {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO entitlements (
          id, user_id, book_id, book_format_id, order_item_id, granted_at, revoked_at,
          download_count, download_limit, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?)
         ON CONFLICT(user_id, book_format_id) WHERE revoked_at IS NULL DO NOTHING`,
      )
      .run(uuidv7(), userId, bookId, bookFormatId, orderItemId, ts, downloadLimit, ts, ts);
  }

  revokeForOrder(orderId: string): number {
    const ts = nowIso();
    const info = this.db
      .prepare(
        `UPDATE entitlements SET revoked_at = ?, updated_at = ?
         WHERE revoked_at IS NULL AND order_item_id IN (SELECT id FROM order_items WHERE order_id = ?)`,
      )
      .run(ts, ts, orderId);
    return info.changes;
  }

  incrementDownloadCountAtomically(userId: string, bookId: string): EntitlementRecord | null {
    const info = this.db
      .prepare(
        `UPDATE entitlements
         SET download_count = download_count + 1, updated_at = ?
         WHERE user_id = ? AND book_id = ? AND revoked_at IS NULL AND download_count < download_limit`,
      )
      .run(nowIso(), userId, bookId);
    if (info.changes !== 1) return null;
    return this.findByUserAndBook(userId, bookId) ?? null;
  }
}
