import dotenv from 'dotenv';

dotenv.config();

export const CONFIG = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 4180),
  appUrl: process.env.APP_URL || process.env.RENDER_EXTERNAL_URL || 'http://localhost:5175',
  databaseUrl: process.env.DATABASE_URL || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-folio-room-jwt-secret-change-in-prod-32b',
  csrfSecret: process.env.CSRF_SECRET || 'dev-folio-room-csrf-secret-change-in-prod-32b',
  encryptionKey: process.env.ENCRYPTION_KEY || 'dev-folio-room-32-byte-aes-key!!',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  razorpayKeyId: process.env.RAZORPAY_KEY_ID || 'rzp_test_folio_demo',
  razorpayKeySecret: process.env.RAZORPAY_KEY_SECRET || 'rzp_test_secret_folio_demo',
  razorpayWebhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || 'rzp_webhook_secret_folio_demo',
  stripeSecretKey: process.env.STRIPE_SECRET_KEY || 'sk_test_folio_demo',
  stripePublishableKey: process.env.STRIPE_PUBLISHABLE_KEY || 'pk_test_folio_demo',
  stripeWebhookSecret: process.env.STRIPE_WEBHOOK_SECRET || 'whsec_test_folio_demo',
  s3Endpoint: process.env.S3_ENDPOINT || '',
  s3Region: process.env.S3_REGION || 'ap-south-1',
  s3Bucket: process.env.S3_BUCKET || 'folio-room-assets',
  s3AccessKeyId: process.env.S3_ACCESS_KEY_ID || '',
  s3SecretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
  resendApiKey: process.env.RESEND_API_KEY || '',
  emailFrom: process.env.EMAIL_FROM || 'Folio Room <orders@folioroom.example>',
  sellerName: process.env.SELLER_NAME || 'Folio Room Editions Pvt. Ltd.',
  sellerGstin: process.env.SELLER_GSTIN || '27AAACF1234F1Z5',
  sellerState: (process.env.SELLER_STATE || 'MH').toUpperCase(),
  sellerAddress: process.env.SELLER_ADDRESS || '42 Kala Ghoda, Fort, Mumbai 400001, India'
};

export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP'] as const;
export type SupportedCurrency = (typeof SUPPORTED_CURRENCIES)[number];
