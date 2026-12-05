export interface ReviewRecord {
  id: string;
  book_id: string;
  user_id: string;
  rating: number;
  title: string;
  body: string;
  verified_purchase: number;
  status: 'approved' | 'pending' | 'hidden';
  created_at: string;
  updated_at: string;
}

export interface BookReviewsSummary {
  ratingAvg: number;
  reviewCount: number;
  items: Array<{
    id: string;
    userId: string;
    authorName: string;
    rating: number;
    title: string;
    body: string;
    verifiedPurchase: boolean;
    createdAt: string;
  }>;
}
