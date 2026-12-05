import React, { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';

export const AboutModal: React.FC = () => {
  const { aboutOpen, setAboutOpen } = useApp();
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!aboutOpen) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setAboutOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [aboutOpen, setAboutOpen]);

  if (!aboutOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center p-5"
      style={{ background: 'rgba(18, 17, 16, 0.45)', backdropFilter: 'blur(6px)' }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="aboutTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAboutOpen(false);
      }}
    >
      <div
        className="w-full max-w-md rounded-[22px] border p-6 sm:p-7 relative max-h-[92dvh] overflow-y-auto"
        style={{ background: 'var(--paper-2)', borderColor: 'var(--line)', color: 'var(--ink)' }}
      >
        <button
          ref={closeRef}
          type="button"
          onClick={() => setAboutOpen(false)}
          className="absolute top-4 right-4 w-8 h-8 rounded-full border flex items-center justify-center"
          style={{ borderColor: 'var(--line)' }}
          aria-label="Close about dialog"
        >
          ×
        </button>
        <h2 id="aboutTitle" className="font-tight font-semibold text-2xl mb-3">
          About Folio Room
        </h2>
        <p className="text-sm leading-relaxed mb-3" style={{ color: 'var(--mute-aa)' }}>
          Folio Room is an independent digital reading room and marketplace dedicated to graphic design, typography, identity systems, posters, and editorial layout.
        </p>
        <p className="text-sm leading-relaxed mb-5" style={{ color: 'var(--mute-aa)' }}>
          Independent authors publish directly with print-grade editions and instant digital access. Read free 3-page samples before collecting any book.
        </p>
        <div className="flex flex-wrap gap-3 pt-4 border-t text-xs" style={{ borderColor: 'var(--line)', color: 'var(--mute-aa)' }}>
          <Link to="/terms" onClick={() => setAboutOpen(false)} className="underline">Terms of Sale</Link>
          <Link to="/privacy" onClick={() => setAboutOpen(false)} className="underline">Privacy Policy</Link>
          <Link to="/refunds" onClick={() => setAboutOpen(false)} className="underline">Refund Policy</Link>
          <Link to="/shipping" onClick={() => setAboutOpen(false)} className="underline">Shipping</Link>
          <Link to="/contact" onClick={() => setAboutOpen(false)} className="underline">Contact</Link>
        </div>
      </div>
    </div>
  );
};
