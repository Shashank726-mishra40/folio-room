import { Errors } from '../../core/errors.js';
import { nowIso } from '../../core/time.js';
import { renderWatermarkedPagePayload } from '../../integrations/storage.js';
import type { SamplesRepository } from './repository.js';
import type { SamplePageViewDto } from './types.js';

export class SamplesService {
  constructor(private readonly repo: SamplesRepository) {}

  getSamplePage(bookId: string, pageNumber: number, viewerId?: string): SamplePageViewDto {
    const row = this.repo.findPublishedBookSample(bookId, pageNumber);
    if (!row) {
      throw Errors.notFound('SAMPLE_NOT_FOUND', 'Sample page not found');
    }
    const rendered = renderWatermarkedPagePayload({
      bookTitle: row.bookTitle,
      pageNumber: row.pageNumber,
      viewerTag: viewerId ? `Reader ${viewerId.slice(0, 8)}` : 'Preview Reader',
      timestampIso: nowIso(),
    });
    return {
      bookId: row.bookId,
      bookTitle: row.bookTitle,
      pageNumber: row.pageNumber,
      heading: null,
      bodyText: row.bodyText,
      watermark: rendered.watermarkText,
    };
  }
}
