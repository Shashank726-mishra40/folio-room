import type { BackendConfig } from '../../config/env.js';
import { decryptField, encryptField, parseEncryptionKeyRing } from '../../core/crypto.js';
import { Errors } from '../../core/errors.js';
import { uuidv7 } from '../../core/ids.js';
import type { UsersRepository } from '../users/repository.js';
import type { AuthorsRepository } from './repository.js';
import type { AuthorProfileDto, AuthorRecord } from './types.js';

function maskSecret(val: string | undefined): string {
  if (!val) return '';
  if (val.length <= 4) return '****';
  return `${'*'.repeat(Math.min(8, val.length - 4))}${val.slice(-4)}`;
}

export class AuthorsService {
  private readonly rawEncryptionKey: string;

  constructor(
    private readonly repo: AuthorsRepository,
    private readonly usersRepo: UsersRepository,
    config: BackendConfig,
  ) {
    parseEncryptionKeyRing(config.ENCRYPTION_KEY);
    this.rawEncryptionKey = config.ENCRYPTION_KEY;
  }

  private toDto(row: AuthorRecord, includeMaskedPayout: boolean): AuthorProfileDto {
    let payoutDetailsMasked: Record<string, string> | null = null;
    if (includeMaskedPayout && row.payout_details_encrypted) {
      try {
        const decrypted = decryptField(row.payout_details_encrypted, this.rawEncryptionKey);
        if (decrypted) {
          const plain = JSON.parse(decrypted) as Record<string, string>;
          payoutDetailsMasked = {
            method: plain.method ?? 'bank_transfer',
            accountHolderName: plain.accountHolderName ?? '',
            ...(plain.accountNumber ? { accountNumber: maskSecret(plain.accountNumber) } : {}),
            ...(plain.ifscCode ? { ifscCode: plain.ifscCode } : {}),
            ...(plain.upiId ? { upiId: maskSecret(plain.upiId) } : {}),
          };
        }
      } catch {
        payoutDetailsMasked = null;
      }
    }

    return {
      id: row.id,
      userId: row.user_id,
      displayName: row.display_name,
      bio: row.bio,
      avatarUrl: row.avatar_key,
      payoutDetailsMasked,
      verified: Boolean(row.is_verified),
      commissionRateBps: row.commission_bps,
      createdAt: row.created_at,
    };
  }

  getPublicAuthor(authorId: string) {
    const author = this.repo.findById(authorId);
    if (!author) throw Errors.notFound('AUTHOR_NOT_FOUND', 'Author not found');
    return {
      author: {
        id: author.id,
        displayName: author.display_name,
        bio: author.bio,
        avatarUrl: author.avatar_key,
        verified: Boolean(author.is_verified),
      },
      books: this.repo.listPublishedBooksByAuthor(author.id),
    };
  }

  getMyAuthorProfile(userId: string): AuthorProfileDto {
    const author = this.repo.findByUserId(userId);
    if (!author) throw Errors.notFound('AUTHOR_PROFILE_NOT_FOUND', 'Author profile does not exist');
    return this.toDto(author, true);
  }

  getOptionalAuthorSummary(userId: string): AuthorProfileDto | null {
    const author = this.repo.findByUserId(userId);
    return author ? this.toDto(author, true) : null;
  }

  createProfile(
    userId: string,
    input: {
      displayName: string;
      bio: string;
      avatarUrl?: string | null;
      payoutDetails?: Record<string, string>;
    },
  ): AuthorProfileDto {
    const existing = this.repo.findByUserId(userId);
    if (existing) {
      throw Errors.conflict('AUTHOR_EXISTS', 'Author profile already exists for this account');
    }

    const encryptedPayout = input.payoutDetails
      ? encryptField(JSON.stringify(input.payoutDetails), this.rawEncryptionKey)
      : null;

    const author = this.repo.create({
      id: uuidv7(),
      userId,
      displayName: input.displayName,
      bio: input.bio,
      avatarUrl: input.avatarUrl ?? null,
      payoutDetailsEncrypted: encryptedPayout,
    });

    const user = this.usersRepo.findById(userId);
    if (user && user.role === 'reader') {
      this.usersRepo.setRole(userId, 'author');
    }

    return this.toDto(author, true);
  }

  updateProfile(
    userId: string,
    patch: {
      displayName?: string;
      bio?: string;
      avatarUrl?: string | null;
      payoutDetails?: Record<string, string>;
    },
  ): AuthorProfileDto {
    const author = this.repo.findByUserId(userId);
    if (!author) {
      throw Errors.notFound('AUTHOR_PROFILE_NOT_FOUND', 'Create an author profile first');
    }

    const encryptedPayout = patch.payoutDetails
      ? encryptField(JSON.stringify(patch.payoutDetails), this.rawEncryptionKey)
      : undefined;

    const updated = this.repo.update(author.id, {
      displayName: patch.displayName,
      bio: patch.bio,
      avatarUrl: patch.avatarUrl,
      payoutDetailsEncrypted: encryptedPayout,
    });

    return this.toDto(updated, true);
  }
}
