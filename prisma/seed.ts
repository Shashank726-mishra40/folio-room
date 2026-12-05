import { PrismaClient } from './generated/client/index.js';
import bcrypt from 'bcryptjs';
import { SEED_BOOKS, coverUrl } from './seedData.js';

const prisma = new PrismaClient();

async function main() {
  const passwordHash = await bcrypt.hash('folioroom123', 10);

  await prisma.platformSettings.upsert({
    where: { id: 'default' },
    update: {},
    create: {
      id: 'default',
      commissionPercent: 15,
      indiaGstPercent: 12,
      intlVatPercent: 0,
      fxRatesJson: JSON.stringify({ INR: 1, USD: 0.012, EUR: 0.011, GBP: 0.0094 })
    }
  });

  const admin = await prisma.user.upsert({
    where: { email: 'admin@folioroom.test' },
    update: {},
    create: {
      id: 'user-admin',
      name: 'Folio Curator Admin',
      email: 'admin@folioroom.test',
      passwordHash,
      role: 'admin'
    }
  });

  const reader = await prisma.user.upsert({
    where: { email: 'reader@folioroom.test' },
    update: {},
    create: {
      id: 'user-reader',
      name: 'Aarav Mehta',
      email: 'reader@folioroom.test',
      passwordHash,
      role: 'reader'
    }
  });

  for (let i = 0; i < SEED_BOOKS.length; i++) {
    const b = SEED_BOOKS[i];
    const authorUser = await prisma.user.upsert({
      where: { email: `${b.authorSlug}@folioroom.test` },
      update: {},
      create: {
        id: `user-author-${i + 1}`,
        name: b.authorName,
        email: `${b.authorSlug}@folioroom.test`,
        passwordHash,
        role: 'author'
      }
    });

    const author = await prisma.author.upsert({
      where: { slug: b.authorSlug },
      update: {},
      create: {
        id: `author-${i + 1}`,
        userId: authorUser.id,
        displayName: b.authorName,
        slug: b.authorSlug,
        bio: b.authorBio,
        verified: true
      }
    });

    await prisma.book.upsert({
      where: { slug: b.slug },
      update: {
        title: b.title,
        featuredOrder: i + 1,
        status: 'published'
      },
      create: {
        id: b.id,
        authorId: author.id,
        title: b.title,
        slug: b.slug,
        category: b.category,
        year: b.year,
        pages: b.pages,
        curatorScore: b.scoreTenths,
        note: b.note,
        coverId: b.coverId,
        coverImage: coverUrl(b.coverId, 900),
        coverColor: b.coverColor,
        spineColor: b.spineColor,
        endpaperColor: b.endpaperColor,
        baseTilt: b.baseTilt,
        featuredOrder: i + 1,
        status: 'published',
        ebookS3Key: `ebooks/${b.slug}.pdf`
      }
    });

    const formats: Array<{ type: 'ebook' | 'paperback' | 'hardcover'; priceMinor: number; salePriceMinor: number | null; stock: number | null }> = [
      { type: 'ebook', priceMinor: b.pricesMinor.ebook, salePriceMinor: b.saleEbookMinor ?? null, stock: null },
      { type: 'paperback', priceMinor: b.pricesMinor.paperback, salePriceMinor: null, stock: b.stock.paperback },
      { type: 'hardcover', priceMinor: b.pricesMinor.hardcover, salePriceMinor: null, stock: b.stock.hardcover }
    ];

    for (const f of formats) {
      await prisma.format.upsert({
        where: { bookId_type: { bookId: b.id, type: f.type } },
        update: { priceMinor: f.priceMinor, salePriceMinor: f.salePriceMinor, stock: f.stock },
        create: {
          id: `${b.id}-${f.type}`,
          bookId: b.id,
          type: f.type,
          priceMinor: f.priceMinor,
          salePriceMinor: f.salePriceMinor,
          currency: 'INR',
          stock: f.stock,
          isActive: true
        }
      });
    }

    for (let pIdx = 0; pIdx < b.samples.length; pIdx++) {
      await prisma.sample.upsert({
        where: { bookId_pageNumber: { bookId: b.id, pageNumber: pIdx + 1 } },
        update: { content: b.samples[pIdx] },
        create: {
          id: `${b.id}-sample-${pIdx + 1}`,
          bookId: b.id,
          pageNumber: pIdx + 1,
          content: b.samples[pIdx],
          isPreview: true
        }
      });
    }
  }

  await prisma.coupon.upsert({
    where: { code: 'CURIOUS15' },
    update: {},
    create: {
      id: 'coupon-curious15',
      code: 'CURIOUS15',
      discountType: 'percent',
      discountValue: 15,
      minOrderMinor: 100000,
      maxUses: 500,
      isActive: true
    }
  });

  await prisma.coupon.upsert({
    where: { code: 'FOLIO200' },
    update: {},
    create: {
      id: 'coupon-folio200',
      code: 'FOLIO200',
      discountType: 'flat',
      discountValue: 20000,
      minOrderMinor: 120000,
      maxUses: 200,
      isActive: true
    }
  });

  console.log(`Seeded ${SEED_BOOKS.length} books, admin (${admin.email}), reader (${reader.email}), and coupons.`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
