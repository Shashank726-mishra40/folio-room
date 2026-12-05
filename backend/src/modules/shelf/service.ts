import { Errors } from '../../core/errors.js';
import type { CartService } from '../cart/service.js';
import type { ShelfRepository } from './repository.js';

export class ShelfService {
  constructor(
    private readonly repo: ShelfRepository,
    private readonly cartService: CartService,
  ) {}

  list(userId: string) {
    return this.repo.listByUser(userId);
  }

  add(userId: string, bookId: string, preferredFormatId?: string | null) {
    if (!this.repo.publishedBookExists(bookId)) {
      throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    }
    this.repo.upsert(userId, bookId, preferredFormatId ?? null);
    return this.repo.listByUser(userId);
  }

  remove(userId: string, bookId: string) {
    const removed = this.repo.remove(userId, bookId);
    if (!removed) throw Errors.notFound('SHELF_ITEM_NOT_FOUND', 'Book is not on your shelf');
    return { removed: true };
  }

  moveToCart(userId: string, bookId: string) {
    const item = this.repo.findItem(userId, bookId);
    if (!item) throw Errors.notFound('SHELF_ITEM_NOT_FOUND', 'Book is not on your shelf');

    const formatId = item.preferred_format_id ?? this.repo.defaultFormatId(bookId);
    if (!formatId) {
      throw Errors.conflict('NO_FORMAT_IN_STOCK', 'No available format to add to cart');
    }

    const cart = this.cartService.addItem(
      { userId },
      { kind: 'purchase', bookId, formatId, quantity: 1 },
    );
    this.repo.remove(userId, bookId);
    return { cart };
  }
}
