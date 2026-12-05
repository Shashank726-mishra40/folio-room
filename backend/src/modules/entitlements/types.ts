export interface EntitlementRecord {
  id: string;
  user_id: string;
  book_id: string;
  book_format_id: string;
  order_item_id: string;
  download_count: number;
  download_limit: number;
  granted_at: string;
  revoked_at: string | null;
}
