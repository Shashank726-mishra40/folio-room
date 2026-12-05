-- Folio Room PostgreSQL Initial Migration
CREATE EXTENSION IF NOT EXISTS unaccent;

-- Enum types
CREATE TYPE "UserRole" AS ENUM ('reader', 'author', 'admin');
CREATE TYPE "BookCategory" AS ENUM ('Layout', 'Posters', 'Branding', 'Typography');
CREATE TYPE "BookStatus" AS ENUM ('draft', 'pending_review', 'published', 'rejected', 'archived');
CREATE TYPE "FormatType" AS ENUM ('ebook', 'paperback', 'hardcover');
CREATE TYPE "OrderStatus" AS ENUM ('pending', 'paid', 'failed', 'refunded', 'fulfilled');
CREATE TYPE "ShippingStatus" AS ENUM ('processing', 'shipped', 'delivered');
CREATE TYPE "ReviewStatus" AS ENUM ('pending', 'approved', 'rejected');

CREATE TABLE "users" (
  "id" TEXT PRIMARY KEY,
  "name" TEXT NOT NULL,
  "email" TEXT NOT NULL UNIQUE,
  "password_hash" TEXT,
  "google_id" TEXT UNIQUE,
  "role" "UserRole" NOT NULL DEFAULT 'reader',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "authors" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL UNIQUE REFERENCES "users"("id") ON DELETE CASCADE,
  "display_name" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "bio" TEXT NOT NULL,
  "avatar" TEXT,
  "payout_details_encrypted" TEXT,
  "verified" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "books" (
  "id" TEXT PRIMARY KEY,
  "author_id" TEXT NOT NULL REFERENCES "authors"("id") ON DELETE CASCADE,
  "title" TEXT NOT NULL,
  "slug" TEXT NOT NULL UNIQUE,
  "category" "BookCategory" NOT NULL,
  "year" INTEGER NOT NULL,
  "pages" INTEGER NOT NULL,
  "edition" TEXT NOT NULL DEFAULT 'Digital & Print Edition',
  "curator_score" INTEGER NOT NULL DEFAULT 48,
  "note" TEXT NOT NULL,
  "cover_id" TEXT NOT NULL,
  "cover_image" TEXT NOT NULL,
  "cover_color" TEXT NOT NULL,
  "spine_color" TEXT NOT NULL,
  "endpaper_color" TEXT NOT NULL,
  "base_tilt" INTEGER NOT NULL DEFAULT 0,
  "featured_order" INTEGER,
  "status" "BookStatus" NOT NULL DEFAULT 'draft',
  "ebook_s3_key" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "books_category_status_idx" ON "books"("category", "status");
CREATE INDEX "books_featured_order_idx" ON "books"("featured_order");
CREATE INDEX "books_fts_idx" ON "books" USING GIN (
  to_tsvector('simple', unaccent("title" || ' ' || "note"))
);

CREATE TABLE "formats" (
  "id" TEXT PRIMARY KEY,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "type" "FormatType" NOT NULL,
  "price_minor" INTEGER NOT NULL,
  "sale_price_minor" INTEGER,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "stock" INTEGER,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  UNIQUE("book_id", "type")
);

CREATE TABLE "samples" (
  "id" TEXT PRIMARY KEY,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "page_number" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "is_preview" BOOLEAN NOT NULL DEFAULT true,
  UNIQUE("book_id", "page_number")
);

CREATE TABLE "carts" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT REFERENCES "users"("id") ON DELETE CASCADE,
  "guest_token" TEXT UNIQUE,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "coupon_code" TEXT,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "cart_items" (
  "id" TEXT PRIMARY KEY,
  "cart_id" TEXT NOT NULL REFERENCES "carts"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "format_id" TEXT NOT NULL REFERENCES "formats"("id") ON DELETE CASCADE,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  UNIQUE("cart_id", "format_id")
);

CREATE TABLE "coupons" (
  "id" TEXT PRIMARY KEY,
  "code" TEXT NOT NULL UNIQUE,
  "discount_type" TEXT NOT NULL,
  "discount_value" INTEGER NOT NULL,
  "min_order_minor" INTEGER NOT NULL DEFAULT 0,
  "max_uses" INTEGER NOT NULL DEFAULT 100,
  "used_count" INTEGER NOT NULL DEFAULT 0,
  "expires_at" TIMESTAMP(3),
  "applicable_book_ids" TEXT,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "orders" (
  "id" TEXT PRIMARY KEY,
  "order_number" TEXT NOT NULL UNIQUE,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "status" "OrderStatus" NOT NULL DEFAULT 'pending',
  "subtotal_minor" INTEGER NOT NULL,
  "tax_minor" INTEGER NOT NULL,
  "cgst_minor" INTEGER NOT NULL DEFAULT 0,
  "sgst_minor" INTEGER NOT NULL DEFAULT 0,
  "igst_minor" INTEGER NOT NULL DEFAULT 0,
  "discount_minor" INTEGER NOT NULL DEFAULT 0,
  "total_minor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "coupon_code" TEXT,
  "gateway" TEXT NOT NULL,
  "gateway_order_id" TEXT,
  "gateway_payment_id" TEXT,
  "shipping_address_encrypted" TEXT,
  "shipping_state" TEXT,
  "shipping_country" TEXT NOT NULL DEFAULT 'IN',
  "shipping_status" "ShippingStatus",
  "tracking_url" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "orders_user_created_idx" ON "orders"("user_id", "created_at");

CREATE TABLE "order_items" (
  "id" TEXT PRIMARY KEY,
  "order_id" TEXT NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id"),
  "format_id" TEXT NOT NULL REFERENCES "formats"("id"),
  "format_type" "FormatType" NOT NULL,
  "unit_price_minor" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL
);

CREATE TABLE "entitlements" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "format_id" TEXT NOT NULL REFERENCES "formats"("id") ON DELETE CASCADE,
  "order_id" TEXT NOT NULL REFERENCES "orders"("id") ON DELETE CASCADE,
  "downloads_used" INTEGER NOT NULL DEFAULT 0,
  "max_downloads" INTEGER NOT NULL DEFAULT 5,
  "revoked_at" TIMESTAMP(3),
  "granted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("user_id", "book_id", "format_id", "order_id")
);

CREATE TABLE "shelves" (
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("user_id", "book_id")
);

CREATE TABLE "reviews" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "rating" INTEGER NOT NULL,
  "text" TEXT NOT NULL,
  "verified_purchase" BOOLEAN NOT NULL DEFAULT false,
  "status" "ReviewStatus" NOT NULL DEFAULT 'pending',
  "author_reply" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("user_id", "book_id")
);

CREATE TABLE "webhook_events" (
  "id" TEXT PRIMARY KEY,
  "gateway" TEXT NOT NULL,
  "event_id" TEXT NOT NULL UNIQUE,
  "payload_hash" TEXT NOT NULL,
  "processed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "payment_logs" (
  "id" TEXT PRIMARY KEY,
  "order_id" TEXT REFERENCES "orders"("id") ON DELETE SET NULL,
  "gateway" TEXT NOT NULL,
  "event" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "reference_id" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "audit_logs" (
  "id" TEXT PRIMARY KEY,
  "actor_user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "action" TEXT NOT NULL,
  "entity_type" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "details" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "platform_settings" (
  "id" TEXT PRIMARY KEY DEFAULT 'default',
  "commission_percent" INTEGER NOT NULL DEFAULT 15,
  "india_gst_percent" INTEGER NOT NULL DEFAULT 12,
  "intl_vat_percent" INTEGER NOT NULL DEFAULT 0,
  "fx_rates_json" TEXT NOT NULL DEFAULT '{"INR":1,"USD":0.012,"EUR":0.011,"GBP":0.0094}'
);

CREATE TABLE "payouts" (
  "id" TEXT PRIMARY KEY,
  "author_id" TEXT NOT NULL REFERENCES "authors"("id") ON DELETE CASCADE,
  "amount_minor" INTEGER NOT NULL,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "status" TEXT NOT NULL DEFAULT 'paid',
  "reference" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
