import { z } from 'zod';

export const shelfBookParamSchema = z.object({ bookId: z.string().uuid() }).strict();

export const addShelfItemBodySchema = z
  .object({
    bookId: z.string().uuid(),
    preferredFormatId: z.string().uuid().nullable().optional(),
  })
  .strict();
