import React, { useState } from 'react';
import { BookDto, contrastInk, coverUrl } from '../types';

interface Book3DMarkupProps {
  book: BookDto;
  imgWidth?: number;
  lazy?: boolean;
  priority?: boolean;
}

export const Book3DMarkup: React.FC<Book3DMarkupProps> = ({
  book,
  imgWidth = 900,
  lazy = false,
  priority = false
}) => {
  const [broken, setBroken] = useState(false);
  const coverInk = contrastInk(book.cover);
  const spineInk = contrastInk(book.spine);

  return (
    <div
      className="b3d"
      style={
        {
          '--cover': book.cover,
          '--spine': book.spine,
          '--spine-ink': spineInk,
          '--end': book.end
        } as React.CSSProperties
      }
    >
      <div className="face back" />
      <div className="face spine">
        <span className="spine-title">{book.title}</span>
      </div>
      <div className="face fore-edge" />
      <div className="face top-edge" />
      <div className="face bottom-edge" />
      <div className="face page1">
        <div className="p1-top">
          <div className="p1-cat">
            {book.category} · {book.year}
          </div>
          <div className="p1-title">{book.title}</div>
          <div className="p1-note">{book.note}</div>
        </div>
        <div className="p1-foot">
          <span>{book.author.name}</span>
          <span>{book.pages} pp.</span>
        </div>
      </div>
      <div className="face front">
        <div
          className={`cv ${broken ? 'is-broken' : ''}`}
          style={{ '--cover': book.cover, '--cover-ink': coverInk } as React.CSSProperties}
        >
          <div className="cover-fallback">
            <span style={{ fontSize: 'calc(var(--w) * 0.135)' }}>{book.title}</span>
            <span style={{ fontSize: 'calc(var(--w) * 0.065)', opacity: 0.78 }}>{book.author.name}</span>
          </div>
          {!broken && (
            <img
              src={coverUrl(book.coverId, imgWidth)}
              alt={`${book.title} by ${book.author.name} cover`}
              draggable={false}
              loading={priority ? 'eager' : lazy ? 'lazy' : undefined}
              decoding={priority ? 'sync' : 'async'}
              fetchPriority={priority ? 'high' : undefined}
              onError={() => setBroken(true)}
            />
          )}
          <div className="sheen" />
        </div>
        <div className="inside" />
      </div>
    </div>
  );
};
