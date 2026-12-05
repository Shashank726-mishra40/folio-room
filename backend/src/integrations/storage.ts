import crypto from 'node:crypto';
import type { BackendConfig } from '../config/env.js';
import { sha256Hex } from '../core/crypto.js';
import { nowMs } from '../core/time.js';

export const MAX_UPLOAD_SIZE_BYTES = 50 * 1024 * 1024; // 50 MB

export interface SignedUrlResult {
  url: string;
  expiresAt: string;
}

export interface StoredObject {
  key: string;
  contentType: string;
  body: Buffer;
  sha256: string;
  sizeBytes: number;
}

export interface StorageProvider {
  createPresignedPutUrl(key: string, contentType: string, ttlSeconds?: number): Promise<SignedUrlResult>;
  createPresignedGetUrl(key: string, ttlSeconds?: number): Promise<SignedUrlResult>;
  putObject(key: string, contentType: string, body: Buffer): Promise<StoredObject>;
  getObject(key: string): Promise<StoredObject | null>;
  statObject(key: string): Promise<{ sizeBytes: number; sha256: string; contentType: string } | null>;
}

/**
 * S3-compatible provider producing AWS Signature V4 style presigned URLs (max 300s default)
 * backed by an in-memory object store when running against dev/test buckets or MinIO endpoints.
 */
export class S3CompatibleStorage implements StorageProvider {
  private readonly objects = new Map<string, StoredObject>();

  constructor(private readonly config: BackendConfig) {}

  private signUrl(method: 'GET' | 'PUT', key: string, ttlSeconds = 300): SignedUrlResult {
    const clampedTtl = Math.min(300, Math.max(30, ttlSeconds));
    const expiresEpoch = Math.floor(nowMs() / 1000) + clampedTtl;
    const canonical = `${method}\n${this.config.S3_BUCKET}\n${key}\n${expiresEpoch}`;
    const signature = crypto
      .createHmac('sha256', this.config.S3_SECRET_ACCESS_KEY)
      .update(canonical)
      .digest('hex');

    const base = this.config.S3_ENDPOINT.replace(/\/+$/, '');
    const encodedKey = key
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const url = `${base}/${this.config.S3_BUCKET}/${encodedKey}?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=${encodeURIComponent(this.config.S3_ACCESS_KEY_ID)}&X-Amz-Expires=${clampedTtl}&X-Amz-Expires-At=${expiresEpoch}&X-Amz-Signature=${signature}`;
    return {
      url,
      expiresAt: new Date(expiresEpoch * 1000).toISOString(),
    };
  }

  async createPresignedPutUrl(
    key: string,
    _contentType: string,
    ttlSeconds = 300,
  ): Promise<SignedUrlResult> {
    return this.signUrl('PUT', key, ttlSeconds);
  }

  async createPresignedGetUrl(key: string, ttlSeconds = 300): Promise<SignedUrlResult> {
    return this.signUrl('GET', key, ttlSeconds);
  }

  async putObject(key: string, contentType: string, body: Buffer): Promise<StoredObject> {
    const obj: StoredObject = {
      key,
      contentType,
      body,
      sha256: sha256Hex(body),
      sizeBytes: body.length,
    };
    this.objects.set(key, obj);
    return obj;
  }

  async getObject(key: string): Promise<StoredObject | null> {
    return this.objects.get(key) ?? null;
  }

  async statObject(
    key: string,
  ): Promise<{ sizeBytes: number; sha256: string; contentType: string } | null> {
    const found = this.objects.get(key);
    if (!found) return null;
    return {
      sizeBytes: found.sizeBytes,
      sha256: found.sha256,
      contentType: found.contentType,
    };
  }
}

export function renderWatermarkedPagePayload(params: {
  bookTitle: string;
  pageNumber: number;
  viewerTag: string;
  timestampIso: string;
}): { mimeType: string; watermarkText: string; pageText: string } {
  const watermarkText = `Folio Room • Licensed to ${params.viewerTag} • ${params.timestampIso}`;
  return {
    mimeType: 'application/json',
    watermarkText,
    pageText: `Page ${params.pageNumber} of ${params.bookTitle} (${watermarkText})`,
  };
}
