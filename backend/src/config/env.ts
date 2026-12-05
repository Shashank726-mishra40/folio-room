import { z } from 'zod';

const boolFlag = z
  .string()
  .transform((v) => v.trim().toLowerCase())
  .pipe(z.enum(['true', 'false']))
  .transform((v) => v === 'true');

export const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']),
  PORT: z.coerce.number().int().min(1).max(65535),
  APP_BASE_URL: z.string().url(),
  FRONTEND_ORIGINS: z.string().min(1),
  DATABASE_URL: z.string().min(1),
  DATABASE_DIRECT_URL: z.string().min(1),
  REDIS_URL: z.string().min(1),
  JWT_PRIVATE_KEY: z.string().min(20),
  JWT_PUBLIC_KEY: z.string().min(20),
  JWT_ACCESS_TTL: z.coerce.number().int().min(60).max(86400),
  REFRESH_TTL_DAYS: z.coerce.number().int().min(1).max(365),
  ARGON2_MEMORY_KIB: z.coerce.number().int().min(1024),
  ARGON2_ITERATIONS: z.coerce.number().int().min(1),
  GOOGLE_CLIENT_ID: z.string().min(1),
  GOOGLE_CLIENT_SECRET: z.string().min(1),
  GOOGLE_REDIRECT_URI: z.string().url(),
  RAZORPAY_KEY_ID: z.string().min(1),
  RAZORPAY_KEY_SECRET: z.string().min(1),
  RAZORPAY_WEBHOOK_SECRET: z.string().min(8),
  STRIPE_SECRET_KEY: z.string().min(1),
  STRIPE_WEBHOOK_SECRET: z.string().min(8),
  S3_ENDPOINT: z.string().url(),
  S3_REGION: z.string().min(1),
  S3_BUCKET: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  EMAIL_PROVIDER: z.enum(['resend', 'sendgrid', 'memory']),
  EMAIL_API_KEY: z.string().min(1),
  EMAIL_FROM: z.string().min(3),
  ENCRYPTION_KEY: z.string().refine((val) => {
    const first = val.includes(':') ? val.split(':')[1] : val;
    try {
      return Buffer.from(first, 'base64').length === 32;
    } catch {
      return false;
    }
  }, 'ENCRYPTION_KEY must decode from base64 to exactly 32 bytes (optionally keyId:base64Key).'),
  IP_HASH_SALT: z.string().min(8),
  COMMERCE_ENABLED: boolFlag,
  RENTAL_ENABLED: boolFlag,
  DEFAULT_CURRENCY: z.enum(['INR', 'USD']),
  DEFAULT_TIMEZONE: z.string().min(1),
  DEFAULT_COMMISSION_BPS: z.coerce.number().int().min(0).max(9000),
  MIN_PAYOUT_PAISE: z.coerce.number().int().min(100),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal'])
});

export type BackendConfig = z.infer<typeof envSchema> & {
  frontendOriginsList: string[];
  jwtPrivateKeyPem: string;
  jwtPublicKeyPem: string;
};

export function loadConfig(rawEnv: Record<string, string | undefined> = process.env): BackendConfig {
  const parsed = envSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const details = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Startup configuration validation failed: ${details}`);
  }
  const d = parsed.data;
  return {
    ...d,
    frontendOriginsList: d.FRONTEND_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean),
    jwtPrivateKeyPem: d.JWT_PRIVATE_KEY.replace(/\\n/g, '\n'),
    jwtPublicKeyPem: d.JWT_PUBLIC_KEY.replace(/\\n/g, '\n')
  };
}
