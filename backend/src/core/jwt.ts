import crypto from 'node:crypto';
import { nowMs } from './time.js';

export interface AccessTokenClaims {
  sub: string;
  role: 'reader' | 'author' | 'admin';
  sid: string;
  iat: number;
  exp: number;
}

function b64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function b64UrlDecode(str: string): Buffer {
  return Buffer.from(str, 'base64url');
}

function detectAlg(keyPem: string): 'EdDSA' | 'RS256' {
  const keyObj = crypto.createPrivateKey(keyPem);
  return keyObj.asymmetricKeyType === 'rsa' ? 'RS256' : 'EdDSA';
}

export function signAccessJwt(
  payload: { sub: string; role: 'reader' | 'author' | 'admin'; sid: string },
  privateKeyPem: string,
  ttlSeconds: number
): string {
  const alg = detectAlg(privateKeyPem);
  const iat = Math.floor(nowMs() / 1000);
  const exp = iat + ttlSeconds;

  const header = b64UrlEncode(JSON.stringify({ alg, typ: 'JWT' }));
  const body = b64UrlEncode(JSON.stringify({ ...payload, iat, exp }));
  const signingInput = `${header}.${body}`;

  const sig =
    alg === 'EdDSA'
      ? crypto.sign(null, Buffer.from(signingInput, 'utf8'), privateKeyPem)
      : crypto.sign('RSA-SHA256', Buffer.from(signingInput, 'utf8'), privateKeyPem);

  return `${signingInput}.${b64UrlEncode(sig)}`;
}

export function verifyAccessJwt(token: string, publicKeyPem: string): AccessTokenClaims | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [headerB64, bodyB64, sigB64] = parts;

  try {
    const header = JSON.parse(b64UrlDecode(headerB64).toString('utf8')) as { alg?: string; typ?: string };
    if (header.typ !== 'JWT' || (header.alg !== 'EdDSA' && header.alg !== 'RS256')) {
      return null;
    }

    const signingInput = Buffer.from(`${headerB64}.${bodyB64}`, 'utf8');
    const sig = b64UrlDecode(sigB64);

    const valid =
      header.alg === 'EdDSA'
        ? crypto.verify(null, signingInput, publicKeyPem, sig)
        : crypto.verify('RSA-SHA256', signingInput, publicKeyPem, sig);

    if (!valid) return null;

    const claims = JSON.parse(b64UrlDecode(bodyB64).toString('utf8')) as AccessTokenClaims;
    const nowSec = Math.floor(nowMs() / 1000);
    if (!claims.sub || !claims.exp || nowSec >= claims.exp) {
      return null;
    }
    return claims;
  } catch {
    return null;
  }
}
