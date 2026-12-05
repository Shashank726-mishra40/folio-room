import { z } from 'zod';

export const razorpayWebhookHeaderSchema = z
  .object({
    'x-razorpay-signature': z.string().min(16),
  })
  .passthrough();

export const stripeWebhookHeaderSchema = z
  .object({
    'stripe-signature': z.string().min(16),
  })
  .passthrough();
