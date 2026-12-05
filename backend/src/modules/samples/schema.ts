import { z } from 'zod';

export const samplePageParamSchema = z
  .object({
    bookId: z.string().uuid(),
    n: z.coerce.number().int().min(1).max(3),
  })
  .strict();
