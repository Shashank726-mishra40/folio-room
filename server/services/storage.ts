import crypto from 'node:crypto';
import { CONFIG } from '../config.js';
import { hmacSha256Hex, safeCompareHex } from '../crypto.js';

export interface SignedDownloadPayload {
  entitlementId: string;
  userId: string;
  bookId: string;
  s3Key: string;
  exp: number;
}

function encodeBase64Url(str: string): string {
  return Buffer.from(str, 'utf8').toString('base64url');
}

function decodeBase64Url(str: string): string {
  return Buffer.from(str, 'base64url').toString('utf8');
}

/**
 * Generates an AWS SigV4 presigned GET URL when S3 credentials are configured,
 * or a short-lived HMAC-signed local endpoint URL in development/test mode.
 */
export function createSignedDownloadUrl(params: {
  entitlementId: string;
  userId: string;
  bookId: string;
  s3Key: string;
  ttlSeconds?: number;
}): { url: string; expiresAt: string; provider: 's3' | 'local' } {
  const ttl = params.ttlSeconds ?? 300;
  const expiresAt = new Date(Date.now() + ttl * 1000).toISOString();

  if (
    CONFIG.s3Endpoint &&
    CONFIG.s3AccessKeyId &&
    CONFIG.s3SecretAccessKey &&
    !CONFIG.s3AccessKeyId.includes('replace_with')
  ) {
    const url = buildS3PresignedUrl(params.s3Key, ttl);
    return { url, expiresAt, provider: 's3' };
  }

  const payload: SignedDownloadPayload = {
    entitlementId: params.entitlementId,
    userId: params.userId,
    bookId: params.bookId,
    s3Key: params.s3Key,
    exp: Math.floor(Date.now() / 1000) + ttl
  };
  const encoded = encodeBase64Url(JSON.stringify(payload));
  const sig = hmacSha256Hex(CONFIG.jwtSecret, encoded);
  return {
    url: `/api/downloads/signed?token=${encodeURIComponent(`${encoded}.${sig}`)}`,
    expiresAt,
    provider: 'local'
  };
}

export function verifySignedDownloadToken(token: string | undefined): SignedDownloadPayload | null {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expected = hmacSha256Hex(CONFIG.jwtSecret, encoded);
  if (!safeCompareHex(expected, sig)) return null;

  try {
    const payload = JSON.parse(decodeBase64Url(encoded)) as SignedDownloadPayload;
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

function buildS3PresignedUrl(s3Key: string, ttlSeconds: number): string {
  const endpoint = new URL(CONFIG.s3Endpoint);
  const host = endpoint.host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const credentialScope = `${dateStamp}/${CONFIG.s3Region}/s3/aws4_request`;
  const canonicalUri = `/${CONFIG.s3Bucket}/${s3Key.replace(/^\/+/, '')}`;

  const query = new URLSearchParams({
    'X-Amz-Algorithm': 'AWS4-HMAC-SHA256',
    'X-Amz-Credential': `${CONFIG.s3AccessKeyId}/${credentialScope}`,
    'X-Amz-Date': amzDate,
    'X-Amz-Expires': String(ttlSeconds),
    'X-Amz-SignedHeaders': 'host'
  });
  query.sort();
  const canonicalQuery = query.toString();
  const canonicalRequest = [
    'GET',
    canonicalUri,
    canonicalQuery,
    `host:${host}\n`,
    'host',
    'UNSIGNED-PAYLOAD'
  ].join('\n');

  const hashReq = crypto.createHash('sha256').update(canonicalRequest).digest('hex');
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, credentialScope, hashReq].join('\n');

  const hmac = (key: Buffer | string, msg: string) =>
    crypto.createHmac('sha256', key).update(msg).digest();
  const kDate = hmac(`AWS4${CONFIG.s3SecretAccessKey}`, dateStamp);
  const kRegion = hmac(kDate, CONFIG.s3Region);
  const kService = hmac(kRegion, 's3');
  const kSigning = hmac(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  return `${endpoint.origin}${canonicalUri}?${canonicalQuery}&X-Amz-Signature=${signature}`;
}

function pdfEscape(text: string): string {
  return text.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}

/**
 * Generates a valid single- or multi-page PDF 1.4 document with zero external dependencies.
 */
export function buildPdfBuffer(title: string, pages: string[][]): Buffer {
  const objects: string[] = [];
  const pageIds: number[] = [];

  // Object 1: Catalog, Object 2: Pages, Object 3: Font
  objects.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objects.push(''); // placeholder for Pages object 2
  objects.push('3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');

  let nextId = 4;
  for (const lines of pages) {
    const contentId = nextId++;
    const pageId = nextId++;
    pageIds.push(pageId);

    const streamLines = ['BT', '/F1 18 Tf', '56 756 Td', `(${pdfEscape(title)}) Tj`, '/F1 11 Tf', '0 -28 Td'];
    for (const line of lines) {
      streamLines.push(`(${pdfEscape(line)}) Tj`);
      streamLines.push('0 -16 Td');
    }
    streamLines.push('ET');
    const streamStr = streamLines.join('\n');

    objects.push(
      `${contentId} 0 obj\n<< /Length ${Buffer.byteLength(streamStr, 'utf8')} >>\nstream\n${streamStr}\nendstream\nendobj\n`
    );
    objects.push(
      `${pageId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R >> >> /Contents ${contentId} 0 R >>\nendobj\n`
    );
  }

  objects[1] = `2 0 obj\n<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>\nendobj\n`;

  let body = '%PDF-1.4\n';
  const offsets: number[] = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(body, 'utf8'));
    body += obj;
  }
  const xrefPos = Buffer.byteLength(body, 'utf8');
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    xref += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  const trailer = `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body + xref + trailer, 'utf8');
}
