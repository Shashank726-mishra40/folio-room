import { nowMs } from '../core/time.js';

export interface RedisStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string, ttlSeconds?: number): Promise<void>;
  setNx(key: string, value: string, ttlSeconds: number): Promise<boolean>;
  del(key: string): Promise<void>;
  delByPrefix(prefix: string): Promise<number>;
  incrWithTtl(key: string, ttlSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
  ping(): Promise<'PONG'>;
  clear(): Promise<void>;
}

interface StoredEntry {
  value: string;
  expiresAtMs: number | null;
}

/**
 * In-memory Redis-compatible store matching ioredis/Redis semantics (TTL, SET NX, atomic INCR window,
 * prefix invalidation for cache keys) used in local dev/testing and wrapped identically behind RedisStore
 * for production Redis clusters.
 */
export class MemoryRedisStore implements RedisStore {
  private readonly store = new Map<string, StoredEntry>();

  private getEntry(key: string): StoredEntry | null {
    const entry = this.store.get(key);
    if (!entry) return null;
    if (entry.expiresAtMs !== null && entry.expiresAtMs <= nowMs()) {
      this.store.delete(key);
      return null;
    }
    return entry;
  }

  async get(key: string): Promise<string | null> {
    return this.getEntry(key)?.value ?? null;
  }

  async set(key: string, value: string, ttlSeconds?: number): Promise<void> {
    const expiresAtMs =
      ttlSeconds !== undefined && ttlSeconds > 0 ? nowMs() + ttlSeconds * 1000 : null;
    this.store.set(key, { value, expiresAtMs });
  }

  async setNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
    if (this.getEntry(key) !== null) return false;
    await this.set(key, value, ttlSeconds);
    return true;
  }

  async del(key: string): Promise<void> {
    this.store.delete(key);
  }

  async delByPrefix(prefix: string): Promise<number> {
    let deleted = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        deleted++;
      }
    }
    return deleted;
  }

  async incrWithTtl(key: string, ttlSeconds: number): Promise<{ count: number; ttlSeconds: number }> {
    const existing = this.getEntry(key);
    const current = nowMs();
    if (!existing) {
      const expiresAtMs = current + ttlSeconds * 1000;
      this.store.set(key, { value: '1', expiresAtMs });
      return { count: 1, ttlSeconds };
    }
    const nextCount = Number.parseInt(existing.value, 10) + 1;
    const expiresAtMs = existing.expiresAtMs ?? current + ttlSeconds * 1000;
    this.store.set(key, { value: String(nextCount), expiresAtMs });
    return {
      count: nextCount,
      ttlSeconds: Math.max(1, Math.ceil((expiresAtMs - current) / 1000)),
    };
  }

  async ping(): Promise<'PONG'> {
    return 'PONG';
  }

  async clear(): Promise<void> {
    this.store.clear();
  }
}

export const CacheKeys = {
  catalogList: (queryKey: string) => `cache:catalog:list:${queryKey}`,
  catalogPrefix: 'cache:catalog:',
  ratingSummary: (bookId: string) => `cache:rating:${bookId}`,
  blacklistSession: (sessionId: string) => `auth:blacklist:sid:${sessionId}`,
  idempotencyOrder: (userId: string, key: string) => `idemp:checkout:${userId}:${key}`,
  rateLimit: (bucket: string, key: string) => `rl:${bucket}:${key}`,
};
