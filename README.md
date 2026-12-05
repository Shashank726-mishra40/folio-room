# Folio Room — Interactive 3D Design Book Marketplace & Digital Library

Folio Room is a full-stack digital library and multi-author marketplace for independent design books. It preserves the tactile 3D book-orbit hero, spring physics loop (`src/physics/bookEngine.ts`), 3D search results (`Top`, `Bottom`, `Front`, `Spine`), 360° focus turn, warm paper/dark ink themes, and reduced-motion accessibility while adding full server-authoritative commerce, sample reading, multi-author publishing, and admin operations.

---

## Architecture

- **Frontend:** React 18 + Vite + TypeScript + Tailwind CSS + CSS design tokens (`src/styles/tokens.css`).
  - Physics loop isolated in `src/physics/bookEngine.ts` (12-book rounded-rectangle orbit, cursor tilt, throw inertia, grid morph, fly-to-shelf/cart, 360° focus drag + momentum + shadow tracking).
  - Full routing (`/`, `/books/:slug`, `/authors/:slug`, `/library`, `/author`, `/admin`, `/terms`, `/privacy`, `/refunds`, `/shipping`, `/contact`).
- **Backend:** Express + TypeScript (`server/`).
  - **Integer minor currency math** (`server/domain/pricing.ts`) — prices stored in paise/cents; server recomputes subtotals, coupon discounts (`CURIOUS15`, `FOLIO200`), Indian GST (`CGST+SGST` 6%+6% intra-state Maharashtra vs `IGST` 12% inter-state), shipping, and net author payouts (85% author / 15% commission).
  - **Auth & Security:** HTTP-only signed session cookies + double-submit CSRF token (`x-csrf-token`), `bcryptjs` password hashing, Google OAuth verification (plus dev demo sign-in when unconfigured), Helmet CSP/headers, rate limiting, and audit logs.
  - **Payments:** Razorpay & Stripe order creation + HMAC webhook signature verification (`/api/webhooks/razorpay`, `/api/webhooks/stripe`) with idempotency keys (`WebhookEvent`), plus sandboxed simulated gateway completion (`POST /api/checkout/test-gateway-complete`) when live keys are omitted.
  - **Storage & Downloads:** S3-compatible AWS SigV4 presigned URLs (when configured) or short-lived HMAC signed `/api/downloads/signed?token=...` URLs with download limits (`max 5` per entitlement) and per-order watermark metadata.
  - **Email:** Resend API integration when `RESEND_API_KEY` is provided, falling back to structured transactional email log entries locally.
- **Database:** PostgreSQL Prisma schema (`prisma/schema.prisma`, `prisma/migrations/0001_init/migration.sql`) and Docker Compose (`docker-compose.yml`), paired with an identical SQLite (`better-sqlite3`) local runtime (`server/db.ts`) that auto-seeds all 12 curated design books for instant local development without requiring Docker.

---

## Quick Start (Local)

1. Configure environment variables:

```bash
cp .env.example .env
```

2. Install dependencies (if not inheriting parent workspace packages):

```bash
npm install
```

3. Build the frontend and start the full-stack server (API + built client on `http://localhost:4180`):

```bash
npm run build
npm run server
```

Or run Vite hot-reload (`http://localhost:5175`) + Express API (`http://localhost:4180`) together:

```bash
npm run dev
```

---

## PostgreSQL & Docker Setup

```bash
docker compose up -d postgres
npx prisma generate
npx prisma migrate deploy
npx tsx prisma/seed.ts
```

Or run the entire container stack:

```bash
docker compose up --build
```

---

## Demo Accounts (Password: `folioroom123`)

| Role | Email | Capabilities |
| :--- | :--- | :--- |
| Reader | `reader@folioroom.test` | Browse, read samples, buy books, download PDFs, write verified reviews |
| Author | `ines-vahl@folioroom.test` | Publish/edit books, upload sample pages & pricing, view sales charts & payouts |
| Admin | `admin@folioroom.test` | Verify authors, approve/archive books, moderate reviews, issue refunds, set GST/commission |

All 12 seeded authors (`<author-slug>@folioroom.test`) can sign in with `folioroom123`.

---

## Active Coupons

- `CURIOUS15` — 15% off orders above ₹1,000
- `FOLIO200` — ₹200 flat off orders above ₹1,200

---

## Testing Checkout & Sample Reader

1. **Sample Reader:** Click any book on the 3D orbit (or search bar), click **Read sample (pp. 1–3)** inside the focus panel, flip through all 3 pages (`←` / `→` or **Next page**), notice the personalized watermark, and use **Continue reading — Buy from ...** on page 4.
2. **Checkout Flow:** Add any eBook or physical edition to the bag, open the Cart drawer, optionally enter `CURIOUS15`, proceed to Checkout, fill shipping/email details, and click **Simulate Successful Payment (Test Mode)**. The backend verifies the simulated settlement, marks the order `paid`, snapshots prices, decrements physical stock, grants eBook entitlements, and unlocks immediate reading + signed PDF downloads under `/library`.

---

## Running Tests

```bash
npm test
```

Runs unit pricing & GST tests (`tests/pricing.test.ts`), API security & commerce integration tests (`tests/api.test.ts`), full end-to-end shopper/author/admin journey tests (`tests/e2e.test.ts`), and the Rental Library tests (`tests/rental.*.test.ts`).

---

## Rental Library Module (`RENTAL_ENABLED`)

### 1. Feature Flag & Additive Database Migration

- Set `RENTAL_ENABLED=true` in `.env` (`.env.example` includes this setting). When `RENTAL_ENABLED=false`, all rental API endpoints return `404`, no rental queries execute, and no rental tabs/buttons render in the UI.
- PostgreSQL migration [`prisma/migrations/0002_rental_module/migration.sql`](prisma/migrations/0002_rental_module/migration.sql) adds `rental_offers`, `rental_plans`, `rentals`, `rental_events`, and `rental_cart_items` without altering any existing tables.

### 2. Seller & Reader Flows

- **Author Studio (`/author` → Rentals):** Authors can toggle rentals on their published eBooks, configure 1–5 duration plans (`1–365` days, min `₹10`, enforced shortest-to-longest with non-decreasing prices and no duplicate active durations), preview reader cards, and inspect net rental payouts.
- **Reader Storefront & Library:** Rent badges appear under card prices (`Rent from ₹199 / 7d`), Focus View adds a **Rent** tab with per-day pricing and active extension previews, **Cart** carries Rental Lines separately with option to pay rentals alone or alongside books, and `/library` separates **Purchased** and **Rentals** tabs.

### 3. Test Clock & Running Expiry Tests

The backend rental module uses [`server/modules/rental/clock.ts`](server/modules/rental/clock.ts) (`setTestClock`, `advanceTestClockMs`) so UTC expiry boundaries, 24-hour warnings, extension chaining, and background expiry sweeps (`runRentalExpirySweep`) are tested deterministically without sleeping:

```bash
npx vitest run tests/rental.unit.test.ts tests/rental.integration.test.ts tests/rental.e2e.test.ts
```
