import crypto from 'node:crypto';
import { nowMs } from './time.js';

/**
 * Generates an RFC 9562 UUIDv7 string (48-bit Unix epoch ms timestamp + rand_a + rand_b).
 */
export function uuidv7(timestampMs: number = nowMs()): string {
  const bytes = crypto.randomBytes(16);
  const ts = BigInt(Math.max(0, Math.trunc(timestampMs)));

  // 48-bit big-endian ms timestamp in bytes 0..5
  bytes[0] = Number((ts >> 40n) & 0xffn);
  bytes[1] = Number((ts >> 32n) & 0xffn);
  bytes[2] = Number((ts >> 24n) & 0xffn);
  bytes[3] = Number((ts >> 16n) & 0xffn);
  bytes[4] = Number((ts >> 8n) & 0xffn);
  bytes[5] = Number(ts & 0xffn);

  // Version 7 (0b0111)
  bytes[6] = (bytes[6] & 0x0f) | 0x70;
  // Variant RFC 4122 (0b10)
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
