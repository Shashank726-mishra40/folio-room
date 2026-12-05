import type { BackendConfig } from '../../config/env.js';
import { Errors } from '../../core/errors.js';
import type { JobQueue } from '../../jobs/queue.js';
import type { LegalRepository } from './repository.js';

export class LegalService {
  constructor(
    private readonly repo: LegalRepository,
    private readonly queue: JobQueue,
    private readonly config: BackendConfig,
  ) {}

  getDocument(slug: string) {
    const doc = this.repo.findBySlug(slug);
    if (!doc) throw Errors.notFound('LEGAL_DOC_NOT_FOUND', 'Legal document not found');
    return {
      slug: doc.slug,
      version: doc.version,
      bodyMd: doc.body_markdown,
      publishedAt: doc.published_at,
    };
  }

  async submitContact(input: { name: string; email: string; subject: string; message: string }) {
    await this.queue.enqueue('emails:send', {
      to: this.config.EMAIL_FROM,
      subject: `[Folio Room Support] ${input.subject}`,
      template: 'contact_support',
      text: `From: ${input.name} <${input.email}>\n\n${input.message}`,
      html: `<p><strong>From:</strong> ${input.name}</p><p>${input.message}</p>`,
    });
    return { received: true };
  }
}
