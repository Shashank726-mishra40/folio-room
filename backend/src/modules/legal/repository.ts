import type { DbConnection } from '../../db/client.js';
import type { LegalDocumentRecord } from './types.js';

export class LegalRepository {
  constructor(private readonly db: DbConnection) {}

  findBySlug(slug: string): LegalDocumentRecord | undefined {
    return this.db
      .prepare('SELECT * FROM legal_documents WHERE slug = ?')
      .get(slug) as LegalDocumentRecord | undefined;
  }
}
