import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { AuthTokenRecord, SessionRecord } from './types.js';

export class AuthRepository {
  constructor(private readonly db: DbConnection) {}

  createAuthToken(data: {
    id: string;
    userId: string;
    type: 'verify_email' | 'reset_password';
    tokenHash: string;
    expiresAt: string;
  }): void {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO email_tokens (id, user_id, purpose, token_hash, expires_at, used_at, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(data.id, data.userId, data.type, data.tokenHash, data.expiresAt, ts, ts);
  }

  findTokenByHash(
    tokenHash: string,
    type: 'verify_email' | 'reset_password',
  ): AuthTokenRecord | undefined {
    return this.db
      .prepare('SELECT * FROM email_tokens WHERE token_hash = ? AND purpose = ?')
      .get(tokenHash, type) as AuthTokenRecord | undefined;
  }

  consumeToken(id: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE email_tokens SET used_at = ?, updated_at = ? WHERE id = ?')
      .run(ts, ts, id);
  }

  createSession(data: {
    id: string;
    userId: string;
    familyId: string;
    refreshTokenHash: string;
    expiresAt: string;
    ipHash: string | null;
    userAgent: string | null;
  }): SessionRecord {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO sessions (
          id, user_id, family_id, refresh_token_hash, user_agent, ip_hash,
          expires_at, revoked_at, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, NULL, ?, ?)`,
      )
      .run(
        data.id,
        data.userId,
        data.familyId,
        data.refreshTokenHash,
        data.userAgent ?? 'unknown',
        data.ipHash ?? 'unknown',
        data.expiresAt,
        ts,
        ts,
      );
    return this.findSessionById(data.id)!;
  }

  findSessionById(id: string): SessionRecord | undefined {
    return this.db.prepare('SELECT * FROM sessions WHERE id = ?').get(id) as
      | SessionRecord
      | undefined;
  }

  findSessionByRefreshHash(hash: string): SessionRecord | undefined {
    return this.db
      .prepare('SELECT * FROM sessions WHERE refresh_token_hash = ?')
      .get(hash) as SessionRecord | undefined;
  }

  rotateSession(oldSessionId: string, _newSessionId: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE sessions SET revoked_at = ?, updated_at = ? WHERE id = ?')
      .run(ts, ts, oldSessionId);
  }

  revokeSession(sessionId: string): void {
    const ts = nowIso();
    this.db
      .prepare('UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?), updated_at = ? WHERE id = ?')
      .run(ts, ts, sessionId);
  }

  revokeFamily(familyId: string): string[] {
    const rows = this.db
      .prepare('SELECT id FROM sessions WHERE family_id = ?')
      .all(familyId) as Array<{ id: string }>;
    const ts = nowIso();
    this.db
      .prepare('UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?), updated_at = ? WHERE family_id = ?')
      .run(ts, ts, familyId);
    return rows.map((r) => r.id);
  }

  revokeAllUserSessions(userId: string): string[] {
    const rows = this.db
      .prepare('SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL')
      .all(userId) as Array<{ id: string }>;
    const ts = nowIso();
    this.db
      .prepare('UPDATE sessions SET revoked_at = COALESCE(revoked_at, ?), updated_at = ? WHERE user_id = ?')
      .run(ts, ts, userId);
    return rows.map((r) => r.id);
  }

  deleteExpiredRevokedSessions(beforeIso: string): number {
    const info = this.db
      .prepare('DELETE FROM sessions WHERE expires_at < ? OR (revoked_at IS NOT NULL AND revoked_at < ?)')
      .run(beforeIso, beforeIso);
    return info.changes;
  }
}
