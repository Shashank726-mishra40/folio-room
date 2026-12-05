import { z } from 'zod';

export const bookIdReviewsParamSchema = z.object({ bookId: z.string().uuid() }).strict();

export const createReviewBodySchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    title: z.string().trim().min(2).max(160),
    body: z.string().trim().min(10).max(4000),
  })
  .strict();
