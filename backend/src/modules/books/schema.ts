import { z } from 'zod';

const hexColor = z.string().regex(/^#[0-9A-Fa-f]{6}$/);

export const bookIdParamSchema = z.object({ id: z.string().uuid() }).strict();

export const fileCompleteParamSchema = z
  .object({
    id: z.string().uuid(),
    fileId: z.string().uuid(),
  })
  .strict();

export const createAuthorBookBodySchema = z
  .object({
    title: z.string().trim().min(2).max(200),
    slug: z
      .string()
      .trim()
      .min(2)
      .max(200)
      .regex(/^[a-z0-9-]+$/),
    categoryId: z.string().uuid(),
    year: z.number().int().min(1900).max(2100),
    pages: z.number().int().min(8).max(5000),
    edition: z.string().trim().max(80).nullable().optional(),
    note: z.string().trim().min(10).max(4000),
    coverUrl: z.string().trim().max(500).nullable().optional(),
    spineColour: hexColor,
    endpaperColour: hexColor,
    accentColour: hexColor.nullable().optional(),
  })
  .strict();

export const updateAuthorBookBodySchema = createAuthorBookBodySchema.partial().strict();

export const updateAuthorFormatsBodySchema = z
  .object({
    formats: z
      .array(
        z
          .object({
            type: z.enum(['hardcover', 'paperback', 'ebook']),
            pricePaise: z.number().int().positive().max(10_000_000),
            currency: z.enum(['INR', 'USD', 'EUR']).default('INR'),
            stock: z.number().int().min(0).max(100_000).nullable(),
            isActive: z.boolean().default(true),
          })
          .strict(),
      )
      .min(1)
      .max(3),
  })
  .strict();

export const createUploadUrlBodySchema = z
  .object({
    kind: z.enum(['ebook_pdf', 'sample_pdf', 'cover_image']),
    mimeType: z.enum(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']),
    sizeBytes: z.number().int().positive().max(50 * 1024 * 1024),
  })
  .strict();

export const completeUploadBodySchema = z
  .object({
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    sizeBytes: z.number().int().positive().max(50 * 1024 * 1024),
  })
  .strict();

export const updateSamplesBodySchema = z
  .object({
    pages: z
      .array(
        z
          .object({
            pageNumber: z.number().int().min(1).max(3),
            heading: z.string().trim().max(200).nullable().optional(),
            bodyText: z.string().trim().min(10).max(20_000),
          })
          .strict(),
      )
      .min(1)
      .max(3),
  })
  .strict();
