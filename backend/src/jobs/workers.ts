import type { BackendConfig } from '../config/env.js';
import type { Logger } from '../core/logger.js';
import { nowIso, nowMs } from '../core/time.js';
import type { DbConnection } from '../db/client.js';
import type { EmailMessage, EmailProvider } from '../integrations/email.js';
import { CacheKeys, type RedisStore } from '../integrations/redis.js';
import type { AuthRepository } from '../modules/auth/repository.js';
import type { RentalsRepository } from '../modules/rentals/repository.js';
import type { WebhooksService } from '../modules/webhooks/service.js';
import type { JobQueue } from './queue.js';

export interface WorkerDeps {
  config: BackendConfig;
  db: DbConnection;
  redis: RedisStore;
  email: EmailProvider;
  logger: Logger;
  queue: JobQueue;
  rentalsRepo: RentalsRepository;
  authRepo: AuthRepository;
  webhooksService: WebhooksService;
}

export function registerWorkers(deps: WorkerDeps) {
  deps.queue.register('emails:send', async (payload: EmailMessage) => {
    await deps.email.send(payload);
  });

  deps.queue.register('ebooks:watermark', async (payload: { userId: string; bookId: string }) => {
    deps.logger.info('job.ebook_watermark_prepared', payload);
  });

  deps.queue.register('catalogue:reindex', async (_payload: { bookId?: string }) => {
    await deps.redis.delByPrefix(CacheKeys.catalogPrefix);
  });

  deps.queue.register('payments:retry', async (payload: { paymentEventId: string }) => {
    await deps.webhooksService.retryFailedEvent(payload.paymentEventId);
  });

  deps.queue.register('rentals:expire', async () => {
    if (!deps.config.RENTAL_ENABLED) return;
    const expiredIds = deps.rentalsRepo.expireDueRentals(nowIso());
    deps.logger.info('job.rentals_expired', { count: expiredIds.length });
  });

  deps.queue.register('rentals:reminders', async () => {
    if (!deps.config.RENTAL_ENABLED) return;
    const nowStr = nowIso();
    const plus24h = new Date(nowMs() + 24 * 60 * 60 * 1000).toISOString();
    const upcoming = deps.rentalsRepo.findRentalsNeeding24hReminder(nowStr, plus24h);
    for (const item of upcoming) {
      await deps.email.send({
        to: item.email,
        subject: `Reminder: Your Folio Room rental of ${item.bookTitle} expires soon`,
        template: 'rental_reminder',
        text: `Your rental for ${item.bookTitle} expires at ${item.ends_at} (UTC).`,
        html: `<p>Your rental for <strong>${item.bookTitle}</strong> expires at ${item.ends_at}.</p>`,
      });
      deps.rentalsRepo.markReminderSent(item.id);
    }
  });

  deps.queue.register('sessions:cleanup', async () => {
    const removed = deps.authRepo.deleteExpiredRevokedSessions(nowIso());
    deps.logger.info('job.sessions_cleaned', { removed });
  });

  deps.queue.register('reports:daily', async () => {
    const totals = deps.db
      .prepare(
        `SELECT COUNT(*) AS ordersCount, COALESCE(SUM(total_paise), 0) AS grossPaise
         FROM orders WHERE status IN ('paid', 'fulfilled')`,
      )
      .get() as { ordersCount: number; grossPaise: number };
    deps.logger.info('job.daily_report_generated', totals);
  });

  async function runScheduledMaintenance(): Promise<{
    expiredRentals: number;
    remindersSent: number;
    cleanedSessions: number;
  }> {
    let expiredRentals = 0;
    let remindersSent = 0;

    if (deps.config.RENTAL_ENABLED) {
      expiredRentals = deps.rentalsRepo.expireDueRentals(nowIso()).length;
      const nowStr = nowIso();
      const plus24h = new Date(nowMs() + 24 * 60 * 60 * 1000).toISOString();
      const upcoming = deps.rentalsRepo.findRentalsNeeding24hReminder(nowStr, plus24h);
      for (const item of upcoming) {
        await deps.email.send({
          to: item.email,
          subject: `Reminder: Your Folio Room rental of ${item.bookTitle} expires soon`,
          template: 'rental_reminder',
          text: `Your rental for ${item.bookTitle} expires at ${item.ends_at} (UTC).`,
          html: `<p>Your rental for <strong>${item.bookTitle}</strong> expires at ${item.ends_at}.</p>`,
        });
        deps.rentalsRepo.markReminderSent(item.id);
        remindersSent += 1;
      }
    }

    const cleanedSessions = deps.authRepo.deleteExpiredRevokedSessions(nowIso());
    await deps.queue.drainDueJobs();

    return { expiredRentals, remindersSent, cleanedSessions };
  }

  return { runScheduledMaintenance };
}
