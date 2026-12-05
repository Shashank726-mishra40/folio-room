export interface AuthorRecord {
  id: string;
  user_id: string;
  display_name: string;
  bio: string;
  avatar_key: string | null;
  payout_details_encrypted: string | null;
  commission_bps: number | null;
  is_verified: number;
  created_at: string;
  updated_at: string;
}

export interface AuthorProfileDto {
  id: string;
  userId: string;
  displayName: string;
  bio: string;
  avatarUrl: string | null;
  payoutDetailsMasked: Record<string, string> | null;
  verified: boolean;
  commissionRateBps: number | null;
  createdAt: string;
}
