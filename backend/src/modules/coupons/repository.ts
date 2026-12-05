import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { CouponRecord } from './types.js';

export class CouponsRepository {
  constructor(private readonly db: DbConnection) {}

  findByCode(code: string): CouponRecord | undefined {
    return this.db
      .prepare('SELECT * FROM coupons WHERE code = ?')
      .get(code.trim().toUpperCase()) as CouponRecord | undefined;
  }

  findById(id: string): CouponRecord | undefined {
    return this.db.prepare('SELECT * FROM coupons WHERE id = ?').get(id) as CouponRecord | undefined;
  }

  listAll(): CouponRecord[] {
    return this.db.prepare('SELECT * FROM coupons ORDER BY created_at DESC').all() as CouponRecord[];
  }

  create(data: {
    id: string;
    code: string;
    kind: 'percent' | 'fixed';
    value: number;
    appliesToRentals: boolean;
    minSubtotalPaise: number;
    maxDiscountPaise: number | null;
    maxUses: number | null;
    startsAt: string | null;
    endsAt: string | null;
    isActive: boolean;
  }): CouponRecord {
    const ts = nowIso();
    const dbType = data.kind === 'fixed' ? 'flat' : 'percent';
    this.db
      .prepare(
        `INSERT INTO coupons (
          id, code, type, value, applies_to_rentals, min_order_paise, max_discount_paise,
          max_uses, uses_count, starts_at, ends_at, is_active, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?)`,
      )
      .run(
        data.id,
        data.code.trim().toUpperCase(),
        dbType,
        data.value,
        data.appliesToRentals ? 1 : 0,
        data.minSubtotalPaise,
        data.maxDiscountPaise,
        data.maxUses ?? 1000,
        data.startsAt,
        data.endsAt,
        data.isActive ? 1 : 0,
        ts,
        ts,
      );
    return this.findById(data.id)!;
  }

  incrementUsedCountConditionally(id: string): boolean {
    const info = this.db
      .prepare(
        `UPDATE coupons
         SET uses_count = uses_count + 1, updated_at = ?
         WHERE id = ? AND is_active = 1 AND uses_count < max_uses`,
      )
      .run(nowIso(), id);
    return info.changes === 1;
  }
}
