import { BackendConfig, loadConfig } from '../config/env.js';
import { sha256Hex } from '../core/crypto.js';
import { uuidv7 } from '../core/ids.js';
import { hashPassword } from '../core/password.js';
import { nowIso } from '../core/time.js';
import { createDbConnection, DbConnection } from './client.js';

const TWELVE_BOOKS = [
  {
    slug: 'grid-ines-vahl',
    title: 'GRID',
    authorName: 'Ines Vahl',
    authorEmail: 'ines-vahl@folioroom.test',
    authorBio: 'Editorial architect and Swiss railway timetable typographer based in Basel.',
    categorySlug: 'layout',
    year: 2023,
    pages: 248,
    score: '4.9',
    note: 'The modular grid explained without dogma: 60 real layouts rebuilt column by column, from timetables to museum walls.',
    coverKey: 'covers/grid.webp',
    spineColour: '#cfccc4',
    endpaperColour: '#1a1a1a',
    prices: { ebook: 149900, paperback: 219900, hardcover: 299900 },
    stock: { paperback: 24, hardcover: 14 },
    rentalPlans: [
      { days: 7, paise: 19900 },
      { days: 30, paise: 49900 }
    ]
  },
  {
    slug: 'loud-marco-teller',
    title: 'LOUD',
    authorName: 'Marco Teller',
    authorEmail: 'marco-teller@folioroom.test',
    authorBio: 'Poster maker and studio director working between Milan and Rotterdam.',
    categorySlug: 'posters',
    year: 2024,
    pages: 192,
    score: '4.7',
    note: 'Posters that refuse to whisper. A field guide to scale, contrast and the courage to crop.',
    coverKey: 'covers/loud.webp',
    spineColour: '#c9520f',
    endpaperColour: '#141414',
    prices: { ebook: 129900, paperback: 189900, hardcover: 259900 },
    stock: { paperback: 18, hardcover: 10 },
    rentalPlans: [
      { days: 7, paise: 14900 },
      { days: 30, paise: 39900 }
    ]
  },
  {
    slug: 'rules-of-marks-juno-okafor',
    title: 'Rules of Marks',
    authorName: 'Juno Okafor',
    authorEmail: 'juno-okafor@folioroom.test',
    authorBio: 'Brand identity director specializing in geometric symbols and civic signage.',
    categorySlug: 'branding',
    year: 2024,
    pages: 212,
    score: '4.8',
    note: 'How a circle becomes a company. Logos, symbols and the quiet grammar that makes a mark feel inevitable.',
    coverKey: 'covers/rules-of-marks.webp',
    spineColour: '#1f4fd6',
    endpaperColour: '#f26b1d',
    prices: { ebook: 139900, paperback: 209900, hardcover: 279900 },
    stock: { paperback: 16, hardcover: 8 }
  },
  {
    slug: 'shaping-identity-elena-marsh',
    title: 'Shaping Identity',
    authorName: 'Elena Marsh',
    authorEmail: 'elena-marsh@folioroom.test',
    authorBio: 'Partner at Fieldwork Identity London researching cultural institutions.',
    categorySlug: 'branding',
    year: 2022,
    pages: 304,
    score: '4.9',
    note: 'Identity systems as places people want to belong to — with case files from twelve studios.',
    coverKey: 'covers/shaping-identity.webp',
    spineColour: '#163629',
    endpaperColour: '#efe6d4',
    prices: { ebook: 169900, paperback: 239900, hardcover: 319900 },
    stock: { paperback: 12, hardcover: 9 }
  },
  {
    slug: 'make-it-matter-theo-brandt',
    title: 'Make it Matter',
    authorName: 'Theo Brandt',
    authorEmail: 'theo-brandt@folioroom.test',
    authorBio: 'Wayfinding designer and public-realm typographer.',
    categorySlug: 'typography',
    year: 2025,
    pages: 176,
    score: '4.6',
    note: 'Short essays on type that does a job: signage, protest, packaging and the kindness of legibility.',
    coverKey: 'covers/make-it-matter.webp',
    spineColour: '#a995d8',
    endpaperColour: '#f7d23e',
    prices: { ebook: 119900, paperback: 169900, hardcover: 229900 },
    stock: { paperback: 20, hardcover: 11 }
  },
  {
    slug: 'type-weather-ada-kowal',
    title: 'Type Weather',
    authorName: 'Ada Kowal',
    authorEmail: 'ada-kowal@folioroom.test',
    authorBio: 'Independent type designer and historian of neo-grotesque letterforms.',
    categorySlug: 'typography',
    year: 2024,
    pages: 228,
    score: '4.8',
    note: 'Why some letters feel cold and others warm. A mood atlas of 400 typefaces, sorted by climate.',
    coverKey: 'covers/type-weather.webp',
    spineColour: '#153ba3',
    endpaperColour: '#f4f1ea',
    prices: { ebook: 149900, paperback: 219900, hardcover: 289900 },
    stock: { paperback: 15, hardcover: 7 }
  },
  {
    slug: 'small-ideas-big-change-hana-sato',
    title: 'Small Ideas, Big Change',
    authorName: 'Hana Sato',
    authorEmail: 'hana-sato@folioroom.test',
    authorBio: 'Civic designer researching urban posters and micro-interventions in Tokyo.',
    categorySlug: 'posters',
    year: 2023,
    pages: 164,
    score: '4.7',
    note: 'How tiny typographic and spatial shifts reshape civic behavior.',
    coverKey: 'covers/small-ideas.webp',
    spineColour: '#c7a400',
    endpaperColour: '#141414',
    prices: { ebook: 99900, paperback: 149900, hardcover: 199900 },
    stock: { paperback: 3, hardcover: 0 } // Low stock & out-of-stock test fixtures
  },
  {
    slug: 'letters-in-motion-sol-ribeiro',
    title: 'Letters in Motion',
    authorName: 'Sol Ribeiro',
    authorEmail: 'sol-ribeiro@folioroom.test',
    authorBio: 'Motion typographer exploring kinetic variable fonts.',
    categorySlug: 'typography',
    year: 2025,
    pages: 240,
    score: '4.8',
    note: 'Timing curves, variable axes, and optical rhythm for screen-first lettering.',
    coverKey: 'covers/letters-in-motion.webp',
    spineColour: '#b4300a',
    endpaperColour: '#f4f1ea',
    prices: { ebook: 159900, paperback: 229900, hardcover: 299900 },
    stock: { paperback: 14, hardcover: 6 }
  },
  {
    slug: 'brand-that-lasts-clara-lin',
    title: 'Brand That Lasts',
    authorName: 'Clara Lin',
    authorEmail: 'clara-lin@folioroom.test',
    authorBio: 'Design strategist advising hardware and cultural brands.',
    categorySlug: 'branding',
    year: 2024,
    pages: 272,
    score: '4.8',
    note: 'Durability over seasonal novelty in identity architecture.',
    coverKey: 'covers/brand-that-lasts.webp',
    spineColour: '#2d3138',
    endpaperColour: '#ebe4d3',
    prices: { ebook: 139900, paperback: 199900, hardcover: 269900 },
    stock: { paperback: 19, hardcover: 8 }
  },
  {
    slug: 'signal-and-noise-rafi-solis',
    title: 'Signal & Noise',
    authorName: 'Rafi Solis',
    authorEmail: 'rafi-solis@folioroom.test',
    authorBio: 'Editorial director working on print newspapers and dense data magazines.',
    categorySlug: 'layout',
    year: 2023,
    pages: 256,
    score: '4.9',
    note: 'Hierarchy, pacing, and contrast for high-density editorial layouts.',
    coverKey: 'covers/signal-and-noise.webp',
    spineColour: '#16462e',
    endpaperColour: '#f4f1ea',
    prices: { ebook: 139900, paperback: 209900, hardcover: 279900 },
    stock: { paperback: 11, hardcover: 5 }
  },
  {
    slug: 'colour-is-a-verb-noor-kader',
    title: 'Colour Is a Verb',
    authorName: 'Noor Kader',
    authorEmail: 'noor-kader@folioroom.test',
    authorBio: 'Printmaker & colour theorist researching uncoated ink interactions.',
    categorySlug: 'posters',
    year: 2024,
    pages: 208,
    score: '4.8',
    note: 'Spot inks, overprint traps, and chromatic tension on uncoated stocks.',
    coverKey: 'covers/colour-is-a-verb.webp',
    spineColour: '#d98c00',
    endpaperColour: '#141414',
    prices: { ebook: 149900, paperback: 219900, hardcover: 289900 },
    stock: { paperback: 13, hardcover: 6 }
  },
  {
    slug: 'the-honest-page-bram-vermeer',
    title: 'The Honest Page',
    authorName: 'Bram Vermeer',
    authorEmail: 'bram-vermeer@folioroom.test',
    authorBio: 'Book architect & master binder based in Antwerp.',
    categorySlug: 'layout',
    year: 2022,
    pages: 320,
    score: '4.9',
    note: 'Grain direction, sewn signatures, and classic renaissance page proportions.',
    coverKey: 'covers/the-honest-page.webp',
    spineColour: '#7c2b1e',
    endpaperColour: '#efe6d4',
    prices: { ebook: 189900, paperback: 269900, hardcover: 349900 },
    stock: { paperback: 10, hardcover: 4 }
  }
];

export async function seedDatabase(
  db: DbConnection,
  config: BackendConfig,
  options: { adminPassword?: string; userPassword?: string } = {}
): Promise<{
  adminId: string;
  readerId: string;
  bookIds: Record<string, string>;
  authorIds: Record<string, string>;
}> {
  const ts = nowIso();
  const hashCfg = { memoryKiB: config.ARGON2_MEMORY_KIB, iterations: config.ARGON2_ITERATIONS };
  const adminHash = await hashPassword(options.adminPassword || 'FolioAdminPass!2026', hashCfg);
  const userHash = await hashPassword(options.userPassword || 'FolioReaderPass!2026', hashCfg);

  const adminId = uuidv7();
  const readerId = uuidv7();
  const bookIds: Record<string, string> = {};
  const authorIds: Record<string, string> = {};

  db.transaction(() => {
    // Settings
    const upsertSetting = db.prepare(
      `INSERT INTO settings (key, value, created_at, updated_at) VALUES (?, ?, ?, ?)
       ON CONFLICT(key) DO NOTHING`
    );
    upsertSetting.run('commission_bps', JSON.stringify(config.DEFAULT_COMMISSION_BPS), ts, ts);
    upsertSetting.run('india_gst_bps', JSON.stringify(1200), ts, ts);
    upsertSetting.run('intl_vat_bps', JSON.stringify(0), ts, ts);
    upsertSetting.run(
      'feature_flags',
      JSON.stringify({ commerceEnabled: config.COMMERCE_ENABLED, rentalEnabled: config.RENTAL_ENABLED }),
      ts,
      ts
    );

    // Users: Admin & verified demo Reader
    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, email_verified_at, role, status, locale, timezone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'admin', 'active', 'en-IN', ?, ?, ?)`
    ).run(adminId, 'Chief Curator', 'admin@folioroom.test', adminHash, ts, config.DEFAULT_TIMEZONE, ts, ts);

    db.prepare(
      `INSERT INTO users (id, name, email, password_hash, email_verified_at, role, status, locale, timezone, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'reader', 'active', 'en-IN', ?, ?, ?)`
    ).run(readerId, 'Aarav Mehta', 'reader@folioroom.test', userHash, ts, config.DEFAULT_TIMEZONE, ts, ts);

    // Categories
    const categories = [
      { slug: 'layout', name: 'Layout', sort: 1 },
      { slug: 'posters', name: 'Posters', sort: 2 },
      { slug: 'branding', name: 'Branding', sort: 3 },
      { slug: 'typography', name: 'Typography', sort: 4 }
    ];
    const catMap = new Map<string, string>();
    for (const c of categories) {
      const cid = uuidv7();
      catMap.set(c.slug, cid);
      db.prepare(
        `INSERT INTO categories (id, slug, name, sort_order, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)`
      ).run(cid, c.slug, c.name, c.sort, ts, ts);
    }

    // Legal documents
    for (const slug of ['terms', 'privacy', 'refund', 'shipping'] as const) {
      db.prepare(
        `INSERT INTO legal_documents (id, slug, version, body_markdown, published_at, created_at, updated_at)
         VALUES (?, ?, 1, ?, ?, ?, ?)`
      ).run(
        uuidv7(),
        slug,
        `# Folio Room ${slug.toUpperCase()}\n\nGoverned by Indian GST compliance and personal license rules.`,
        ts,
        ts,
        ts
      );
    }

    // Active coupons
    db.prepare(
      `INSERT INTO coupons (id, code, type, value, min_order_paise, max_uses, uses_count, is_active, created_at, updated_at)
       VALUES (?, 'CURIOUS15', 'percent', 1500, 100000, 500, 0, 1, ?, ?)`
    ).run(uuidv7(), ts, ts);
    db.prepare(
      `INSERT INTO coupons (id, code, type, value, min_order_paise, max_uses, uses_count, is_active, created_at, updated_at)
       VALUES (?, 'FLAT200', 'flat', 20000, 120000, 200, 0, 1, ?, ?)`
    ).run(uuidv7(), ts, ts);

    // 12 Books + Authors + Formats + Samples + Files + Rental Offers
    for (const b of TWELVE_BOOKS) {
      const userId = uuidv7();
      const authorId = uuidv7();
      const bookId = uuidv7();
      const categoryId = catMap.get(b.categorySlug)!;

      bookIds[b.slug] = bookId;
      authorIds[b.authorEmail] = authorId;

      db.prepare(
        `INSERT INTO users (id, name, email, password_hash, email_verified_at, role, status, locale, timezone, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'author', 'active', 'en-IN', ?, ?, ?)`
      ).run(userId, b.authorName, b.authorEmail, userHash, ts, config.DEFAULT_TIMEZONE, ts, ts);

      db.prepare(
        `INSERT INTO authors (id, user_id, display_name, bio, is_verified, created_at, updated_at)
         VALUES (?, ?, ?, ?, 1, ?, ?)`
      ).run(authorId, userId, b.authorName, b.authorBio, ts, ts);

      const searchVec = `${b.title} ${b.authorName} ${b.categorySlug} ${b.note}`;
      db.prepare(
        `INSERT INTO books (
          id, author_id, slug, title, category_id, year, pages, edition, curator_score, note,
          cover_key, spine_colour, endpaper_colour, status, published_at, search_vector, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 'First Edition', ?, ?, ?, ?, ?, 'published', ?, ?, ?, ?)`
      ).run(
        bookId,
        authorId,
        b.slug,
        b.title,
        categoryId,
        b.year,
        b.pages,
        b.score,
        b.note,
        b.coverKey,
        b.spineColour,
        b.endpaperColour,
        ts,
        searchVec,
        ts,
        ts
      );

      db.prepare(
        `INSERT INTO book_formats (id, book_id, type, price_paise, currency, stock, is_active, created_at, updated_at)
         VALUES (?, ?, 'ebook', ?, 'INR', NULL, 1, ?, ?)`
      ).run(uuidv7(), bookId, b.prices.ebook, ts, ts);
      db.prepare(
        `INSERT INTO book_formats (id, book_id, type, price_paise, currency, stock, is_active, created_at, updated_at)
         VALUES (?, ?, 'paperback', ?, 'INR', ?, 1, ?, ?)`
      ).run(uuidv7(), bookId, b.prices.paperback, b.stock.paperback, ts, ts);
      db.prepare(
        `INSERT INTO book_formats (id, book_id, type, price_paise, currency, stock, is_active, created_at, updated_at)
         VALUES (?, ?, 'hardcover', ?, 'INR', ?, 1, ?, ?)`
      ).run(uuidv7(), bookId, b.prices.hardcover, b.stock.hardcover, ts, ts);

      for (let p = 1; p <= 3; p++) {
        db.prepare(
          `INSERT INTO book_samples (id, book_id, page_number, content, watermark_text, created_at, updated_at)
           VALUES (?, ?, ?, ?, 'Folio Room Sample Preview', ?, ?)`
        ).run(
          uuidv7(),
          bookId,
          p,
          `${b.title} — Sample Page ${p}\n\n${b.note}\n\nCrafted by ${b.authorName} (${b.year}).`,
          ts,
          ts
        );
      }

      const fileKey = `ebooks/${b.slug}.pdf`;
      db.prepare(
        `INSERT INTO book_files (id, book_id, kind, storage_key, sha256, size_bytes, created_at, updated_at)
         VALUES (?, ?, 'ebook_pdf', ?, ?, 2048, ?, ?)`
      ).run(uuidv7(), bookId, fileKey, sha256Hex(fileKey), ts, ts);

      if (b.rentalPlans) {
        const offerId = uuidv7();
        db.prepare(
          `INSERT INTO rental_offers (id, book_id, is_enabled, created_at, updated_at) VALUES (?, ?, 1, ?, ?)`
        ).run(offerId, bookId, ts, ts);
        for (const rp of b.rentalPlans) {
          db.prepare(
            `INSERT INTO rental_plans (id, offer_id, duration_days, price_paise, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, 1, ?, ?)`
          ).run(uuidv7(), offerId, rp.days, rp.paise, ts, ts);
        }
      }
    }
  })();

  return { adminId, readerId, bookIds, authorIds };
}

// Standalone CLI execution support (`npm run seed`)
if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  const cfg = loadConfig(process.env);
  const db = createDbConnection('folioroom_backend.db');
  seedDatabase(db, cfg)
    .then(() => {
      console.log('Folio Room backend seeded successfully.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('Seed error:', err);
      process.exit(1);
    });
}
