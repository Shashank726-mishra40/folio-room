import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useApp } from '../context/AppContext';

export const CookieBanner: React.FC = () => {
  const { focusedBookId } = useApp();
  const [choice, setChoice] = useState<string | null>(() => {
    try {
      return localStorage.getItem('folio_cookie_consent');
    } catch {
      return null;
    }
  });

  // Hide while a book focus dialog is open so action buttons stay unobstructed
  if (choice || focusedBookId) return null;

  const save = (val: 'essential' | 'all') => {
    try {
      localStorage.setItem('folio_cookie_consent', val);
    } catch {}
    setChoice(val);
  };

  return (
    <div
      className="fixed bottom-4 left-4 right-4 md:left-auto md:right-8 md:bottom-20 md:max-w-sm z-[110] rounded-2xl border p-4 shadow-xl"
      style={{ background: 'var(--surface-solid)', borderColor: 'var(--line)', backdropFilter: 'blur(14px)' }}
      role="region"
      aria-label="Cookie and data consent"
    >
      <p className="text-xs leading-relaxed mb-3" style={{ color: 'var(--ink)' }}>
        We use strictly necessary HTTP-only cookies for authentication, cart, and security (GDPR &amp; India DPDP compliant).{' '}
        <Link to="/privacy" className="underline">Privacy Policy</Link>.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => save('essential')}
          className="flex-1 h-8 rounded-full border text-xs font-medium"
          style={{ borderColor: 'var(--line)' }}
        >
          Essential only
        </button>
        <button
          type="button"
          onClick={() => save('all')}
          className="flex-1 h-8 rounded-full text-xs font-medium"
          style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
        >
          Accept all
        </button>
      </div>
    </div>
  );
};
