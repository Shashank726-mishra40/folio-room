import { z } from 'zod';

export const downloadBookParamSchema = z.object({ bookId: z.string().uuid() }).strict();
