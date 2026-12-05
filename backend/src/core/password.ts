import crypto from 'node:crypto';
import { AppError } from './errors.js';

const COMMON_BREACHED_PASSWORDS = new Set([
  'password123',
  'password1234',
  '1234567890',
  '123456789012',
  'qwerty12345',
  'admin123456',
  'letmein1234',
  'welcome1234',
  'iloveyou123',
  'folioroom1',
  'abc123456789',
  '0000000000'
]);

export const MIN_PASSWORD_LENGTH = 10;

export function validatePasswordStrength(password: string): void {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(400, 'WEAK_PASSWORD', `Password must be at least ${MIN_PASSWORD_LENGTH} characters long.`);
  }
  const normalized = password.trim().toLowerCase();
  if (COMMON_BREACHED_PASSWORDS.has(normalized)) {
    throw new AppError(
      400,
      'BREACHED_PASSWORD',
      'This password appears in common breach lists. Choose a more unique passphrase.'
    );
  }
}

/**
 * Hashes password with argon2id when `argon2` native module is installed (memory=19456 KiB,
 * iterations=2, parallelism=1), falling back to constant-time `crypto.scryptSync`
 * parameterized for Node LTS environments without native bindings.
 */
export async function hashPassword(
  password: string,
  params: { memoryKiB: number; iterations: number } = { memoryKiB: 19456, iterations: 2 }
): Promise<string> {
  try {
    const modName = 'argon2';
    const argon2 = (await import(/* @vite-ignore */ modName)) as any;
    if (argon2?.hash) {
      return await argon2.hash(password, {
        type: argon2.argon2id,
        memoryCost: params.memoryKiB,
        timeCost: params.iterations,
        parallelism: 1
      });
    }
  } catch {
    // Fallback to Node crypto.scrypt
  }

  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
  return `$scrypt$m=${params.memoryKiB},t=${params.iterations},p=1$${salt}$${derived}`;
}

export async function verifyPassword(password: string, storedHash: string): Promise<boolean> {
  if (storedHash.startsWith('$argon2')) {
    try {
      const modName = 'argon2';
      const argon2 = (await import(/* @vite-ignore */ modName)) as any;
      if (argon2?.verify) {
        return await argon2.verify(storedHash, password);
      }
    } catch {
      return false;
    }
  }

  const parts = storedHash.split('$');
  // $scrypt$m=...,t=...,p=1$salt$hash
  if (parts.length === 5 && parts[1] === 'scrypt') {
    const salt = parts[3];
    const expectedHex = parts[4];
    const derived = crypto.scryptSync(password, salt, 32, { N: 16384, r: 8, p: 1 }).toString('hex');
    const a = Buffer.from(derived, 'hex');
    const b = Buffer.from(expectedHex, 'hex');
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }
  return false;
}
