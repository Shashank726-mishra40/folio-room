import type { EntitlementsRepository } from './repository.js';

export class EntitlementsService {
  constructor(private readonly repo: EntitlementsRepository) {}

  listForUser(userId: string) {
    return this.repo.listByUser(userId).map((e) => ({
      id: e.id,
      bookId: e.book_id,
      downloadCount: e.download_count,
      downloadLimit: e.download_limit,
      grantedAt: e.granted_at,
    }));
  }

  hasEntitlement(userId: string, bookId: string): boolean {
    return Boolean(this.repo.findByUserAndBook(userId, bookId));
  }
}
