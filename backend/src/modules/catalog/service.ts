import type { BackendConfig } from '../../config/env.js';
import { decodeCursor, encodeCursor } from '../../core/cursor.js';
import { Errors } from '../../core/errors.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import { CatalogRepository, findMatchRanges } from './repository.js';
import type { CatalogBookCard, CatalogQueryFilters } from './types.js';

function foldAccents(value: string): string {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

export class CatalogService {
  constructor(
    private readonly repo: CatalogRepository,
    private readonly redis: RedisStore,
    private readonly config: BackendConfig,
  ) {}

  listCategories() {
    return this.repo.listCategories();
  }

  private sortValueFor(card: CatalogBookCard, sort: CatalogQueryFilters['sort']): number | string {
    switch (sort) {
      case 'newest':
        return `${card.year.toString().padStart(4, '0')}:${card.publishedAt ?? ''}`;
      case 'price_asc':
      case 'price_desc':
        return card.minPricePaise;
      case 'rating':
        return card.ratingAvg;
      case 'featured':
      default:
        return card.curatorScore ?? 0;
    }
  }

  private compareCards(
    a: CatalogBookCard,
    b: CatalogBookCard,
    sort: CatalogQueryFilters['sort'],
  ): number {
    if (sort === 'price_asc') {
      if (a.minPricePaise !== b.minPricePaise) return a.minPricePaise - b.minPricePaise;
      return a.id.localeCompare(b.id);
    }
    if (sort === 'price_desc') {
      if (a.minPricePaise !== b.minPricePaise) return b.minPricePaise - a.minPricePaise;
      return b.id.localeCompare(a.id);
    }
    if (sort === 'rating') {
      if (a.ratingAvg !== b.ratingAvg) return b.ratingAvg - a.ratingAvg;
      return b.id.localeCompare(a.id);
    }
    if (sort === 'newest') {
      const sa = String(this.sortValueFor(a, 'newest'));
      const sb = String(this.sortValueFor(b, 'newest'));
      if (sa !== sb) return sb.localeCompare(sa);
      return b.id.localeCompare(a.id);
    }
    const fa = a.curatorScore ?? 0;
    const fb = b.curatorScore ?? 0;
    if (fa !== fb) return fb - fa;
    return b.id.localeCompare(a.id);
  }

  async listBooks(filters: CatalogQueryFilters) {
    const cacheKey = CacheKeys.catalogList(
      JSON.stringify({ ...filters, rentFlag: this.config.RENTAL_ENABLED }),
    );
    const cached = await this.redis.get(cacheKey);
    if (cached) {
      return JSON.parse(cached) as { items: CatalogBookCard[]; nextCursor: string | null };
    }

    let items = this.repo.loadAllPublishedRows(this.config.RENTAL_ENABLED);

    if (filters.category) {
      const cat = filters.category.toLowerCase();
      items = items.filter((b) => b.category.slug === cat || b.category.id === filters.category);
    }
    if (filters.format) {
      items = items.filter((b) => b.formats.some((f) => f.type === filters.format));
    }
    if (filters.year !== undefined) {
      items = items.filter((b) => b.year === filters.year);
    }
    if (filters.authorId) {
      items = items.filter((b) => b.author.id === filters.authorId);
    }
    if (filters.minPricePaise !== undefined) {
      items = items.filter((b) => b.minPricePaise >= filters.minPricePaise!);
    }
    if (filters.maxPricePaise !== undefined) {
      items = items.filter((b) => b.minPricePaise <= filters.maxPricePaise!);
    }
    if (filters.rentable !== undefined && this.config.RENTAL_ENABLED) {
      items = items.filter((b) => (filters.rentable ? Boolean(b.rentFrom) : !b.rentFrom));
    }
    if (filters.q) {
      const qFolded = foldAccents(filters.q);
      items = items.filter(
        (b) =>
          foldAccents(b.title).includes(qFolded) ||
          foldAccents(b.author.displayName).includes(qFolded) ||
          foldAccents(b.category.name).includes(qFolded) ||
          foldAccents(b.note).includes(qFolded),
      );
    }

    items.sort((a, b) => this.compareCards(a, b, filters.sort));

    if (filters.cursor) {
      const decoded = decodeCursor(filters.cursor);
      if (!decoded) {
        throw Errors.validation('Invalid pagination cursor');
      }
      const pivotIndex = items.findIndex((b) => b.id === decoded.id);
      if (pivotIndex >= 0) {
        items = items.slice(pivotIndex + 1);
      } else {
        items = items.filter((b) => {
          const val = this.sortValueFor(b, filters.sort);
          if (filters.sort === 'price_asc') {
            return Number(val) > Number(decoded.sortVal) || (Number(val) === Number(decoded.sortVal) && b.id > decoded.id);
          }
          return val < decoded.sortVal || (val === decoded.sortVal && b.id < decoded.id);
        });
      }
    }

    const slice = items.slice(0, filters.limit);
    const hasMore = items.length > filters.limit;
    const last = slice[slice.length - 1];
    const nextCursor =
      hasMore && last
        ? encodeCursor({ sortVal: this.sortValueFor(last, filters.sort), id: last.id })
        : null;

    const payload = { items: slice, nextCursor };
    await this.redis.set(cacheKey, JSON.stringify(payload), 60);
    return payload;
  }

  getBookBySlug(slug: string) {
    const book = this.repo.findPublishedBySlug(slug, this.config.RENTAL_ENABLED);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    return book;
  }

  searchBooks(query: string) {
    const all = this.repo.loadAllPublishedRows(this.config.RENTAL_ENABLED);
    const foldedQ = foldAccents(query.trim());
    const tokens = foldedQ.split(/\s+/).filter(Boolean);

    const scored = all
      .map((book) => {
        const titleFolded = foldAccents(book.title);
        const authorFolded = foldAccents(book.author.displayName);
        const categoryFolded = foldAccents(book.category.name);
        const noteFolded = foldAccents(book.note);

        let score = 0;
        for (const tok of tokens) {
          if (titleFolded.includes(tok)) score += 10;
          if (authorFolded.includes(tok)) score += 7;
          if (categoryFolded.includes(tok)) score += 5;
          if (noteFolded.includes(tok)) score += 2;
        }
        return {
          book,
          score,
          highlights: {
            titleRanges: findMatchRanges(book.title, query),
            authorRanges: findMatchRanges(book.author.displayName, query),
          },
        };
      })
      .filter((entry) => entry.score > 0)
      .sort((a, b) => {
        if (a.score !== b.score) return b.score - a.score;
        return (b.book.curatorScore ?? 0) - (a.book.curatorScore ?? 0);
      })
      .slice(0, 6);

    return scored.map((item) => ({
      ...item.book,
      score: item.score,
      highlights: item.highlights,
    }));
  }
}
