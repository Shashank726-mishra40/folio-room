import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { BookDto, coverUrl, formatMoney } from '../types';
import { TopBar } from '../components/TopBar';

export const AuthorProfilePage: React.FC = () => {
  const { slug } = useParams<{ slug: string }>();
  const { currency } = useApp();
  const [data, setData] = useState<{
    author: { name: string; slug: string; bio: string; verified: boolean };
    books: BookDto[];
  } | null>(null);

  useEffect(() => {
    if (!slug) return;
    void apiFetch(`/api/authors/${slug}`).then(setData).catch(() => setData(null));
  }, [slug]);

  return (
    <>
      <TopBar />
      <main className="subpage-shell">
        <div className="max-w-4xl mx-auto">
          <Link to="/" className="text-xs underline mb-6 inline-block" style={{ color: 'var(--mute-aa)' }}>
            ← Back to 3D Orbit
          </Link>
          {!data ? (
            <p className="text-sm py-10" style={{ color: 'var(--mute-aa)' }}>Loading author profile…</p>
          ) : (
            <>
              <div className="mb-10 pb-8 border-b" style={{ borderColor: 'var(--line)' }}>
                <div className="text-xs uppercase tracking-widest mb-2" style={{ color: 'var(--mute-aa)' }}>
                  {data.author.verified ? 'Verified Folio Author' : 'Independent Author'}
                </div>
                <h1 className="font-tight font-semibold text-4xl mb-3">{data.author.name}</h1>
                <p className="text-base max-w-2xl" style={{ color: 'var(--mute-aa)' }}>{data.author.bio}</p>
              </div>

              <h2 className="font-tight font-semibold text-xl mb-5">Published Books</h2>
              <div className="grid grid-cols-1 min-[360px]:grid-cols-2 min-[600px]:grid-cols-3 gap-6">
                {data.books.map((bk) => (
                  <Link
                    key={bk.id}
                    to={`/books/${bk.slug}`}
                    className="min-w-0 p-4 rounded-2xl border transition hover:-translate-y-1"
                    style={{ borderColor: 'var(--line)', background: 'var(--paper-2)' }}
                  >
                    <div className="aspect-[3/4] rounded-lg overflow-hidden mb-3" style={{ background: bk.cover }}>
                      <img
                        src={coverUrl(bk.coverId, 300)}
                        alt={`${bk.title} by ${bk.author.name} cover`}
                        loading="lazy"
                        decoding="async"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="font-tight font-semibold text-base line-clamp-2 wrap-anywhere">{bk.title}</div>
                    <div className="text-xs mt-1 flex flex-wrap gap-x-1" style={{ color: 'var(--mute-aa)' }}>
                      <span className="no-price-break">from {formatMoney(bk.defaultPriceMinor, currency)}</span>
                      <span>· {bk.pages} pages</span>
                    </div>
                  </Link>
                ))}
              </div>
            </>
          )}
        </div>
      </main>
    </>
  );
};
