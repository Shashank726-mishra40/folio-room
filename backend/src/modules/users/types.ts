export interface UserRecord {
  id: string;
  name: string;
  email: string;
  password_hash: string | null;
  google_id: string | null;
  role: 'reader' | 'author' | 'admin';
  status: 'active' | 'suspended';
  email_verified_at: string | null;
  failed_login_count: number;
  locked_until: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublicUserDto {
  id: string;
  name: string;
  email: string;
  role: 'reader' | 'author' | 'admin';
  status: 'active' | 'suspended';
  emailVerified: boolean;
  createdAt: string;
}
