import { z } from 'zod';

export const legalSlugParamSchema = z
  .object({
    slug: z.enum(['terms', 'privacy', 'refund', 'shipping', 'rental-terms', 'refund-policy']),
  })
  .strict();

export const contactBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255),
    subject: z.string().trim().min(3).max(160),
    message: z.string().trim().min(10).max(4000),
  })
  .strict();
