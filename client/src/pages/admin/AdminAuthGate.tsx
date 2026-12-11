import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import type { AuthStatus } from '../../types';
import { api } from '../../lib/api';
import { CertifyLogo } from '../../components/CertifyLogo';

interface AdminAuthGateProps {
  status: AuthStatus;
  onAuthenticated: () => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({ status, onAuthenticated }) => {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isSetup = status.needsSetup;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (isSetup) {
        await api.auth.setup(username, password);
      } else {
        await api.auth.login(username, password);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFD] flex flex-col justify-center items-center px-4 py-12 relative">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-gradient-to-b from-[#E8F0FE]/70 via-[#F3E8FF]/25 to-transparent"
      />

      <div className="relative z-10 w-full max-w-md">
        <div className="mb-5 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#5F6368] hover:text-[#1F1F1F] transition"
          >
            <ArrowLeft className="h-4 w-4" /> Verify Page
          </Link>
          <CertifyLogo />
        </div>

        <div className="rounded-3xl border border-[#E1E5EA] bg-white p-8 shadow-[0_4px_20px_rgba(26,115,232,0.06)]">
          <div className="mb-6">
            <h1 className="text-2xl font-bold text-[#1F1F1F]">
              {isSetup ? 'Set up Admin' : 'Admin Sign In'}
            </h1>
            <p className="mt-1 text-sm text-[#5F6368]">
              {isSetup
                ? 'Create your administrator account to manage templates and issue certificates.'
                : 'Sign in to continue to your Certify workspace.'}
            </p>
          </div>

          {error && (
            <div className="mb-4 rounded-2xl bg-[#FCE8E6] px-4 py-2.5 text-sm text-[#C5221F]">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-[#5F6368]">Username</label>
              <input
                type="text"
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
                className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm text-[#1F1F1F] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[#5F6368]">Password</label>
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm text-[#1F1F1F] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15"
              />
            </div>

            {isSetup && (
              <div>
                <label className="block text-xs font-medium text-[#5F6368]">Confirm Password</label>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm text-[#1F1F1F] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15"
                />
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="gemini-btn mt-2 w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
            >
              {loading ? 'Please wait...' : isSetup ? 'Create Admin Account' : 'Sign In'}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
};
