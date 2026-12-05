import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { AuditLogRecord } from './types.js';

export class AdminRepository {
  constructor(private readonly db: DbConnection) {}

  writeAuditLog(entry: {
    actorId: string | null;
    actorRole: string;
    action: string;
    entityType: string;
    entityId: string;
    before?: unknown;
    after?: unknown;
    ipHash?: string | null;
  }): void {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO audit_logs (
          id, actor_id, action, entity_type, entity_id,
          before, after, ip_hash, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        uuidv7(),
        entry.actorId ?? 'system',
        entry.action,
        entry.entityType,
        entry.entityId,
        entry.before !== undefined ? JSON.stringify(entry.before) : null,
        entry.after !== undefined ? JSON.stringify(entry.after) : null,
        entry.ipHash ?? 'unknown',
        ts,
        ts,
      );
  }

  listAuditLogs(limit = 50): AuditLogRecord[] {
    return this.db
      .prepare(
        'SELECT id, actor_id, action, entity_type, entity_id, before AS before_json, after AS after_json, ip_hash, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?',
      )
      .all(limit) as AuditLogRecord[];
  }

  listBooks(status?: string) {
    if (status) {
      return this.db
        .prepare(
          `SELECT b.*, a.display_name AS authorDisplayName
           FROM books b JOIN authors a ON a.id = b.author_id
           WHERE b.status = ? AND b.deleted_at IS NULL ORDER BY b.created_at DESC`,
        )
        .all(status);
    }
    return this.db
      .prepare(
        `SELECT b.*, a.display_name AS authorDisplayName
         FROM books b JOIN authors a ON a.id = b.author_id
         WHERE b.deleted_at IS NULL ORDER BY b.created_at DESC`,
      )
      .all();
  }

  listOrders() {
    return this.db.prepare('SELECT * FROM orders ORDER BY created_at DESC LIMIT 100').all();
  }

  listRentals() {
    return this.db
      .prepare(
        `SELECT r.*, b.title AS bookTitle, u.name AS readerName, rp.duration_days AS durationDays
         FROM rentals r
         JOIN books b ON b.id = r.book_id
         JOIN users u ON u.id = r.user_id
         JOIN rental_plans rp ON rp.id = r.plan_id
         ORDER BY r.created_at DESC LIMIT 100`,
      )
      .all();
  }

  findPayoutWithAuthorEmail(payoutId: string) {
    return this.db
      .prepare(
        `SELECT p.*, u.email AS authorEmail, a.display_name AS authorName
         FROM payouts p
         JOIN authors a ON a.id = p.author_id
         JOIN users u ON u.id = a.user_id
         WHERE p.id = ?`,
      )
      .get(payoutId) as
      | {
          id: string;
          author_id: string;
          amount_paise: number;
          status: string;
          reference: string | null;
          authorEmail: string;
          authorName: string;
        }
      | undefined;
  }

  markPayoutPaid(payoutId: string, reference: string): void {
    const ts = nowIso();
    this.db
      .prepare("UPDATE payouts SET status = 'paid', reference = ?, paid_at = ?, updated_at = ? WHERE id = ?")
      .run(reference, ts, ts, payoutId);
  }

  upsertSetting(key: string, value: unknown): { before: unknown; after: unknown } {
    const existing = this.db
      .prepare('SELECT value FROM settings WHERE key = ?')
      .get(key) as { value: string } | undefined;
    const before = existing ? JSON.parse(existing.value) : null;
    const serialized = JSON.stringify(value);
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO settings (key, value, created_at, updated_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
      )
      .run(key, serialized, ts, ts);
    return { before, after: value };
  }
}
