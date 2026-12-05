import { z } from 'zod';

export const listBooksQuerySchema = z
  .object({
    category: z.string().trim().max(80).optional(),
    format: z.enum(['hardcover', 'paperback', 'ebook']).optional(),
    year: z.coerce.number().int().min(1900).max(2100).optional(),
    authorId: z.string().uuid().optional(),
    minPricePaise: z.coerce.number().int().min(0).optional(),
    maxPricePaise: z.coerce.number().int().min(0).optional(),
    rentable: z
      .enum(['true', 'false', '1', '0'])
      .transform((v) => v === 'true' || v === '1')
      .optional(),
    q: z.string().trim().max(120).optional(),
    sort: z.enum(['featured', 'newest', 'price_asc', 'price_desc', 'rating']).default('featured'),
    cursor: z.string().max(256).optional(),
    limit: z.coerce.number().int().min(1).max(50).default(12),
  })
  .strict();

export const bookSlugParamSchema = z
  .object({
    slug: z.string().trim().min(1).max(200),
  })
  .strict();

export const searchQuerySchema = z
  .object({
    q: z.string().trim().min(1).max(120),
  })
  .strict();
