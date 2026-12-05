-- Folio Room v1 Backend Initial PostgreSQL Migration (UUIDv7 PKs, Partial Indexes, GIN Full-Text, Append-Only Audit Trigger)
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE TYPE "UserRole" AS ENUM ('reader', 'author', 'admin');
CREATE TYPE "UserStatus" AS ENUM ('active', 'suspended');
CREATE TYPE "OAuthProvider" AS ENUM ('google');
CREATE TYPE "EmailTokenPurpose" AS ENUM ('verify', 'reset');
CREATE TYPE "BookStatus" AS ENUM ('draft', 'in_review', 'published', 'archived');
CREATE TYPE "BookFormatType" AS ENUM ('hardcover', 'paperback', 'ebook');
CREATE TYPE "BookFileKind" AS ENUM ('ebook_pdf', 'sample_pdf');
CREATE TYPE "CouponType" AS ENUM ('percent', 'flat');
CREATE TYPE "OrderStatus" AS ENUM ('pending', 'paid', 'failed', 'refunded', 'partially_refunded', 'fulfilled', 'cancelled', 'review_required');
CREATE TYPE "TaxLineKind" AS ENUM ('cgst', 'sgst', 'igst', 'vat');
CREATE TYPE "PaymentEventStatus" AS ENUM ('received', 'processed', 'failed');
CREATE TYPE "RentalStatus" AS ENUM ('pending_payment', 'active', 'ended', 'cancelled', 'refunded');
CREATE TYPE "RentalEventType" AS ENUM ('created', 'paid', 'extended', 'expired', 'refunded', 'cancelled');
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE "LedgerSourceType" AS ENUM ('order_item', 'rental', 'payout', 'refund', 'adjustment');
CREATE TYPE "PayoutStatus" AS ENUM ('requested', 'processing', 'paid', 'failed');
CREATE TYPE "LegalSlug" AS ENUM ('terms', 'privacy', 'refund', 'shipping');

CREATE TABLE "users" (
  "id" UUID PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "password_hash" TEXT,
  "email_verified_at" TIMESTAMP(3),
  "role" "UserRole" NOT NULL DEFAULT 'reader',
  "status" "UserStatus" NOT NULL DEFAULT 'active',
  "locale" TEXT NOT NULL DEFAULT 'en-IN',
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  "last_login_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "oauth_accounts" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "provider" "OAuthProvider" NOT NULL,
  "provider_user_id" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("provider", "provider_user_id")
);
CREATE INDEX "idx_oauth_accounts_user" ON "oauth_accounts"("user_id");

CREATE TABLE "sessions" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "family_id" UUID NOT NULL,
  "refresh_token_hash" TEXT NOT NULL UNIQUE,
  "user_agent" TEXT NOT NULL,
  "ip_hash" TEXT NOT NULL,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "revoked_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_sessions_user" ON "sessions"("user_id");
CREATE INDEX "idx_sessions_family" ON "sessions"("family_id");

CREATE TABLE "email_tokens" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "purpose" "EmailTokenPurpose" NOT NULL,
  "token_hash" TEXT NOT NULL UNIQUE,
  "expires_at" TIMESTAMP(3) NOT NULL,
  "used_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_email_tokens_user" ON "email_tokens"("user_id");

CREATE TABLE "authors" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "display_name" TEXT NOT NULL,
  "bio" TEXT NOT NULL,
  "avatar_key" TEXT,
  "payout_details_encrypted" TEXT,
  "is_verified" BOOLEAN NOT NULL DEFAULT false,
  "commission_bps" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "categories" (
  "id" UUID PRIMARY KEY,
  "slug" TEXT NOT NULL UNIQUE,
  "name" TEXT NOT NULL,
  "sort_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "books" (
  "id" UUID PRIMARY KEY,
  "author_id" UUID NOT NULL REFERENCES "authors"("id") ON DELETE CASCADE,
  "slug" TEXT NOT NULL UNIQUE,
  "title" TEXT NOT NULL,
  "category_id" UUID NOT NULL REFERENCES "categories"("id"),
  "year" INTEGER NOT NULL,
  "pages" INTEGER NOT NULL,
  "edition" TEXT NOT NULL,
  "curator_score" NUMERIC(2,1) NOT NULL,
  "note" TEXT NOT NULL,
  "cover_key" TEXT NOT NULL,
  "spine_colour" TEXT NOT NULL,
  "endpaper_colour" TEXT NOT NULL,
  "status" "BookStatus" NOT NULL DEFAULT 'draft',
  "published_at" TIMESTAMP(3),
  "deleted_at" TIMESTAMP(3),
  "search_vector" tsvector,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_books_author" ON "books"("author_id");
CREATE INDEX "idx_books_category" ON "books"("category_id");
CREATE INDEX "idx_books_status_published" ON "books"("status", "published_at");
CREATE INDEX "idx_books_search_vector" ON "books" USING GIN ("search_vector");

CREATE TABLE "book_formats" (
  "id" UUID PRIMARY KEY,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "type" "BookFormatType" NOT NULL,
  "price_paise" INTEGER NOT NULL CHECK ("price_paise" > 0),
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "stock" INTEGER CHECK ("stock" IS NULL OR "stock" >= 0),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("book_id", "type")
);
CREATE INDEX "idx_book_formats_book" ON "book_formats"("book_id");

CREATE TABLE "book_samples" (
  "id" UUID PRIMARY KEY,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "page_number" INTEGER NOT NULL CHECK ("page_number" BETWEEN 1 AND 3),
  "content" TEXT NOT NULL,
  "watermark_text" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("book_id", "page_number")
);
CREATE INDEX "idx_book_samples_book" ON "book_samples"("book_id");

CREATE TABLE "book_files" (
  "id" UUID PRIMARY KEY,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "kind" "BookFileKind" NOT NULL,
  "storage_key" TEXT NOT NULL,
  "sha256" TEXT NOT NULL,
  "size_bytes" INTEGER NOT NULL CHECK ("size_bytes" > 0),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_book_files_book" ON "book_files"("book_id");

CREATE TABLE "price_history" (
  "id" UUID PRIMARY KEY,
  "book_format_id" UUID NOT NULL REFERENCES "book_formats"("id") ON DELETE CASCADE,
  "old_price_paise" INTEGER NOT NULL,
  "new_price_paise" INTEGER NOT NULL,
  "changed_by" UUID NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_price_history_format" ON "price_history"("book_format_id");

CREATE TABLE "carts" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID REFERENCES "users"("id") ON DELETE CASCADE,
  "guest_token_hash" TEXT UNIQUE,
  "coupon_code" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ("user_id" IS NOT NULL OR "guest_token_hash" IS NOT NULL)
);
CREATE INDEX "idx_carts_user" ON "carts"("user_id");

CREATE TABLE "cart_items" (
  "id" UUID PRIMARY KEY,
  "cart_id" UUID NOT NULL REFERENCES "carts"("id") ON DELETE CASCADE,
  "book_format_id" UUID NOT NULL REFERENCES "book_formats"("id") ON DELETE CASCADE,
  "quantity" INTEGER NOT NULL DEFAULT 1 CHECK ("quantity" > 0),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("cart_id", "book_format_id")
);
CREATE INDEX "idx_cart_items_cart" ON "cart_items"("cart_id");
CREATE INDEX "idx_cart_items_format" ON "cart_items"("book_format_id");

CREATE TABLE "shelf_items" (
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "book_id")
);
CREATE INDEX "idx_shelf_user" ON "shelf_items"("user_id");
CREATE INDEX "idx_shelf_book" ON "shelf_items"("book_id");

CREATE TABLE "coupons" (
  "id" UUID PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "type" "CouponType" NOT NULL,
  "value" INTEGER NOT NULL,
  "min_order_paise" INTEGER NOT NULL DEFAULT 0,
  "max_uses" INTEGER NOT NULL DEFAULT 100,
  "uses_count" INTEGER NOT NULL DEFAULT 0,
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "applicable_book_ids" JSONB,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "orders" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "number" TEXT NOT NULL UNIQUE,
  "status" "OrderStatus" NOT NULL DEFAULT 'pending',
  "subtotal_paise" INTEGER NOT NULL,
  "discount_paise" INTEGER NOT NULL DEFAULT 0,
  "tax_paise" INTEGER NOT NULL DEFAULT 0,
  "total_paise" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "coupon_code" TEXT,
  "gateway" TEXT NOT NULL,
  "gateway_order_id" TEXT NOT NULL UNIQUE,
  "gateway_payment_id" TEXT UNIQUE,
  "shipping_address" TEXT,
  "shipping_status" TEXT,
  "tracking_number" TEXT,
  "paid_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_orders_user_created" ON "orders"("user_id", "created_at");

CREATE TABLE "order_items" (
  "id" UUID PRIMARY KEY,
  "order_id" UUID NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "book_id" UUID NOT NULL REFERENCES "books"("id"),
  "book_format_id" UUID REFERENCES "book_formats"("id"),
  "title_snapshot" TEXT NOT NULL,
  "unit_price_paise" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "line_tax_paise" INTEGER NOT NULL,
  "line_total_paise" INTEGER NOT NULL,
  "commission_paise" INTEGER NOT NULL,
  "author_net_paise" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_order_items_order" ON "order_items"("order_id");
CREATE INDEX "idx_order_items_book" ON "order_items"("book_id");
CREATE INDEX "idx_order_items_format" ON "order_items"("book_format_id");

CREATE TABLE "tax_lines" (
  "id" UUID PRIMARY KEY,
  "order_id" UUID NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "kind" "TaxLineKind" NOT NULL,
  "rate_bps" INTEGER NOT NULL,
  "amount_paise" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_tax_lines_order" ON "tax_lines"("order_id");

CREATE TABLE "payment_events" (
  "id" UUID PRIMARY KEY,
  "gateway" TEXT NOT NULL,
  "event_id" TEXT NOT NULL UNIQUE,
  "type" TEXT NOT NULL,
  "order_id" UUID REFERENCES "orders"("id") ON DELETE SET NULL,
  "payload_hash" TEXT NOT NULL,
  "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "processed_at" TIMESTAMP(3),
  "status" "PaymentEventStatus" NOT NULL DEFAULT 'received',
  "retry_count" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_payment_events_order" ON "payment_events"("order_id");
CREATE INDEX "idx_payment_events_event_id" ON "payment_events"("event_id");

CREATE TABLE "entitlements" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "book_format_id" UUID NOT NULL REFERENCES "book_formats"("id") ON DELETE CASCADE,
  "order_item_id" UUID NOT NULL REFERENCES "order_items"("id") ON DELETE CASCADE,
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revoked_at" TIMESTAMP(3),
  "download_count" INTEGER NOT NULL DEFAULT 0,
  "download_limit" INTEGER NOT NULL DEFAULT 5,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "idx_entitlements_active_unique" ON "entitlements"("user_id", "book_format_id") WHERE "revoked_at" IS NULL;
CREATE INDEX "idx_entitlements_user" ON "entitlements"("user_id");
CREATE INDEX "idx_entitlements_book" ON "entitlements"("book_id");
CREATE INDEX "idx_entitlements_format" ON "entitlements"("book_format_id");
CREATE INDEX "idx_entitlements_order_item" ON "entitlements"("order_item_id");

CREATE TABLE "rental_offers" (
  "id" UUID PRIMARY KEY,
  "book_id" UUID NOT NULL UNIQUE REFERENCES "books"("id") ON DELETE CASCADE,
  "is_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "rental_plans" (
  "id" UUID PRIMARY KEY,
  "offer_id" UUID NOT NULL REFERENCES "rental_offers"("id") ON DELETE CASCADE,
  "duration_days" INTEGER NOT NULL CHECK ("duration_days" BETWEEN 1 AND 365),
  "price_paise" INTEGER NOT NULL CHECK ("price_paise" >= 1000),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "idx_rental_plans_active_unique" ON "rental_plans"("offer_id", "duration_days") WHERE "is_active" = true;
CREATE INDEX "idx_rental_plans_offer" ON "rental_plans"("offer_id");

CREATE TABLE "rentals" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "plan_id" UUID NOT NULL REFERENCES "rental_plans"("id"),
  "chain_id" UUID NOT NULL,
  "price_paise" INTEGER NOT NULL,
  "duration_days" INTEGER NOT NULL CHECK ("duration_days" BETWEEN 1 AND 365),
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "status" "RentalStatus" NOT NULL DEFAULT 'pending_payment',
  "order_item_id" UUID REFERENCES "order_items"("id") ON DELETE SET NULL,
  "reminder_sent" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_rentals_user_book_status" ON "rentals"("user_id", "book_id", "status");
CREATE INDEX "idx_rentals_ends_at" ON "rentals"("ends_at");
CREATE INDEX "idx_rentals_plan" ON "rentals"("plan_id");
CREATE INDEX "idx_rentals_order_item" ON "rentals"("order_item_id");

CREATE TABLE "rental_events" (
  "id" UUID PRIMARY KEY,
  "rental_id" UUID NOT NULL REFERENCES "rentals"("id") ON DELETE CASCADE,
  "type" "RentalEventType" NOT NULL,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_rental_events_rental" ON "rental_events"("rental_id");

CREATE TABLE "reviews" (
  "id" UUID PRIMARY KEY,
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" UUID NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "rating" INTEGER NOT NULL CHECK ("rating" BETWEEN 1 AND 5),
  "body" TEXT NOT NULL,
  "author_reply" TEXT,
  "verified_purchase" BOOLEAN NOT NULL DEFAULT false,
  "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("user_id", "book_id")
);
CREATE INDEX "idx_reviews_book" ON "reviews"("book_id");

CREATE TABLE "payout_ledger" (
  "id" UUID PRIMARY KEY,
  "author_id" UUID NOT NULL REFERENCES "authors"("id") ON DELETE CASCADE,
  "source_type" "LedgerSourceType" NOT NULL,
  "source_id" UUID NOT NULL,
  "amount_paise" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_payout_ledger_author" ON "payout_ledger"("author_id");

CREATE TABLE "payouts" (
  "id" UUID PRIMARY KEY,
  "author_id" UUID NOT NULL REFERENCES "authors"("id") ON DELETE CASCADE,
  "amount_paise" INTEGER NOT NULL CHECK ("amount_paise" > 0),
  "status" "PayoutStatus" NOT NULL DEFAULT 'requested',
  "reference" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_payouts_author" ON "payouts"("author_id");

CREATE TABLE "settings" (
  "key" TEXT PRIMARY KEY,
  "value" JSONB NOT NULL,
  "updated_by" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "audit_logs" (
  "id" UUID PRIMARY KEY,
  "actor_id" UUID NOT NULL,
  "action" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "before" JSONB,
  "after" JSONB,
  "ip_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "idx_audit_logs_actor" ON "audit_logs"("actor_id");
CREATE INDEX "idx_audit_logs_entity" ON "audit_logs"("entity_type", "entity_id");

-- Enforce append-only semantics on audit_logs
CREATE OR REPLACE FUNCTION forbid_audit_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER audit_logs_append_only
BEFORE UPDATE OR DELETE ON "audit_logs"
FOR EACH ROW EXECUTE FUNCTION forbid_audit_mutation();

CREATE TABLE "legal_documents" (
  "id" UUID PRIMARY KEY,
  "slug" "LegalSlug" NOT NULL,
  "version" INTEGER NOT NULL,
  "body_markdown" TEXT NOT NULL,
  "published_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("slug", "version")
);
