import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadConfig, type BackendConfig } from '../../src/config/env.js';
import { createDbConnection } from '../../src/db/client.js';
import { seedDatabase } from '../../src/db/seed.js';
import { setClock } from '../../src/core/time.js';
import { MemoryRedisStore } from '../../src/integrations/redis.js';

let cachedKeyPair: { privateKey: string; publicKey: string } | null = null;

function getTestJwtKeyPair() {
  if (!cachedKeyPair) {
    cachedKeyPair = crypto.generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
  }
  return cachedKeyPair;
}

export function buildTestConfig(overrides: Partial<Record<string, string>> = {}): BackendConfig {
  const { privateKey, publicKey } = getTestJwtKeyPair();
  const baseEnv: Record<string, string> = {
    NODE_ENV: 'test',
    PORT: '4199',
    APP_BASE_URL: 'http://localhost:4199',
    FRONTEND_ORIGINS: 'http://localhost:5173',
    DATABASE_URL: 'postgresql://folio:folio@localhost:5432/folio_room_test',
    DATABASE_DIRECT_URL: 'postgresql://folio:folio@localhost:5432/folio_room_test',
    REDIS_URL: 'redis://localhost:6379',
    JWT_PRIVATE_KEY: privateKey,
    JWT_PUBLIC_KEY: publicKey,
    JWT_ACCESS_TTL: '900',
    REFRESH_TTL_DAYS: '7',
    ARGON2_MEMORY_KIB: '19456',
    ARGON2_ITERATIONS: '2',
    GOOGLE_CLIENT_ID: 'test-google-client-id',
    GOOGLE_CLIENT_SECRET: 'test-google-client-secret',
    GOOGLE_REDIRECT_URI: 'http://localhost:4199/api/v1/auth/google/callback',
    RAZORPAY_KEY_ID: 'rzp_test_folio_room',
    RAZORPAY_KEY_SECRET: 'rzp_test_secret_123456',
    RAZORPAY_WEBHOOK_SECRET: 'rzp_webhook_secret_folio_room',
    STRIPE_SECRET_KEY: 'sk_test_folio_room_123456',
    STRIPE_WEBHOOK_SECRET: 'whsec_test_folio_room_123456',
    S3_ENDPOINT: 'http://localhost:9000',
    S3_REGION: 'ap-south-1',
    S3_BUCKET: 'folio-room-dev',
    S3_ACCESS_KEY_ID: 'minioadmin',
    S3_SECRET_ACCESS_KEY: 'minioadmin123',
    EMAIL_PROVIDER: 'resend',
    EMAIL_API_KEY: 're_test_1234567890',
    EMAIL_FROM: 'Folio Room <hello@folioroom.local>',
    ENCRYPTION_KEY: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
    IP_HASH_SALT: 'test-ip-hash-salt-folio-room-32bytes',
    COMMERCE_ENABLED: 'true',
    RENTAL_ENABLED: 'true',
    DEFAULT_CURRENCY: 'INR',
    DEFAULT_TIMEZONE: 'Asia/Kolkata',
    DEFAULT_COMMISSION_BPS: '1500',
    MIN_PAYOUT_PAISE: '50000',
    LOG_LEVEL: 'error',
    ...overrides,
  };
  return loadConfig(baseEnv);
}

export async function createTestHarness(configOverrides: Partial<Record<string, string>> = {}) {
  setClock(new Date('2026-06-01T10:00:00.000Z'));
  const config = buildTestConfig(configOverrides);
  const db = createDbConnection(':memory:');
  const redis = new MemoryRedisStore();
  const logs: string[] = [];

  const seeded = await seedDatabase(db, config, {
    adminPassword: 'AdminStrongPassword!2026',
    userPassword: 'ReaderStrongPassword!2026',
  });

  const appInstance = createApp({
    config,
    db,
    redis,
    logSink: (line) => logs.push(line),
  });

  const api = request(appInstance.app);

  async function loginAs(email: string, password: string) {
    const res = await api.post('/api/v1/auth/login').send({ email, password });
    if (res.status !== 200) {
      throw new Error(`Login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return {
      accessToken: res.body.data.accessToken as string,
      csrfToken: res.body.data.csrfToken as string,
      user: res.body.data.user as { id: string; email: string; role: string; name: string },
      cookies: res.headers['set-cookie'] as string[] | undefined,
    };
  }

  return {
    config,
    db,
    redis,
    logs,
    seeded,
    api,
    ...appInstance,
    loginAs,
    close() {
      db.close();
    },
  };
}
