import React, { useState } from 'react';
import { apiFetch } from '../api/client';
import { useApp } from '../context/AppContext';
import { UserDto } from '../types';

export const AuthModal: React.FC = () => {
  const { authOpen, setAuthOpen, setUser, refreshCart, showToast } = useApp();
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [role, setRole] = useState<'reader' | 'author'>('reader');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [bio, setBio] = useState('');
  const [loading, setLoading] = useState(false);

  if (!authOpen) return null;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    try {
      const endpoint = mode === 'login' ? '/api/auth/login' : '/api/auth/register';
      const body =
        mode === 'login' ? { email, password } : { name, email, password, role, bio };
      const res = await apiFetch<{ user: UserDto }>(endpoint, {
        method: 'POST',
        json: body
      });
      setUser(res.user);
      await refreshCart();
      setAuthOpen(false);
      showToast(`Welcome, ${res.user.name}`);
    } catch (err: any) {
      showToast(err.message || 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const quickLogin = async (demoEmail: string) => {
    setLoading(true);
    try {
      const res = await apiFetch<{ user: UserDto }>('/api/auth/login', {
        method: 'POST',
        json: { email: demoEmail, password: 'folioroom123' }
      });
      setUser(res.user);
      await refreshCart();
      setAuthOpen(false);
      showToast(`Signed in as ${res.user.name} (${res.user.role})`);
    } catch (err: any) {
      showToast(err.message || 'Demo login failed');
    } finally {
      setLoading(false);
    }
  };

  const googleLogin = async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ user: UserDto }>('/api/auth/google', {
        method: 'POST',
        json: {
          email: email || 'google.reader@folioroom.test',
          name: name || 'Priya Nair'
        }
      });
      setUser(res.user);
      await refreshCart();
      setAuthOpen(false);
      showToast(`Signed in with Google as ${res.user.name}`);
    } catch (err: any) {
      showToast(err.message || 'Google sign-in failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[135] flex items-center justify-center p-4"
      style={{ background: 'rgba(18, 17, 16, 0.55)', backdropFilter: 'blur(6px)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Account sign in"
      onClick={(e) => {
        if (e.target === e.currentTarget) setAuthOpen(false);
      }}
    >
      <div
        className="w-full max-w-md rounded-3xl border p-7"
        style={{ background: 'var(--paper-2)', borderColor: 'var(--line)' }}
      >
        <div className="flex items-center justify-between mb-5">
          <h2 className="font-tight font-semibold text-2xl">
            {mode === 'login' ? 'Sign in to Folio Room' : 'Create your account'}
          </h2>
          <button
            type="button"
            onClick={() => setAuthOpen(false)}
            className="w-9 h-9 rounded-full border flex items-center justify-center"
            style={{ borderColor: 'var(--line)' }}
            aria-label="Close sign in"
          >
            ×
          </button>
        </div>

        <div className="inline-flex p-1 rounded-full border mb-5" style={{ borderColor: 'var(--line)' }}>
          <button
            type="button"
            onClick={() => setMode('login')}
            className="px-4 py-1.5 rounded-full text-xs font-medium"
            style={{
              background: mode === 'login' ? 'var(--btn-bg)' : 'transparent',
              color: mode === 'login' ? 'var(--btn-ink)' : 'var(--mute-aa)'
            }}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => setMode('register')}
            className="px-4 py-1.5 rounded-full text-xs font-medium"
            style={{
              background: mode === 'register' ? 'var(--btn-bg)' : 'transparent',
              color: mode === 'register' ? 'var(--btn-ink)' : 'var(--mute-aa)'
            }}
          >
            Sign Up
          </button>
        </div>

        <form onSubmit={submit} className="space-y-3">
          {mode === 'register' && (
            <>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setRole('reader')}
                  className="flex-1 h-10 rounded-xl border text-xs font-medium"
                  style={{
                    borderColor: role === 'reader' ? 'var(--ink)' : 'var(--line)',
                    background: role === 'reader' ? 'var(--surface)' : 'transparent'
                  }}
                >
                  Reader Account
                </button>
                <button
                  type="button"
                  onClick={() => setRole('author')}
                  className="flex-1 h-10 rounded-xl border text-xs font-medium"
                  style={{
                    borderColor: role === 'author' ? 'var(--ink)' : 'var(--line)',
                    background: role === 'author' ? 'var(--surface)' : 'transparent'
                  }}
                >
                  Author / Seller
                </button>
              </div>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Full name"
                aria-label="Full name"
                className="w-full h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                style={{ borderColor: 'var(--line)' }}
              />
              {role === 'author' && (
                <input
                  type="text"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Short author bio"
                  aria-label="Author bio"
                  className="w-full h-11 px-3.5 rounded-xl border text-sm bg-transparent"
                  style={{ borderColor: 'var(--line)' }}
                />
              )}
            </>
          )}

          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="Email address"
            aria-label="Email address"
            className="w-full h-11 px-3.5 rounded-xl border text-sm bg-transparent"
            style={{ borderColor: 'var(--line)' }}
          />
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 6 chars)"
            aria-label="Password"
            className="w-full h-11 px-3.5 rounded-xl border text-sm bg-transparent"
            style={{ borderColor: 'var(--line)' }}
          />

          <button
            type="submit"
            disabled={loading}
            className="w-full h-11 rounded-full text-sm font-medium"
            style={{ background: 'var(--btn-bg)', color: 'var(--btn-ink)' }}
          >
            {loading ? 'Please wait…' : mode === 'login' ? 'Sign In' : 'Create Account'}
          </button>
        </form>

        <button
          type="button"
          onClick={() => void googleLogin()}
          disabled={loading}
          className="mt-3 w-full h-11 rounded-full text-sm font-medium border flex items-center justify-center gap-2"
          style={{ borderColor: 'var(--line)', background: 'var(--surface)' }}
        >
          <span>Continue with Google</span>
        </button>

        <div className="mt-5 pt-4 border-t" style={{ borderColor: 'var(--line)' }}>
          <div className="text-[11px] uppercase tracking-wider mb-2" style={{ color: 'var(--mute-aa)' }}>
            Quick Demo Accounts (pw: folioroom123)
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void quickLogin('reader@folioroom.test')}
              className="px-3 py-1.5 rounded-full border text-xs"
              style={{ borderColor: 'var(--line)' }}
            >
              Reader
            </button>
            <button
              type="button"
              onClick={() => void quickLogin('ines-vahl@folioroom.test')}
              className="px-3 py-1.5 rounded-full border text-xs"
              style={{ borderColor: 'var(--line)' }}
            >
              Author (Ines Vahl)
            </button>
            <button
              type="button"
              onClick={() => void quickLogin('admin@folioroom.test')}
              className="px-3 py-1.5 rounded-full border text-xs"
              style={{ borderColor: 'var(--line)' }}
            >
              Admin
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
