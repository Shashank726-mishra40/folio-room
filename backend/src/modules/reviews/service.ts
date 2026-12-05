import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import type { ReviewsRepository } from './repository.js';
import type { BookReviewsSummary } from './types.js';

export class ReviewsService {
  constructor(
    private readonly repo: ReviewsRepository,
    private readonly redis: RedisStore,
  ) {}

  async getForBook(bookId: string): Promise<BookReviewsSummary> {
    if (!this.repo.publishedBookExists(bookId)) {
      throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    }

    const cacheKey = CacheKeys.ratingSummary(bookId);
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as BookReviewsSummary;
    }

    const rows = this.repo.listApprovedForBook(bookId);
    const reviewCount = rows.length;
    const ratingAvg =
      reviewCount === 0
        ? 0
        : Math.round((rows.reduce((sum, r) => sum + r.rating, 0) / reviewCount) * 100) / 100;

    const summary: BookReviewsSummary = {
      ratingAvg,
      reviewCount,
      items: rows.map((r) => ({
        id: r.id,
        userId: r.userId,
        authorName: r.authorName,
        rating: r.rating,
        title: r.title,
        body: r.body,
        verifiedPurchase: Boolean(r.verifiedPurchase),
        createdAt: r.createdAt,
      })),
    };

    await this.redis.set(cacheKey, JSON.stringify(summary), 60);
    return summary;
  }

  async createReview(
    userId: string,
    bookId: string,
    input: { rating: number; title: string; body: string },
  ) {
    if (!this.repo.publishedBookExists(bookId)) {
      throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    }

    const verified = this.repo.hasUserVerifiedAccess(userId, bookId);
    if (!verified) {
      throw Errors.forbidden(
        'VERIFIED_ACCESS_REQUIRED',
        'Only verified buyers or renters may review this book',
      );
    }

    if (this.repo.findByUserAndBook(userId, bookId)) {
      throw Errors.conflict('REVIEW_ALREADY_EXISTS', 'You have already reviewed this book');
    }

    const review = this.repo.create({
      id: uuidv7(),
      bookId,
      userId,
      rating: input.rating,
      title: input.title,
      body: input.body,
      verifiedPurchase: true,
    });

    await this.redis.del(CacheKeys.ratingSummary(bookId));
    await this.redis.delByPrefix(CacheKeys.catalogPrefix);
    return { review };
  }
}
