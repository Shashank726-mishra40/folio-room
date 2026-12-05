import { z } from 'zod';

export const paymentEventIdParamSchema = z.object({ id: z.string().uuid() }).strict();
