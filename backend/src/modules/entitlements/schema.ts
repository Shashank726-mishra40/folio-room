import { z } from 'zod';

export const entitlementBookParamSchema = z.object({ bookId: z.string().uuid() }).strict();
