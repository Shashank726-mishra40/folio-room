import { z } from 'zod';

export const rentalBookIdParamSchema = z.object({ bookId: z.string().uuid() }).strict();
export const rentalIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const startRentalBodySchema = z
  .object({
    bookId: z.string().uuid(),
    planId: z.string().uuid(),
    gateway: z.enum(['razorpay', 'stripe']).default('razorpay'),
  })
  .strict();

export const extendRentalBodySchema = z
  .object({
    planId: z.string().uuid(),
    gateway: z.enum(['razorpay', 'stripe']).default('razorpay'),
  })
  .strict();

export const upsertRentalOfferBodySchema = z
  .object({
    isActive: z.boolean().default(true),
    plans: z
      .array(
        z
          .object({
            durationDays: z.number().int().min(1).max(365),
            pricePaise: z.number().int().min(100).max(5_000_000),
            currency: z.enum(['INR', 'USD', 'EUR']).default('INR'),
            isActive: z.boolean().default(true),
          })
          .strict(),
      )
      .min(1)
      .max(5),
  })
  .strict();

export const authorRentalsQuerySchema = z
  .object({
    cursor: z.string().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(20),
  })
  .strict();
