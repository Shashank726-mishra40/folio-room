import crypto from 'node:crypto';
import type { BackendConfig } from '../../config/env.js';
import { hashIpAddress, randomTokenHex, sha256Hex } from '../../core/crypto.js';
import { Errors } from '../../core/errors.js';
import { signAccessJwt } from '../../core/jwt.js';
import { hashPassword, validatePasswordStrength, verifyPassword } from '../../core/password.js';
import { uuidv7 } from '../../core/ids.js';
import { nowMs } from '../../core/time.js';
import type { EmailProvider } from '../../integrations/email.js';
import { CacheKeys, type RedisStore } from '../../integrations/redis.js';
import { toPublicUser, type UsersRepository } from '../users/repository.js';
import type { UserRecord } from '../users/types.js';
import type { AuthRepository } from './repository.js';
import type { GoogleUserClaims, LoginResult } from './types.js';

export type GoogleCodeExchanger = (
  code: string,
  codeVerifier: string,
  config: BackendConfig,
) => Promise<GoogleUserClaims>;

const DUMMY_SCRYPT_HASH =
  'scrypt$16384$8$1$00000000000000000000000000000000$000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000';

export class AuthService {
  private googleExchanger: GoogleCodeExchanger;

  constructor(
    private readonly authRepo: AuthRepository,
    private readonly usersRepo: UsersRepository,
    private readonly redis: RedisStore,
    private readonly email: EmailProvider,
    private readonly config: BackendConfig,
    private readonly onCartMerge?: (guestCartToken: string, userId: string) => void,
    googleExchanger?: GoogleCodeExchanger,
  ) {
    this.googleExchanger = googleExchanger ?? defaultGoogleCodeExchanger;
  }

  setGoogleExchanger(fn: GoogleCodeExchanger): void {
    this.googleExchanger = fn;
  }

  async signup(input: { name: string; email: string; password: string }) {
    const email = input.email.trim().toLowerCase();
    const existing = this.usersRepo.findByEmail(email);
    if (existing) {
      throw Errors.conflict('EMAIL_IN_USE', 'An account with this email already exists');
    }

    validatePasswordStrength(input.password);

    const passwordHash = await hashPassword(input.password, {
      memoryKiB: this.config.ARGON2_MEMORY_KIB,
      iterations: this.config.ARGON2_ITERATIONS,
    });

    const user = this.usersRepo.create({
      id: uuidv7(),
      name: input.name,
      email,
      passwordHash,
      role: 'reader',
      emailVerifiedAt: null,
    });

    const rawToken = randomTokenHex(24);
    this.authRepo.createAuthToken({
      id: uuidv7(),
      userId: user.id,
      type: 'verify_email',
      tokenHash: sha256Hex(rawToken),
      expiresAt: new Date(nowMs() + 24 * 60 * 60 * 1000).toISOString(),
    });

    await this.email.send({
      to: user.email,
      subject: 'Verify your Folio Room email',
      template: 'verify_email',
      text: `Verify your Folio Room account using token: ${rawToken}`,
      html: `<p>Welcome to Folio Room, ${user.name}. Verify your account: <code>${rawToken}</code></p>`,
    });

    return {
      user: toPublicUser(user),
      verificationRequired: true,
    };
  }

  async verifyEmail(rawToken: string): Promise<{ verified: boolean }> {
    const tokenRow = this.authRepo.findTokenByHash(sha256Hex(rawToken), 'verify_email');
    if (!tokenRow || tokenRow.used_at) {
      throw Errors.validation('Invalid or already used verification token');
    }
    if (Date.parse(tokenRow.expires_at) <= nowMs()) {
      throw Errors.validation('Verification token has expired');
    }

    this.usersRepo.markEmailVerified(tokenRow.user_id);
    this.authRepo.consumeToken(tokenRow.id);
    return { verified: true };
  }

  async login(input: {
    email: string;
    password: string;
    ip: string;
    userAgent?: string;
    guestCartToken?: string;
  }): Promise<LoginResult> {
    const email = input.email.trim().toLowerCase();
    const user = this.usersRepo.findByEmail(email);

    if (!user || !user.password_hash) {
      await verifyPassword(input.password, DUMMY_SCRYPT_HASH);
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    if (user.status === 'suspended') {
      throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    if (user.locked_until && Date.parse(user.locked_until) > nowMs()) {
      throw Errors.rateLimited('Too many failed sign-in attempts. Account temporarily locked.');
    }

    const ok = await verifyPassword(input.password, user.password_hash);
    if (!ok) {
      const nextCount = user.failed_login_count + 1;
      const lockedUntil =
        nextCount >= 10 ? new Date(nowMs() + 15 * 60 * 1000).toISOString() : null;
      this.usersRepo.recordLoginFailure(user.id, nextCount, lockedUntil);
      if (lockedUntil) {
        throw Errors.rateLimited('Account locked for 15 minutes after 10 failed login attempts.');
      }
      throw Errors.unauthorized('INVALID_CREDENTIALS', 'Invalid email or password');
    }

    this.usersRepo.resetLoginFailures(user.id);
    return this.issueSession(user, input.ip, input.userAgent, input.guestCartToken);
  }

  private async issueSession(
    user: UserRecord,
    ip: string,
    userAgent?: string,
    guestCartToken?: string,
    familyId = uuidv7(),
  ): Promise<LoginResult> {
    const sessionId = uuidv7();
    const refreshToken = randomTokenHex(32);
    const expiresAt = new Date(
      nowMs() + this.config.REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000,
    ).toISOString();

    this.authRepo.createSession({
      id: sessionId,
      userId: user.id,
      familyId,
      refreshTokenHash: sha256Hex(refreshToken),
      expiresAt,
      ipHash: hashIpAddress(ip, this.config.IP_HASH_SALT),
      userAgent: userAgent ? userAgent.slice(0, 255) : null,
    });

    if (guestCartToken && this.onCartMerge) {
      this.onCartMerge(guestCartToken, user.id);
    }

    const accessToken = signAccessJwt(
      { sub: user.id, role: user.role, sid: sessionId },
      this.config.jwtPrivateKeyPem,
      this.config.JWT_ACCESS_TTL,
    );

    return {
      accessToken,
      refreshToken,
      user: toPublicUser(user),
    };
  }

  async refresh(input: {
    refreshToken: string;
    ip: string;
    userAgent?: string;
  }): Promise<LoginResult> {
    const session = this.authRepo.findSessionByRefreshHash(sha256Hex(input.refreshToken));
    if (!session) {
      throw Errors.unauthorized('INVALID_REFRESH_TOKEN', 'Refresh session not found');
    }

    if (session.revoked_at) {
      const revokedIds = this.authRepo.revokeFamily(session.family_id);
      for (const sid of revokedIds) {
        await this.redis.set(CacheKeys.blacklistSession(sid), '1', this.config.JWT_ACCESS_TTL);
      }
      throw Errors.unauthorized(
        'REFRESH_TOKEN_REUSED',
        'Refresh token reuse detected. All sessions in this family were revoked.',
      );
    }

    if (Date.parse(session.expires_at) <= nowMs()) {
      this.authRepo.revokeSession(session.id);
      throw Errors.unauthorized('REFRESH_TOKEN_EXPIRED', 'Refresh session expired');
    }

    const user = this.usersRepo.findById(session.user_id);
    if (!user) {
      throw Errors.unauthorized('USER_NOT_FOUND', 'User not found');
    }
    if (user.status === 'suspended') {
      throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
    }

    const nextResult = await this.issueSession(
      user,
      input.ip,
      input.userAgent,
      undefined,
      session.family_id,
    );
    const newSession = this.authRepo.findSessionByRefreshHash(sha256Hex(nextResult.refreshToken));
    if (newSession) {
      this.authRepo.rotateSession(session.id, newSession.id);
    }
    await this.redis.set(CacheKeys.blacklistSession(session.id), '1', this.config.JWT_ACCESS_TTL);
    return nextResult;
  }

  async logout(sessionId: string): Promise<void> {
    this.authRepo.revokeSession(sessionId);
    await this.redis.set(CacheKeys.blacklistSession(sessionId), '1', this.config.JWT_ACCESS_TTL);
  }

  async forgotPassword(rawEmail: string): Promise<{ sent: true }> {
    const email = rawEmail.trim().toLowerCase();
    const user = this.usersRepo.findByEmail(email);
    if (user && user.status === 'active') {
      const rawToken = randomTokenHex(24);
      this.authRepo.createAuthToken({
        id: uuidv7(),
        userId: user.id,
        type: 'reset_password',
        tokenHash: sha256Hex(rawToken),
        expiresAt: new Date(nowMs() + 60 * 60 * 1000).toISOString(),
      });
      await this.email.send({
        to: user.email,
        subject: 'Reset your Folio Room password',
        template: 'password_reset',
        text: `Reset password token (valid 1 hour): ${rawToken}`,
        html: `<p>Use this token to reset your Folio Room password: <code>${rawToken}</code></p>`,
      });
    }
    return { sent: true };
  }

  async resetPassword(input: { token: string; newPassword: string }): Promise<{ reset: true }> {
    const tokenRow = this.authRepo.findTokenByHash(sha256Hex(input.token), 'reset_password');
    if (!tokenRow || tokenRow.used_at) {
      throw Errors.validation('Invalid or already used password reset token');
    }
    if (Date.parse(tokenRow.expires_at) <= nowMs()) {
      throw Errors.validation('Password reset token has expired');
    }

    validatePasswordStrength(input.newPassword);

    const newHash = await hashPassword(input.newPassword, {
      memoryKiB: this.config.ARGON2_MEMORY_KIB,
      iterations: this.config.ARGON2_ITERATIONS,
    });
    this.usersRepo.updatePassword(tokenRow.user_id, newHash);
    this.authRepo.consumeToken(tokenRow.id);

    const revokedIds = this.authRepo.revokeAllUserSessions(tokenRow.user_id);
    for (const sid of revokedIds) {
      await this.redis.set(CacheKeys.blacklistSession(sid), '1', this.config.JWT_ACCESS_TTL);
    }
    return { reset: true };
  }

  async startGoogleOAuth(): Promise<{ url: string; state: string }> {
    const state = randomTokenHex(20);
    const codeVerifier = randomTokenHex(32);
    const codeChallenge = crypto
      .createHash('sha256')
      .update(codeVerifier)
      .digest('base64url');

    await this.redis.set(`oauth:google:${state}`, codeVerifier, 600);

    const params = new URLSearchParams({
      client_id: this.config.GOOGLE_CLIENT_ID,
      redirect_uri: this.config.GOOGLE_REDIRECT_URI,
      response_type: 'code',
      scope: 'openid email profile',
      state,
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
    });

    return {
      state,
      url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
    };
  }

  async completeGoogleOAuth(input: {
    code: string;
    state: string;
    ip: string;
    userAgent?: string;
    guestCartToken?: string;
  }): Promise<LoginResult> {
    const codeVerifier = await this.redis.get(`oauth:google:${input.state}`);
    if (!codeVerifier) {
      throw Errors.unauthorized('INVALID_OAUTH_STATE', 'OAuth state is invalid or expired');
    }
    await this.redis.del(`oauth:google:${input.state}`);

    const claims = await this.googleExchanger(input.code, codeVerifier, this.config);
    if (!claims.emailVerified) {
      throw Errors.forbidden('GOOGLE_EMAIL_UNVERIFIED', 'Google email must be verified');
    }

    let user =
      this.usersRepo.findByGoogleId(claims.sub) ?? this.usersRepo.findByEmail(claims.email);
    if (!user) {
      user = this.usersRepo.create({
        id: uuidv7(),
        name: claims.name || claims.email.split('@')[0] || 'Reader',
        email: claims.email,
        passwordHash: null,
        googleId: claims.sub,
        role: 'reader',
        emailVerifiedAt: new Date(nowMs()).toISOString(),
      });
    } else {
      if (user.status === 'suspended') {
        throw Errors.forbidden('ACCOUNT_SUSPENDED', 'Account has been suspended');
      }
      this.usersRepo.linkGoogleAccount(user.id, claims.sub);
      user = this.usersRepo.findById(user.id)!;
    }

    return this.issueSession(user, input.ip, input.userAgent, input.guestCartToken);
  }
}

async function defaultGoogleCodeExchanger(
  _code: string,
  _codeVerifier: string,
  _config: BackendConfig,
): Promise<GoogleUserClaims> {
  throw Errors.business(
    'OAUTH_EXCHANGE_NOT_CONFIGURED',
    'Live Google OAuth token exchange requires reachable Google endpoints or test stub',
  );
}
