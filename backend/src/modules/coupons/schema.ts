import { z } from 'zod';

export const applyCouponCodeSchema = z
  .object({
    code: z.string().trim().min(2).max(40),
  })
  .strict();

export const createCouponBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .min(2)
      .max(40)
      .regex(/^[A-Z0-9_-]+$/),
    kind: z.enum(['percent', 'fixed']),
    value: z.number().int().positive(),
    appliesToRentals: z.boolean().default(false),
    minSubtotalPaise: z.number().int().min(0).default(0),
    maxDiscountPaise: z.number().int().positive().nullable().optional(),
    maxUses: z.number().int().positive().nullable().optional(),
    startsAt: z.string().datetime().nullable().optional(),
    endsAt: z.string().datetime().nullable().optional(),
    isActive: z.boolean().default(true),
  })
  .strict();
