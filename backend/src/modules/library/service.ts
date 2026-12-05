import type { BackendConfig } from '../../config/env.js';
import { Errors } from '../../core/errors.js';
import { nowIso, nowMs } from '../../core/time.js';
import { renderWatermarkedPagePayload } from '../../integrations/storage.js';
import type { LibraryRepository } from './repository.js';

export class LibraryService {
  constructor(
    private readonly repo: LibraryRepository,
    private readonly config: BackendConfig,
  ) {}

  getLibrary(userId: string) {
    const purchased = this.repo.listPurchasedBooks(userId);
    const rentals = this.config.RENTAL_ENABLED ? this.repo.listRentalsForUser(userId) : [];
    return { purchased, rentals };
  }

  listRentals(userId: string) {
    return this.repo.listRentalsForUser(userId);
  }

  readBookPage(userId: string, userName: string, bookId: string, pageNumber: number) {
    const book = this.repo.findBookMeta(bookId);
    if (!book) throw Errors.notFound('BOOK_NOT_FOUND', 'Book not found');
    if (pageNumber > book.pages) {
      throw Errors.notFound('PAGE_NOT_FOUND', 'Page number exceeds book length');
    }

    const ownsBook = this.repo.findEntitlement(userId, bookId);
    if (!ownsBook) {
      if (!this.config.RENTAL_ENABLED) {
        throw Errors.forbidden('ACCESS_DENIED', 'You do not own this book');
      }
      const rentals = this.repo.findRentalsForUserAndBook(userId, bookId);
      const now = nowMs();
      const hasActiveRental = rentals.some(
        (r) =>
          r.status === 'active' &&
          r.starts_at !== null &&
          r.ends_at !== null &&
          Date.parse(r.starts_at) <= now &&
          now < Date.parse(r.ends_at),
      );
      if (!hasActiveRental) {
        const hadPriorRental = rentals.some(
          (r) =>
            r.status === 'expired' ||
            r.status === 'refunded' ||
            (r.status === 'active' && r.ends_at !== null && now >= Date.parse(r.ends_at)),
        );
        if (hadPriorRental) {
          throw Errors.gone('RENTAL_EXPIRED', 'Your rental period for this book has expired');
        }
        throw Errors.forbidden('ACCESS_DENIED', 'Purchase or rent this book to read full pages');
      }
    }

    const watermark = renderWatermarkedPagePayload({
      bookTitle: book.title,
      pageNumber,
      viewerTag: `${userName} (${userId.slice(0, 8)})`,
      timestampIso: nowIso(),
    });

    return {
      bookId: book.id,
      bookTitle: book.title,
      pageNumber,
      totalPages: book.pages,
      contentText: watermark.pageText,
      watermark: watermark.watermarkText,
    };
  }

  checkRentalAccess(userId: string, rentalId: string) {
    const rental = this.repo.findRentalById(rentalId);
    if (!rental) throw Errors.notFound('RENTAL_NOT_FOUND', 'Rental not found');
    if (rental.user_id !== userId) {
      throw Errors.forbidden('RENTAL_OWNERSHIP_DENIED', 'You cannot inspect another reader rental');
    }

    const now = nowMs();
    if (rental.status === 'expired' || rental.status === 'refunded' || rental.status === 'cancelled') {
      throw Errors.forbidden('RENTAL_EXPIRED', 'This rental is no longer active');
    }
    if (rental.status === 'pending_payment' || !rental.ends_at || !rental.starts_at) {
      throw Errors.forbidden('RENTAL_NOT_ACTIVE', 'Rental payment is not completed yet');
    }

    const endsMs = Date.parse(rental.ends_at);
    if (now >= endsMs) {
      throw Errors.forbidden('RENTAL_EXPIRED', 'Rental access window has expired');
    }

    return {
      allowed: true,
      rentalId: rental.id,
      bookId: rental.book_id,
      startsAt: rental.starts_at,
      endsAt: rental.ends_at,
      remainingSeconds: Math.max(0, Math.floor((endsMs - now) / 1000)),
    };
  }
}
