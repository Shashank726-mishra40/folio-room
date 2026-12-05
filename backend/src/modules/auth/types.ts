import type { PublicUserDto } from '../users/types.js';

export interface SessionRecord {
  id: string;
  user_id: string;
  family_id: string;
  refresh_token_hash: string;
  revoked_at: string | null;
  expires_at: string;
  ip_hash: string;
  user_agent: string;
  created_at: string;
  updated_at: string;
}

export interface AuthTokenRecord {
  id: string;
  user_id: string;
  purpose: 'verify_email' | 'reset_password';
  token_hash: string;
  expires_at: string;
  used_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface LoginResult {
  accessToken: string;
  refreshToken: string;
  csrfToken?: string;
  user: PublicUserDto;
}

export interface GoogleUserClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
}
