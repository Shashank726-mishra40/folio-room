import { z } from 'zod';

export const signupBodySchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    email: z.string().trim().email().max(255),
    password: z.string().min(10).max(128),
  })
  .strict();

export const verifyEmailBodySchema = z
  .object({
    token: z.string().trim().min(16).max(256),
  })
  .strict();

export const loginBodySchema = z
  .object({
    email: z.string().trim().email().max(255),
    password: z.string().min(1).max(128),
  })
  .strict();

export const forgotPasswordBodySchema = z
  .object({
    email: z.string().trim().email().max(255),
  })
  .strict();

export const resetPasswordBodySchema = z
  .object({
    token: z.string().trim().min(16).max(256),
    newPassword: z.string().min(10).max(128),
  })
  .strict();

export const googleCallbackQuerySchema = z
  .object({
    code: z.string().trim().min(1),
    state: z.string().trim().min(16),
  })
  .strict();
