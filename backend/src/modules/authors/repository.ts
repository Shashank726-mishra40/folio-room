import type { DbConnection } from '../../db/client.js';
import { nowIso } from '../../core/time.js';
import type { AuthorRecord } from './types.js';

export class AuthorsRepository {
  constructor(private readonly db: DbConnection) {}

  findById(id: string): AuthorRecord | undefined {
    return this.db.prepare('SELECT * FROM authors WHERE id = ?').get(id) as
      | AuthorRecord
      | undefined;
  }

  findByUserId(userId: string): AuthorRecord | undefined {
    return this.db.prepare('SELECT * FROM authors WHERE user_id = ?').get(userId) as
      | AuthorRecord
      | undefined;
  }

  create(data: {
    id: string;
    userId: string;
    displayName: string;
    bio: string;
    avatarUrl: string | null;
    payoutDetailsEncrypted: string | null;
  }): AuthorRecord {
    const ts = nowIso();
    this.db
      .prepare(
        `INSERT INTO authors (
          id, user_id, display_name, bio, avatar_key, payout_details_encrypted,
          is_verified, commission_bps, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 0, NULL, ?, ?)`,
      )
      .run(
        data.id,
        data.userId,
        data.displayName.trim(),
        data.bio.trim(),
        data.avatarUrl,
        data.payoutDetailsEncrypted,
        ts,
        ts,
      );
    return this.findById(data.id)!;
  }

  update(
    id: string,
    patch: {
      displayName?: string;
      bio?: string;
      avatarUrl?: string | null;
      payoutDetailsEncrypted?: string | null;
    },
  ): AuthorRecord {
    const existing = this.findById(id)!;
    this.db
      .prepare(
        `UPDATE authors
         SET display_name = ?, bio = ?, avatar_key = ?, payout_details_encrypted = ?, updated_at = ?
         WHERE id = ?`,
      )
      .run(
        patch.displayName?.trim() ?? existing.display_name,
        patch.bio?.trim() ?? existing.bio,
        patch.avatarUrl !== undefined ? patch.avatarUrl : existing.avatar_key,
        patch.payoutDetailsEncrypted !== undefined
          ? patch.payoutDetailsEncrypted
          : existing.payout_details_encrypted,
        nowIso(),
        id,
      );
    return this.findById(id)!;
  }

  listPublishedBooksByAuthor(authorId: string) {
    return this.db
      .prepare(
        `SELECT id, slug, title, year, pages, edition, curator_score, note, cover_key AS coverUrl, spine_colour, endpaper_colour
         FROM books
         WHERE author_id = ? AND status = 'published' AND deleted_at IS NULL
         ORDER BY created_at DESC`,
      )
      .all(authorId);
  }
}
