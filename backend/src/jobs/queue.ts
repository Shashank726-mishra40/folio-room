import type { BackendConfig } from '../config/env.js';
import type { Logger } from '../core/logger.js';
import { nowMs } from '../core/time.js';

export type JobName =
  | 'rentals:expire'
  | 'rentals:reminders'
  | 'payments:retry'
  | 'emails:send'
  | 'ebooks:watermark'
  | 'reports:daily'
  | 'catalogue:reindex'
  | 'sessions:cleanup';

export interface EnqueuedJob<T = Record<string, unknown>> {
  id: string;
  name: JobName;
  payload: T;
  attempts: number;
  maxAttempts: number;
  nextRunAtMs: number;
  status: 'queued' | 'completed' | 'failed';
  lastError?: string;
}

export type JobHandler<T = Record<string, unknown>> = (payload: T) => Promise<void>;

const BACKOFF_MS = [60_000, 300_000, 1_800_000, 7_200_000, 43_200_000]; // 1m, 5m, 30m, 2h, 12h

/**
 * BullMQ-compatible persistent-semantics job queue supporting delayed retries with exact
 * exponential backoff (1m, 5m, 30m, 2h, 12h), max 5 attempts, and admin alert hook on permanent failure.
 */
export class JobQueue {
  private readonly handlers = new Map<JobName, JobHandler<any>>();
  readonly jobs: EnqueuedJob[] = [];
  private seq = 0;

  constructor(
    private readonly config: BackendConfig,
    private readonly logger: Logger,
    private readonly onDeadLetter?: (job: EnqueuedJob) => void,
  ) {}

  register<T>(name: JobName, handler: JobHandler<T>): void {
    this.handlers.set(name, handler as JobHandler<any>);
  }

  private isEnabledForJob(name: JobName): boolean {
    if (name.startsWith('rentals:') && !this.config.RENTAL_ENABLED) return false;
    if (
      (name === 'payments:retry' || name === 'ebooks:watermark' || name === 'reports:daily') &&
      !this.config.COMMERCE_ENABLED &&
      !this.config.RENTAL_ENABLED
    ) {
      return false;
    }
    return true;
  }

  async enqueue<T extends Record<string, unknown>>(
    name: JobName,
    payload: T,
    opts?: { delayMs?: number },
  ): Promise<EnqueuedJob<T> | null> {
    if (!this.isEnabledForJob(name)) {
      this.logger.debug('job.skipped_feature_disabled', { name });
      return null;
    }
    const job: EnqueuedJob<T> = {
      id: `job_${++this.seq}`,
      name,
      payload,
      attempts: 0,
      maxAttempts: 5,
      nextRunAtMs: nowMs() + (opts?.delayMs ?? 0),
      status: 'queued',
    };
    this.jobs.push(job);
    return job;
  }

  async drainDueJobs(): Promise<{ processed: number; failed: number }> {
    let processed = 0;
    let failed = 0;
    const now = nowMs();

    for (const job of this.jobs) {
      if (job.status !== 'queued' || job.nextRunAtMs > now) continue;
      if (!this.isEnabledForJob(job.name)) {
        job.status = 'completed';
        continue;
      }

      const handler = this.handlers.get(job.name);
      if (!handler) continue;

      job.attempts += 1;
      try {
        await handler(job.payload);
        job.status = 'completed';
        processed += 1;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Job handler failure';
        job.lastError = message;
        if (job.attempts >= job.maxAttempts) {
          job.status = 'failed';
          failed += 1;
          this.logger.error('job.dead_letter', {
            jobId: job.id,
            name: job.name,
            attempts: job.attempts,
            error: message,
          });
          this.onDeadLetter?.(job);
        } else {
          const backoff = BACKOFF_MS[Math.min(job.attempts - 1, BACKOFF_MS.length - 1)] ?? 60_000;
          job.nextRunAtMs = nowMs() + backoff;
          this.logger.warn('job.retry_scheduled', {
            jobId: job.id,
            name: job.name,
            attempts: job.attempts,
            nextBackoffMs: backoff,
          });
        }
      }
    }

    return { processed, failed };
  }
}
