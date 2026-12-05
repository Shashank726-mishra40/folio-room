import type { DbConnection } from '../../db/client.js';
import { uuidv7 } from '../../core/ids.js';
import { nowIso } from '../../core/time.js';
import type { PublicUserDto, UserRecord } from './types.js';

export function toPublicUser(row: UserRecord): PublicUserDto {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    role: row.role,
    status: row.status,
    emailVerified: Boolean(row.email_verified_at),
    createdAt: row.created_at,
  };
}

export class UsersRepository {
  constructor(private readonly db: DbConnection) {}

  findById(id: string): UserRecord | undefined {
    return this.db.prepare('SELECT * FROM users WHERE id = ?').get(id) as UserRecord | undefined;
  }

  findByEmail(email: string): UserRecord | undefined {
    return this.db
      .prepare('SELECT * FROM users WHERE email = ?')
      .get(email.trim().toLowerCase()) as UserRecord | undefined;
  }

  findByGoogleId(googleId: string): UserRecord | undefined {
    return this.db
      .prepare(
        `SELECT u.* FROM users u
         JOIN oauth_accounts oa ON oa.user_id = u.id
         WHERE oa.provider = 'google' AND oa.provider_user_id = ?`,
      )
      .get(googleId) as UserRecord | undefined;
  }

  create(data: {
    id: string;
    name: string;
    email: string;
    passwordHash: string | null;
    googleId?: string | null;
    role?: 'reader' | 'author' | 'admin';
    emailVerifiedAt?: string | null;
  }): UserRecord {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          `INSERT INTO users (
            id, name, email, password_hash, email_verified_at, role, status,
            failed_login_count, locked_until, created_at, updated_at
          ) VALUES (?, ?, ?, ?, ?, ?, 'active', 0, NULL, ?, ?)`,
        )
        .run(
          data.id,
          data.name.trim(),
          data.email.trim().toLowerCase(),
          data.passwordHash,
          data.emailVerifiedAt ?? null,
          data.role ?? 'reader',
          ts,
          ts,
        );
      if (data.googleId) {
        this.db
          .prepare(
            `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, created_at, updated_at)
             VALUES (?, ?, 'google', ?, ?, ?)`,
          )
          .run(uuidv7(), data.id, data.googleId, ts, ts);
      }
    });
    tx();
    return this.findById(data.id)!;
  }

  updateName(id: string, name: string): UserRecord {
    this.db
      .prepare('UPDATE users SET name = ?, updated_at = ? WHERE id = ?')
      .run(name.trim(), nowIso(), id);
    return this.findById(id)!;
  }

  markEmailVerified(id: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE users SET email_verified_at = ?, updated_at = ? WHERE id = ?')
      .run(ts, ts, id);
  }

  recordLoginFailure(id: string, nextCount: number, lockedUntil: string | null): void {
    this.db
      .prepare(
        'UPDATE users SET failed_login_count = ?, locked_until = ?, updated_at = ? WHERE id = ?',
      )
      .run(nextCount, lockedUntil, nowIso(), id);
  }

  resetLoginFailures(id: string): void {
    const ts = nowIso();
    this.db
      .prepare(
        'UPDATE users SET failed_login_count = 0, locked_until = NULL, last_login_at = ?, updated_at = ? WHERE id = ?',
      )
      .run(ts, ts, id);
  }

  updatePassword(id: string, passwordHash: string): void {
    this.db
      .prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?')
      .run(passwordHash, nowIso(), id);
  }

  linkGoogleAccount(id: string, googleId: string): void {
    const ts = nowIso();
    const tx = this.db.transaction(() => {
      this.db
        .prepare(
          'UPDATE users SET email_verified_at = COALESCE(email_verified_at, ?), updated_at = ? WHERE id = ?',
        )
        .run(ts, ts, id);
      this.db
        .prepare(
          `INSERT INTO oauth_accounts (id, user_id, provider, provider_user_id, created_at, updated_at)
           VALUES (?, ?, 'google', ?, ?, ?)
           ON CONFLICT(provider, provider_user_id) DO NOTHING`,
        )
        .run(uuidv7(), id, googleId, ts, ts);
    });
    tx();
  }

  setRole(id: string, role: 'reader' | 'author' | 'admin'): void {
    this.db
      .prepare('UPDATE users SET role = ?, updated_at = ? WHERE id = ?')
      .run(role, nowIso(), id);
  }

  setStatus(id: string, status: 'active' | 'suspended'): void {
    this.db
      .prepare('UPDATE users SET status = ?, updated_at = ? WHERE id = ?')
      .run(status, nowIso(), id);
  }
}
