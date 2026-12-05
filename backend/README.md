# Folio Room Backend (`@folio-room/backend`)

Production-oriented, strict TypeScript REST API (`/api/v1/`) for Folio Room — marketplace, digital library, and book rentals.

## Architecture
- **Runtime**: Node.js 20+ LTS, TypeScript (`strict: true`), Express 5, Zod strict validation
- **Database**: PostgreSQL 15+ Prisma schema & SQL migrations in `src/db/schema.prisma` + `src/db/migrations/0001_init/migration.sql`, paired with an equivalent local SQLite engine (`src/db/client.ts`) for fast zero-Docker test & dev execution
- **Modules (`src/modules/*`)**: Each module enforces `routes.ts -> controller.ts -> service.ts -> repository.ts -> schema.ts -> types.ts`:
  - `auth`, `users`, `authors`, `books`, `catalog`, `samples`, `cart`, `shelf`, `coupons`, `orders`, `payments`, `entitlements`, `library`, `downloads`, `rentals`, `reviews`, `payouts`, `admin`, `legal`, `webhooks`
- **Security & Financial Guarantees**:
  - Integer paise for all currency arithmetic (`src/core/money.ts`) with half-up rounding
  - Fail-fast startup Zod config (`src/config/env.ts`) with zero hardcoded secrets
  - Automatic secret/token/card/email/URL redaction in JSON logs (`src/core/logger.ts`)
  - HMAC raw-body webhook signature verification, idempotent event deduplication (`payment_events`), amount mismatch `review_required` guard, atomic stock & coupon updates, AES-256-GCM field encryption for payout/address PII
  - Feature flags `COMMERCE_ENABLED` and `RENTAL_ENABLED` (return `404` when disabled; skip corresponding background jobs)

## Local Setup
```bash
cp .env.example .env
npm run migrate
npm run dev
```

Or with Docker Compose (PostgreSQL 16, Redis 7, MinIO):
```bash
docker compose up -d
```

## API Docs
In non-production environments:
- HTML index: `GET /api/docs`
- OpenAPI 3.1 JSON: `GET /api/docs/openapi.json`
- Health / Readiness: `GET /health`, `GET /ready`

## Testing
```bash
npm run build
npm test
```
