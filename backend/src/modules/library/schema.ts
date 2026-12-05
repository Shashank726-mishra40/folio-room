import { z } from 'zod';

export const libraryBookPageParamSchema = z
  .object({
    bookId: z.string().uuid(),
    n: z.coerce.number().int().min(1).max(5000),
  })
  .strict();

export const libraryRentalIdParamSchema = z.object({ id: z.string().uuid() }).strict();
