import { z } from 'zod';

export const orderIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const listOrdersQuerySchema = z
  .object({
    cursor: z.string().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();

export const checkoutHeaderSchema = z
  .object({
    'idempotency-key': z.string().trim().min(8).max(128),
  })
  .passthrough();

export const shippingAddressSchema = z
  .object({
    recipientName: z.string().trim().min(2).max(120),
    line1: z.string().trim().min(3).max(200),
    line2: z.string().trim().max(200).optional(),
    city: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    postalCode: z.string().trim().min(3).max(20),
    countryCode: z.string().trim().length(2).toUpperCase().default('IN'),
    phone: z.string().trim().min(7).max(20),
  })
  .strict();

export const createOrderBodySchema = z
  .object({
    gateway: z.enum(['razorpay', 'stripe']),
    shippingAddress: shippingAddressSchema.optional(),
    sameStateTax: z.boolean().default(false),
    expectedCartDigest: z.string().length(64).optional(),
  })
  .strict();
