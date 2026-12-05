import { z } from 'zod';

export const adminIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const adminBooksQuerySchema = z
  .object({
    status: z.enum(['draft', 'in_review', 'published', 'archived']).optional(),
  })
  .strict();

export const approveBookBodySchema = z
  .object({
    curatorScore: z.number().int().min(1).max(100).optional(),
    note: z.string().trim().max(4000).optional(),
  })
  .strict()
  .default({});

export const rejectBookBodySchema = z
  .object({
    reason: z.string().trim().min(5).max(1000),
  })
  .strict();

export const refundOrderBodySchema = z
  .object({
    amountPaise: z.number().int().positive().optional(),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const updateShippingBodySchema = z
  .object({
    trackingNumber: z.string().trim().min(3).max(120),
    carrier: z.string().trim().min(2).max(120),
  })
  .strict();

export const refundRentalBodySchema = z
  .object({
    prorate: z.boolean().default(false),
    reason: z.string().trim().min(3).max(500),
  })
  .strict();

export const adminUpdateUserBodySchema = z
  .object({
    status: z.enum(['active', 'suspended']).optional(),
    role: z.enum(['reader', 'author', 'admin']).optional(),
  })
  .strict();

export const adminUpdateSettingBodySchema = z
  .object({
    key: z.enum([
      'default_commission_bps',
      'min_payout_paise',
      'default_currency',
      'default_timezone',
    ]),
    value: z.union([z.number().int().min(0), z.string().min(1).max(120)]),
  })
  .strict();

export const markPayoutPaidBodySchema = z
  .object({
    reference: z.string().trim().min(3).max(120),
  })
  .strict();
