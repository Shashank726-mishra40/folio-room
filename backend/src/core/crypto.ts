import crypto from 'node:crypto';

export interface EncryptionKeyRing {
  primaryId: string;
  keys: Map<string, Buffer>;
}

/**
 * Supports single `base64Key` or rotated keyring `k2:base64Key2,k1:base64Key1`.
 */
export function parseEncryptionKeyRing(raw: string): EncryptionKeyRing {
  const keys = new Map<string, Buffer>();
  let primaryId = 'k1';

  const entries = raw.split(',').map((s) => s.trim()).filter(Boolean);
  entries.forEach((entry, idx) => {
    const [maybeId, maybeB64] = entry.includes(':') ? entry.split(':', 2) : [`k${idx + 1}`, entry];
    const buf = Buffer.from(maybeB64, 'base64');
    if (buf.length !== 32) {
      throw new Error(`Encryption key "${maybeId}" must decode to 32 bytes.`);
    }
    if (idx === 0) primaryId = maybeId;
    keys.set(maybeId, buf);
  });

  if (!keys.size) {
    throw new Error('At least one 32-byte AES encryption key is required.');
  }
  return { primaryId, keys };
}

export function encryptField(plaintext: string, rawKeyRing: string): string {
  const ring = parseEncryptionKeyRing(rawKeyRing);
  const key = ring.keys.get(ring.primaryId)!;
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ring.primaryId}:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
}

export function decryptField(ciphertext: string | null | undefined, rawKeyRing: string): string | null {
  if (!ciphertext) return null;
  const parts = ciphertext.split(':');
  if (parts.length !== 4) return null;
  const [keyId, ivB64, tagB64, dataB64] = parts;
  const ring = parseEncryptionKeyRing(rawKeyRing);
  const key = ring.keys.get(keyId);
  if (!key) throw new Error(`Unknown encryption key version: ${keyId}`);

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

export function sha256Hex(input: string | Buffer): string {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function hashIpAddress(ip: string, salt: string): string {
  return crypto.createHmac('sha256', salt).update(ip).digest('hex');
}

export function hmacSha256Hex(payload: string | Buffer, secret: string): string {
  return crypto.createHmac('sha256', secret).update(payload).digest('hex');
}

export function timingSafeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

export function randomTokenHex(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}
