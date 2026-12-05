import type { BackendConfig } from '../../config/env.js';
import { Errors } from '../../core/errors.js';
import type { PayoutsRepository } from './repository.js';

export class PayoutsService {
  constructor(
    private readonly repo: PayoutsRepository,
    private readonly config: BackendConfig,
  ) {}

  private requireAuthorId(userId: string): string {
    const author = this.repo.findAuthorByUserId(userId);
    if (!author) throw Errors.forbidden('AUTHOR_PROFILE_REQUIRED', 'Author profile required');
    return author.id;
  }

  getOverview(userId: string) {
    const authorId = this.requireAuthorId(userId);
    return this.repo.getOverviewAnalytics(authorId);
  }

  getInventory(userId: string) {
    const authorId = this.requireAuthorId(userId);
    return this.repo.getInventory(authorId);
  }

  getReviews(userId: string) {
    const authorId = this.requireAuthorId(userId);
    return this.repo.getAuthorReviews(authorId);
  }

  getPayoutsSummary(userId: string) {
    const authorId = this.requireAuthorId(userId);
    const availableBalancePaise = this.repo.getLedgerBalancePaise(authorId);
    const payouts = this.repo.listPayouts(authorId);
    const ledger = this.repo.listLedgerEntries(authorId);

    const pendingPayoutPaise = payouts
      .filter((p) => p.status === 'requested' || p.status === 'processing')
      .reduce((sum, p) => sum + p.amount_paise, 0);
    const totalPaidPaise = payouts
      .filter((p) => p.status === 'paid')
      .reduce((sum, p) => sum + p.amount_paise, 0);

    return {
      availableBalancePaise,
      pendingPayoutPaise,
      totalPaidPaise,
      minPayoutPaise: this.config.MIN_PAYOUT_PAISE,
      payouts,
      ledger,
    };
  }

  requestPayout(userId: string, amountPaise?: number) {
    const authorId = this.requireAuthorId(userId);
    const payout = this.repo.createPayoutAtomically(
      authorId,
      this.config.DEFAULT_CURRENCY,
      this.config.MIN_PAYOUT_PAISE,
      amountPaise,
    );
    return { payout };
  }
}
