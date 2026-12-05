import { z } from 'zod';

export const cartItemIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const addCartItemBodySchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('purchase'),
      bookId: z.string().uuid(),
      formatId: z.string().uuid(),
      quantity: z.number().int().min(1).max(20).default(1),
    })
    .strict(),
  z
    .object({
      kind: z.literal('rental'),
      bookId: z.string().uuid(),
      rentalPlanId: z.string().uuid(),
      quantity: z.literal(1).default(1),
    })
    .strict(),
]);

export const updateCartItemBodySchema = z
  .object({
    quantity: z.number().int().min(0).max(20),
  })
  .strict();

export const applyCartCouponBodySchema = z
  .object({
    code: z.string().trim().min(2).max(40),
  })
  .strict();
