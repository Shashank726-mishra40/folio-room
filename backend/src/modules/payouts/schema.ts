import { z } from 'zod';

export const requestPayoutBodySchema = z
  .object({
    amountPaise: z.number().int().positive().max(100_000_000).optional(),
  })
  .strict();
