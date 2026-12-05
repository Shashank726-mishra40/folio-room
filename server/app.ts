import express, { Express } from 'express';
import cookieParser from 'cookie-parser';
import cors from 'cors';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { CONFIG } from './config.js';
import { DbInstance } from './db.js';
import { attachSession, csrfProtection } from './middleware/auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createBooksRouter, hydrateBooks } from './routes/books.js';
import { createCartRouter } from './routes/cart.js';
import { createCheckoutRouter } from './routes/checkout.js';
import { createLibraryRouter } from './routes/library.js';
import { createAuthorRouter } from './routes/author.js';
import { createAdminRouter } from './routes/admin.js';
import { createSeoRouter } from './routes/seo.js';
import { isRentalEnabled } from './modules/rental/featureFlag.js';
import { ensureRentalTables } from './modules/rental/db.js';
import { createRentalRouter } from './modules/rental/routes.js';

export function createApp(db: DbInstance): Express {
  const app = express();

  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false
    })
  );
  app.use(
    cors({
      origin: CONFIG.appUrl,
      credentials: true
    })
  );
  app.use(cookieParser());

  // Preserve raw bytes for webhook signature verification before JSON parsing
  app.use('/api/webhooks', express.raw({ type: 'application/json' }));
  app.use(express.json({ limit: '1mb' }));

  app.use(attachSession(db));
  app.use('/api', (_req, res, next) => {
    res.setHeader('X-Rental-Enabled', isRentalEnabled() ? '1' : '0');
    next();
  });
  app.use('/api', csrfProtection);

  if (isRentalEnabled()) {
    ensureRentalTables(db);
  }

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'folio-room' });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api', createBooksRouter(db));
  app.use('/api', createCartRouter(db));
  app.use('/api', createCheckoutRouter(db));
  app.use('/api', createLibraryRouter(db));
  app.use('/api', createRentalRouter(db));
  app.use('/api', createAuthorRouter(db));
  app.use('/api', createAdminRouter(db));
  app.use('/', createSeoRouter(db));

  // Production static SPA + server-side meta/JSON-LD injection for /books/:slug
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (fs.existsSync(distDir) && fs.existsSync(indexHtmlPath)) {
    app.use(express.static(distDir));
    app.get('/books/:slug', (req, res) => {
      let html = fs.readFileSync(indexHtmlPath, 'utf8');
      const book = hydrateBooks(db, 'INR', true).find((b) => b.slug === req.params.slug);
      if (book) {
        const ebook = book.formats.find((f) => f.type === 'ebook') || book.formats[0];
        const inStock = book.formats.some((f) => f.stock === null || f.stock > 0);
        const ld = JSON.stringify({
          '@context': 'https://schema.org',
          '@type': 'Book',
          name: book.title,
          author: { '@type': 'Person', name: book.author.name },
          datePublished: String(book.year),
          numberOfPages: book.pages,
          image: book.coverImage,
          description: book.note,
          offers: {
            '@type': 'Offer',
            priceCurrency: 'INR',
            price: ebook ? (ebook.effectiveMinor / 100).toFixed(2) : '0.00',
            availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock'
          }
        });
        html = html
          .replace(/<title>.*?<\/title>/, `<title>${book.title} by ${book.author.name} — Folio Room</title>`)
          .replace('</head>', `<script type="application/ld+json">${ld}</script></head>`);
      }
      res.type('html').send(html);
    });

    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.sendFile(indexHtmlPath);
    });
  }

  return app;
}
