import { afterEach, describe, expect, it } from 'vitest';
import crypto from 'node:crypto';
import { loadConfig } from '../../src/config/env.js';
import {
  decryptField,
  encryptField,
  parseEncryptionKeyRing,
} from '../../src/core/crypto.js';
import { decodeCursor, encodeCursor } from '../../src/core/cursor.js';
import { signAccessJwt, verifyAccessJwt } from '../../src/core/jwt.js';
import { createLogger, redactValue } from '../../src/core/logger.js';
import {
  calculateCommissionAndNet,
  calculateTaxForLine,
  divHalfUp,
  mulBpsHalfUp,
} from '../../src/core/money.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../../src/core/password.js';
import { advanceClockMs, setClock } from '../../src/core/time.js';
import { uuidv7 } from '../../src/core/ids.js';

afterEach(() => {
  setClock(new Date());
});

describe('Unit: money, tax & rental pro-rata calculations', () => {
  it('rounds integer paise half-up deterministically with zero float drift', () => {
    expect(divHalfUp(5, 2)).toBe(3);
    expect(divHalfUp(4, 2)).toBe(2);
    expect(divHalfUp(1, 2)).toBe(1);
    expect(mulBpsHalfUp(19999, 1500)).toBe(3000); // 199.99 * 15% = 29.9985 -> 30.00 (3000 paise)
  });

  it('splits GST cleanly into CGST+SGST for same-state, IGST interstate, 0% printed books, VAT intl', () => {
    const sameState = calculateTaxForLine({
      taxablePaise: 100000,
      country: 'IN',
      state: 'MH',
      sellerState: 'MH',
      indiaGstBps: 1800,
      intlVatBps: 1800,
    });
    expect(sameState.taxPaise).toBe(18000);
    expect(sameState.lines.map((l) => [l.kind, l.amountPaise])).toEqual([
      ['cgst', 9000],
      ['sgst', 9000],
    ]);

    const interState = calculateTaxForLine({
      taxablePaise: 100000,
      country: 'IN',
      state: 'KA',
      sellerState: 'MH',
      indiaGstBps: 1800,
      intlVatBps: 1800,
    });
    expect(interState.taxPaise).toBe(18000);
    expect(interState.lines).toEqual([{ kind: 'igst', rateBps: 1800, amountPaise: 18000 }]);

    const printedIndia = calculateTaxForLine({
      taxablePaise: 240000,
      country: 'IN',
      state: 'KA',
      sellerState: 'MH',
      indiaGstBps: 0,
      intlVatBps: 500,
    });
    expect(printedIndia.taxPaise).toBe(0);
    expect(printedIndia.lines).toEqual([]);

    const intlVat = calculateTaxForLine({
      taxablePaise: 100000,
      country: 'DE',
      state: 'BE',
      sellerState: 'MH',
      indiaGstBps: 1800,
      intlVatBps: 1900,
    });
    expect(intlVat.taxPaise).toBe(19000);
    expect(intlVat.lines[0]?.kind).toBe('vat');
  });

  it('maintains commission + authorNet == lineTotal invariant', () => {
    for (const amount of [100, 19900, 33333, 59900, 149999]) {
      const split = calculateCommissionAndNet(amount, 1500);
      expect(split.commissionPaise + split.authorNetPaise).toBe(amount);
    }
  });
});

describe('Unit: cursor, password, JWT, encryption & config startup validation', () => {
  it('encodes and decodes opaque cursors safely', () => {
    const raw = encodeCursor({ sortVal: 94, id: uuidv7() });
    const parsed = decodeCursor(raw);
    expect(parsed?.sortVal).toBe(94);
    expect(() => decodeCursor('tampered$$$cursor')).toThrow();
  });

  it('enforces password policy and constant-time hash verification', async () => {
    expect(() => validatePasswordStrength('short12')).toThrow();
    expect(() => validatePasswordStrength('password123')).toThrow();
    expect(() => validatePasswordStrength('A1_VeryUniqueDesignPass!99')).not.toThrow();

    const hash = await hashPassword('A1_VeryUniqueDesignPass!99');
    expect(await verifyPassword('A1_VeryUniqueDesignPass!99', hash)).toBe(true);
    expect(await verifyPassword('WrongPass!99', hash)).toBe(false);
  });

  it('signs and expires Ed25519 JWTs via controllable clock', () => {
    setClock(new Date('2026-06-01T12:00:00.000Z'));
    const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519', {
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });

    const token = signAccessJwt(
      { sub: uuidv7(), role: 'reader', sid: uuidv7() },
      privateKey,
      900,
    );
    const verified = verifyAccessJwt(token, publicKey);
    expect(verified?.role).toBe('reader');

    advanceClockMs(901 * 1000);
    expect(verifyAccessJwt(token, publicKey)).toBeNull();
  });

  it('supports AES-256-GCM keyring rotation seamlessly', () => {
    const k1 = Buffer.alloc(32, 1).toString('base64');
    const k2 = Buffer.alloc(32, 2).toString('base64');
    const oldCipher = encryptField('{"upi":"author@okaxis"}', `k1:${k1}`);
    const rotatedRing = `k2:${k2},k1:${k1}`;
    parseEncryptionKeyRing(rotatedRing);

    expect(decryptField(oldCipher, rotatedRing)).toBe('{"upi":"author@okaxis"}');
    const newCipher = encryptField('{"upi":"author@okaxis"}', rotatedRing);
    expect(newCipher.startsWith('k2:')).toBe(true);
    expect(decryptField(newCipher, rotatedRing)).toBe('{"upi":"author@okaxis"}');
  });

  it('fails fast at startup when required secrets are missing', () => {
    expect(() => loadConfig({ NODE_ENV: 'production' })).toThrow();
  });

  it('redacts sensitive secrets, emails, cards, tokens, and signed URLs from logs', () => {
    const lines: string[] = [];
    const logger = createLogger('info', (line) => lines.push(line));
    logger.info('security.test', {
      password: 'MySecretPassword123!',
      email: 'alice@example.com',
      authorization: 'Bearer abc.def.ghi',
      signedUrl: 'https://s3.local/bucket/book.pdf?X-Amz-Signature=deadbeef',
    });

    const output = lines.join('\n');
    expect(output).not.toContain('MySecretPassword123!');
    expect(output).not.toContain('alice@example.com');
    expect(output).not.toContain('deadbeef');
    expect(output).not.toContain('abc.def.ghi');
    expect(redactValue('al@x.io')).toBe('[REDACTED_EMAIL]');
  });
});
