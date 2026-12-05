import Database from 'better-sqlite3';

export type DbConnection = Database.Database;

export function createDbConnection(filename = ':memory:'): DbConnection {
  const db = new Database(filename);
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  // Register PostgreSQL-compatible unaccent(str) helper for full-text search parity
  db.function('unaccent', (val: unknown) => {
    if (val === null || val === undefined) return '';
    return String(val)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '');
  });

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT,
      email_verified_at TEXT,
      role TEXT NOT NULL DEFAULT 'reader',
      status TEXT NOT NULL DEFAULT 'active',
      locale TEXT NOT NULL DEFAULT 'en-IN',
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
      last_login_at TEXT,
      failed_login_count INTEGER NOT NULL DEFAULT 0,
      locked_until TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS oauth_accounts (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      provider TEXT NOT NULL,
      provider_user_id TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(provider, provider_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_oauth_accounts_user ON oauth_accounts(user_id);

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      family_id TEXT NOT NULL,
      refresh_token_hash TEXT NOT NULL UNIQUE,
      user_agent TEXT NOT NULL,
      ip_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
    CREATE INDEX IF NOT EXISTS idx_sessions_family ON sessions(family_id);

    CREATE TABLE IF NOT EXISTS email_tokens (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      purpose TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      expires_at TEXT NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_email_tokens_user ON email_tokens(user_id);

    CREATE TABLE IF NOT EXISTS authors (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
      display_name TEXT NOT NULL,
      bio TEXT NOT NULL,
      avatar_key TEXT,
      payout_details_encrypted TEXT,
      is_verified INTEGER NOT NULL DEFAULT 0,
      commission_bps INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS categories (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS books (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      category_id TEXT NOT NULL REFERENCES categories(id),
      year INTEGER NOT NULL,
      pages INTEGER NOT NULL,
      edition TEXT NOT NULL,
      curator_score TEXT NOT NULL,
      note TEXT NOT NULL,
      cover_key TEXT NOT NULL,
      spine_colour TEXT NOT NULL,
      endpaper_colour TEXT NOT NULL,
      accent_colour TEXT,
      status TEXT NOT NULL DEFAULT 'draft',
      rejection_reason TEXT,
      published_at TEXT,
      deleted_at TEXT,
      search_vector TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_books_author ON books(author_id);
    CREATE INDEX IF NOT EXISTS idx_books_category ON books(category_id);
    CREATE INDEX IF NOT EXISTS idx_books_status_published ON books(status, published_at);

    CREATE TABLE IF NOT EXISTS book_formats (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      price_paise INTEGER NOT NULL CHECK (price_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR',
      stock INTEGER CHECK (stock IS NULL OR stock >= 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(book_id, type)
    );
    CREATE INDEX IF NOT EXISTS idx_book_formats_book ON book_formats(book_id);

    CREATE TABLE IF NOT EXISTS book_samples (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      page_number INTEGER NOT NULL CHECK (page_number BETWEEN 1 AND 3),
      content TEXT NOT NULL,
      watermark_text TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(book_id, page_number)
    );
    CREATE INDEX IF NOT EXISTS idx_book_samples_book ON book_samples(book_id);

    CREATE TABLE IF NOT EXISTS book_files (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      storage_key TEXT NOT NULL,
      mime_type TEXT NOT NULL DEFAULT 'application/pdf',
      sha256 TEXT NOT NULL,
      size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
      uploaded_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(book_id, kind)
    );
    CREATE INDEX IF NOT EXISTS idx_book_files_book ON book_files(book_id);

    CREATE TABLE IF NOT EXISTS price_history (
      id TEXT PRIMARY KEY,
      book_format_id TEXT NOT NULL REFERENCES book_formats(id) ON DELETE CASCADE,
      old_price_paise INTEGER NOT NULL,
      new_price_paise INTEGER NOT NULL,
      changed_by TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_price_history_format ON price_history(book_format_id);

    CREATE TABLE IF NOT EXISTS carts (
      id TEXT PRIMARY KEY,
      user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
      guest_token_hash TEXT UNIQUE,
      coupon_code TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      CHECK (user_id IS NOT NULL OR guest_token_hash IS NOT NULL)
    );
    CREATE INDEX IF NOT EXISTS idx_carts_user ON carts(user_id);

    CREATE TABLE IF NOT EXISTS cart_items (
      id TEXT PRIMARY KEY,
      cart_id TEXT NOT NULL REFERENCES carts(id) ON DELETE CASCADE,
      book_id TEXT REFERENCES books(id) ON DELETE CASCADE,
      book_format_id TEXT REFERENCES book_formats(id) ON DELETE CASCADE,
      rental_plan_id TEXT REFERENCES rental_plans(id) ON DELETE CASCADE,
      quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity > 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_cart_items_cart ON cart_items(cart_id);
    CREATE INDEX IF NOT EXISTS idx_cart_items_format ON cart_items(book_format_id);

    CREATE TABLE IF NOT EXISTS shelf_items (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      preferred_format_id TEXT REFERENCES book_formats(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      PRIMARY KEY (user_id, book_id)
    );
    CREATE INDEX IF NOT EXISTS idx_shelf_user ON shelf_items(user_id);
    CREATE INDEX IF NOT EXISTS idx_shelf_book ON shelf_items(book_id);

    CREATE TABLE IF NOT EXISTS coupons (
      id TEXT PRIMARY KEY,
      code TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      value INTEGER NOT NULL,
      applies_to_rentals INTEGER NOT NULL DEFAULT 0,
      min_order_paise INTEGER NOT NULL DEFAULT 0,
      max_discount_paise INTEGER,
      max_uses INTEGER NOT NULL DEFAULT 100,
      uses_count INTEGER NOT NULL DEFAULT 0,
      starts_at TEXT,
      ends_at TEXT,
      applicable_book_ids TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS orders (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      number TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL DEFAULT 'pending',
      subtotal_paise INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      tax_paise INTEGER NOT NULL DEFAULT 0,
      total_paise INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      coupon_code TEXT,
      gateway TEXT NOT NULL,
      gateway_order_id TEXT UNIQUE,
      gateway_payment_id TEXT UNIQUE,
      idempotency_key TEXT,
      shipping_address TEXT,
      shipping_state TEXT,
      shipping_country TEXT NOT NULL DEFAULT 'IN',
      shipping_status TEXT,
      tracking_number TEXT,
      carrier TEXT,
      shipped_at TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_orders_user_created ON orders(user_id, created_at);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_user_idemp ON orders(user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

    CREATE TABLE IF NOT EXISTS order_items (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id),
      author_id TEXT REFERENCES authors(id),
      book_format_id TEXT REFERENCES book_formats(id),
      rental_plan_id TEXT REFERENCES rental_plans(id),
      item_kind TEXT NOT NULL DEFAULT 'purchase',
      title_snapshot TEXT NOT NULL,
      unit_price_paise INTEGER NOT NULL,
      discount_paise INTEGER NOT NULL DEFAULT 0,
      quantity INTEGER NOT NULL,
      line_tax_paise INTEGER NOT NULL,
      line_total_paise INTEGER NOT NULL,
      commission_paise INTEGER NOT NULL,
      author_net_paise INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_book ON order_items(book_id);
    CREATE INDEX IF NOT EXISTS idx_order_items_format ON order_items(book_format_id);

    CREATE TABLE IF NOT EXISTS tax_lines (
      id TEXT PRIMARY KEY,
      order_id TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      rate_bps INTEGER NOT NULL,
      amount_paise INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_tax_lines_order ON tax_lines(order_id);

    CREATE TABLE IF NOT EXISTS payment_events (
      id TEXT PRIMARY KEY,
      gateway TEXT NOT NULL,
      event_id TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      order_id TEXT REFERENCES orders(id) ON DELETE SET NULL,
      payload_hash TEXT NOT NULL,
      raw_payload TEXT,
      received_at TEXT NOT NULL,
      processed_at TEXT,
      status TEXT NOT NULL DEFAULT 'received',
      error_message TEXT,
      retry_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payment_events_order ON payment_events(order_id);
    CREATE INDEX IF NOT EXISTS idx_payment_events_event_id ON payment_events(event_id);

    CREATE TABLE IF NOT EXISTS entitlements (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      book_format_id TEXT NOT NULL REFERENCES book_formats(id) ON DELETE CASCADE,
      order_item_id TEXT NOT NULL REFERENCES order_items(id) ON DELETE CASCADE,
      granted_at TEXT NOT NULL,
      revoked_at TEXT,
      download_count INTEGER NOT NULL DEFAULT 0,
      download_limit INTEGER NOT NULL DEFAULT 5,
      watermarked_key TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_entitlements_active_unique
      ON entitlements(user_id, book_format_id) WHERE revoked_at IS NULL;
    CREATE INDEX IF NOT EXISTS idx_entitlements_user ON entitlements(user_id);
    CREATE INDEX IF NOT EXISTS idx_entitlements_book ON entitlements(book_id);

    CREATE TABLE IF NOT EXISTS rental_offers (
      id TEXT PRIMARY KEY,
      book_id TEXT NOT NULL UNIQUE REFERENCES books(id) ON DELETE CASCADE,
      is_enabled INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS rental_plans (
      id TEXT PRIMARY KEY,
      offer_id TEXT NOT NULL REFERENCES rental_offers(id) ON DELETE CASCADE,
      duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 365),
      price_paise INTEGER NOT NULL CHECK (price_paise >= 100),
      currency TEXT NOT NULL DEFAULT 'INR',
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_rental_plans_active_unique
      ON rental_plans(offer_id, duration_days) WHERE is_active = 1;
    CREATE INDEX IF NOT EXISTS idx_rental_plans_offer ON rental_plans(offer_id);

    CREATE TABLE IF NOT EXISTS rentals (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      plan_id TEXT NOT NULL REFERENCES rental_plans(id),
      chain_id TEXT NOT NULL,
      price_paise INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'INR',
      duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 365),
      starts_at TEXT,
      ends_at TEXT,
      status TEXT NOT NULL DEFAULT 'pending_payment',
      order_id TEXT REFERENCES orders(id) ON DELETE CASCADE,
      order_item_id TEXT REFERENCES order_items(id) ON DELETE SET NULL,
      reminder_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rentals_user_book_status ON rentals(user_id, book_id, status);
    CREATE INDEX IF NOT EXISTS idx_rentals_ends_at ON rentals(ends_at);
    CREATE INDEX IF NOT EXISTS idx_rentals_order_item ON rentals(order_item_id);

    CREATE TABLE IF NOT EXISTS rental_events (
      id TEXT PRIMARY KEY,
      rental_id TEXT NOT NULL REFERENCES rentals(id) ON DELETE CASCADE,
      type TEXT NOT NULL,
      payload TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_rental_events_rental ON rental_events(rental_id);

    CREATE TABLE IF NOT EXISTS reviews (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      book_id TEXT NOT NULL REFERENCES books(id) ON DELETE CASCADE,
      rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
      title TEXT NOT NULL DEFAULT '',
      body TEXT NOT NULL,
      author_reply TEXT,
      verified_purchase INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(user_id, book_id)
    );
    CREATE INDEX IF NOT EXISTS idx_reviews_book ON reviews(book_id);

    CREATE TABLE IF NOT EXISTS payout_ledger (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
      source_type TEXT NOT NULL,
      source_id TEXT NOT NULL,
      amount_paise INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payout_ledger_author ON payout_ledger(author_id);

    CREATE TABLE IF NOT EXISTS payouts (
      id TEXT PRIMARY KEY,
      author_id TEXT NOT NULL REFERENCES authors(id) ON DELETE CASCADE,
      amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR',
      status TEXT NOT NULL DEFAULT 'requested',
      reference TEXT,
      paid_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_payouts_author ON payouts(author_id);

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      actor_id TEXT NOT NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      before TEXT,
      after TEXT,
      ip_hash TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON audit_logs(actor_id);
    CREATE INDEX IF NOT EXISTS idx_audit_logs_entity ON audit_logs(entity_type, entity_id);

    CREATE TRIGGER IF NOT EXISTS audit_logs_no_update
    BEFORE UPDATE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;

    CREATE TRIGGER IF NOT EXISTS audit_logs_no_delete
    BEFORE DELETE ON audit_logs
    BEGIN
      SELECT RAISE(ABORT, 'audit_logs is append-only');
    END;

    CREATE TABLE IF NOT EXISTS legal_documents (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL,
      version INTEGER NOT NULL,
      body_markdown TEXT NOT NULL,
      published_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(slug, version)
    );
  `);

  return db;
}
