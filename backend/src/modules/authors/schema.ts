import { z } from 'zod';

const payoutDetailsSchema = z
  .object({
    method: z.enum(['bank_transfer', 'upi']),
    accountHolderName: z.string().trim().min(2).max(120),
    accountNumber: z.string().trim().min(4).max(34).optional(),
    ifscCode: z.string().trim().min(4).max(20).optional(),
    upiId: z.string().trim().min(4).max(100).optional(),
  })
  .strict();

export const createAuthorProfileBodySchema = z
  .object({
    displayName: z.string().trim().min(2).max(120),
    bio: z.string().trim().max(1500).default(''),
    avatarUrl: z.string().trim().url().max(500).nullable().optional(),
    payoutDetails: payoutDetailsSchema.optional(),
  })
  .strict();

export const updateAuthorProfileBodySchema = z
  .object({
    displayName: z.string().trim().min(2).max(120).optional(),
    bio: z.string().trim().max(1500).optional(),
    avatarUrl: z.string().trim().url().max(500).nullable().optional(),
    payoutDetails: payoutDetailsSchema.optional(),
  })
  .strict();

export const authorIdParamSchema = z.object({ id: z.string().uuid() }).strict();
