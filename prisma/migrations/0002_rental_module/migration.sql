-- Folio Room Rental Library Module (Additive-Only Migration)
-- Adds RentalStatus, RentalEventType enums and rental_offers, rental_plans,
-- rentals, rental_events, rental_cart_items tables without modifying existing tables.

CREATE TYPE "RentalStatus" AS ENUM ('pending_payment', 'active', 'ended', 'cancelled', 'refunded');
CREATE TYPE "RentalEventType" AS ENUM ('created', 'paid', 'extended', 'expired', 'refunded', 'cancelled');

CREATE TABLE "rental_offers" (
  "id" TEXT PRIMARY KEY,
  "book_id" TEXT NOT NULL UNIQUE REFERENCES "books"("id") ON DELETE CASCADE,
  "is_enabled" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE "rental_plans" (
  "id" TEXT PRIMARY KEY,
  "offer_id" TEXT NOT NULL REFERENCES "rental_offers"("id") ON DELETE CASCADE,
  "duration_days" INTEGER NOT NULL CHECK ("duration_days" BETWEEN 1 AND 365),
  "price_paise" INTEGER NOT NULL CHECK ("price_paise" >= 1000),
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Enforce unique duration across active plans for the same rental offer
CREATE UNIQUE INDEX "idx_rental_plans_offer_duration_active"
  ON "rental_plans"("offer_id", "duration_days")
  WHERE "is_active" = true;

CREATE TABLE "rentals" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "plan_id" TEXT NOT NULL REFERENCES "rental_plans"("id"),
  "price_paise" INTEGER NOT NULL CHECK ("price_paise" >= 1000),
  "duration_days" INTEGER NOT NULL CHECK ("duration_days" BETWEEN 1 AND 365),
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "status" "RentalStatus" NOT NULL DEFAULT 'pending_payment',
  "order_id" TEXT REFERENCES "orders"("id") ON DELETE SET NULL,
  "parent_rental_id" TEXT REFERENCES "rentals"("id") ON DELETE SET NULL,
  "pending_expires_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_rentals_user_book_status" ON "rentals"("user_id", "book_id", "status");
CREATE INDEX "idx_rentals_ends_at" ON "rentals"("ends_at");

CREATE TABLE "rental_events" (
  "id" TEXT PRIMARY KEY,
  "rental_id" TEXT NOT NULL REFERENCES "rentals"("id") ON DELETE CASCADE,
  "type" "RentalEventType" NOT NULL,
  "payload" JSONB NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "idx_rental_events_rental_created" ON "rental_events"("rental_id", "created_at");

CREATE TABLE "rental_cart_items" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "book_id" TEXT NOT NULL REFERENCES "books"("id") ON DELETE CASCADE,
  "plan_id" TEXT NOT NULL REFERENCES "rental_plans"("id") ON DELETE CASCADE,
  "mode" TEXT NOT NULL DEFAULT 'rent',
  "target_rental_id" TEXT REFERENCES "rentals"("id") ON DELETE SET NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE("user_id", "book_id")
);
