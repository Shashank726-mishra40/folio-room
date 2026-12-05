import { Router } from 'express';
import { DbInstance } from '../db.js';
import { CONFIG } from '../config.js';
import { hydrateBooks } from './books.js';

export function createSeoRouter(db: DbInstance): Router {
  const router = Router();

  router.get('/robots.txt', (_req, res) => {
    res.type('text/plain').send(
      `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /admin\nDisallow: /author\nSitemap: ${CONFIG.appUrl}/sitemap.xml\n`
    );
  });

  router.get('/sitemap.xml', (_req, res) => {
    const books = hydrateBooks(db, 'INR', true);
    const staticPaths = [
      '/',
      '/terms',
      '/privacy',
      '/refunds',
      '/shipping',
      '/contact'
    ];

    const urls = [
      ...staticPaths.map((p) => `<url><loc>${CONFIG.appUrl}${p}</loc><changefreq>weekly</changefreq></url>`),
      ...books.map(
        (b) =>
          `<url><loc>${CONFIG.appUrl}/books/${b.slug}</loc><changefreq>weekly</changefreq></url>`
      ),
      ...[...new Set(books.map((b) => b.author.slug))].map(
        (slug) =>
          `<url><loc>${CONFIG.appUrl}/authors/${slug}</loc><changefreq>monthly</changefreq></url>`
      )
    ].join('');

    res.type('application/xml').send(
      `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls}</urlset>`
    );
  });

  /**
   * Server-side rendered metadata & structured data endpoint/page for crawlers requesting /books/:slug directly
   * when Accept prefers text/html in SSR/bot contexts (or returns JSON-LD helper).
   */
  router.get('/api/seo/book/:slug', (req, res) => {
    const book = hydrateBooks(db, 'INR', true).find((b) => b.slug === req.params.slug);
    if (!book) {
      res.status(404).json({ error: 'Book not found.' });
      return;
    }

    const ebook = book.formats.find((f) => f.type === 'ebook') || book.formats[0];
    const inStock = book.formats.some((f) => f.stock === null || f.stock > 0);
    const jsonLd = {
      '@context': 'https://schema.org',
      '@type': 'Book',
      name: book.title,
      author: {
        '@type': 'Person',
        name: book.author.name,
        url: `${CONFIG.appUrl}/authors/${book.author.slug}`
      },
      datePublished: String(book.year),
      numberOfPages: book.pages,
      bookEdition: book.edition,
      image: book.coverImage,
      description: book.note,
      aggregateRating: {
        '@type': 'AggregateRating',
        ratingValue: book.avgRating,
        reviewCount: Math.max(1, book.reviewCount)
      },
      offers: {
        '@type': 'Offer',
        priceCurrency: 'INR',
        price: ebook ? (ebook.effectiveMinor / 100).toFixed(2) : '0.00',
        availability: inStock
          ? 'https://schema.org/InStock'
          : 'https://schema.org/OutOfStock',
        url: `${CONFIG.appUrl}/books/${book.slug}`
      }
    };

    res.json({
      title: `${book.title} by ${book.author.name} — Folio Room`,
      description: book.note,
      image: book.coverImage,
      url: `${CONFIG.appUrl}/books/${book.slug}`,
      jsonLd
    });
  });

  return router;
}
