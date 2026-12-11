import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, MailCheck } from 'lucide-react';
import type { AuthStatus } from '../../types';
import { api } from '../../lib/api';
import { CertifyLogo } from '../../components/CertifyLogo';
import { TurnstileWidget } from '../../components/TurnstileWidget';

interface AdminAuthGateProps {
  status: AuthStatus;
  onAuthenticated: () => void;
}

export const AdminAuthGate: React.FC<AdminAuthGateProps> = ({ status, onAuthenticated }) => {
  const [searchParams, setSearchParams] = useSearchParams();
  const [tab, setTab] = useState<'login' | 'register'>('login');

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [regStep, setRegStep] = useState<'form' | 'otp' | 'done'>('form');
  const [otp, setOtp] = useState('');
  const [pendingEmail, setPendingEmail] = useState('');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');

  useEffect(() => {
    api.public
      .securityConfig()
      .then((cfg) => setTurnstileSiteKey(cfg.turnstileSiteKey))
      .catch(() => {});
  }, []);

  const isSetup = status.needsSetup;

  // Handle one-click verification link (/admin?verify=<token>)
  useEffect(() => {
    const verifyToken = searchParams.get('verify');
    if (!verifyToken) return;

    setTab('register');
    setLoading(true);
    setError(null);

    api.auth
      .verifyEmail({ token: verifyToken })
      .then((res) => {
        setPendingEmail(res.email);
        setStatusMsg(res.message);
        setRegStep('done');
        searchParams.delete('verify');
        setSearchParams(searchParams, { replace: true });
      })
      .catch((err) => {
        setError(err instanceof Error ? err.message : 'Verification link is invalid or expired');
      })
      .finally(() => setLoading(false));
  }, [searchParams, setSearchParams]);

  const handleLoginOrSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (isSetup && password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      if (isSetup) {
        await api.auth.setup(username, password, email);
      } else {
        await api.auth.login(username, password, turnstileToken || undefined);
      }
      onAuthenticated();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await api.auth.registerRequest(
        email,
        username,
        password,
        turnstileToken || undefined
      );
      setPendingEmail(res.email);
      setStatusMsg(res.message);
      setRegStep('otp');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send verification email');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await api.auth.verifyEmail({ email: pendingEmail, otp });
      setStatusMsg(res.message);
      setRegStep('done');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid OTP');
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
          {!isSetup && (
            <div className="mb-6 flex rounded-full border border-[#DADCE0] bg-[#F8FAFD] p-1">
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setError(null);
                }}
                className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition ${
                  tab === 'login' ? 'bg-white text-[#1967D2] shadow-xs' : 'text-[#5F6368]'
                }`}
              >
                Sign In
              </button>
              <button
                type="button"
                onClick={() => {
                  setTab('register');
                  setError(null);
                }}
                className={`flex-1 rounded-full py-1.5 text-xs font-semibold transition ${
                  tab === 'register' ? 'bg-white text-[#1967D2] shadow-xs' : 'text-[#5F6368]'
                }`}
              >
                Request Account
              </button>
            </div>
          )}

          {error && (
            <div className="mb-4 rounded-2xl bg-[#FCE8E6] px-4 py-2.5 text-sm text-[#C5221F]">
              {error}
            </div>
          )}

          {(isSetup || tab === 'login') && (
            <>
              <div className="mb-6">
                <h1 className="text-2xl font-bold text-[#1F1F1F]">
                  {isSetup ? 'Set up Owner Account' : 'Admin Sign In'}
                </h1>
                <p className="mt-1 text-sm text-[#5F6368]">
                  {isSetup
                    ? 'Create the primary owner account for Certify.'
                    : 'Sign in with your username or verified email.'}
                </p>
              </div>

              <form onSubmit={handleLoginOrSetup} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">
                    {isSetup ? 'Owner Username' : 'Username or Email'}
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={isSetup ? 'admin' : 'Username or email'}
                    className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm text-[#1F1F1F] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15"
                  />
                </div>

                {isSetup && (
                  <div>
                    <label className="block text-xs font-medium text-[#5F6368]">
                      Owner Email (recommended)
                    </label>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm text-[#1F1F1F] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15"
                    />
                  </div>
                )}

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

                {!isSetup && (
                  <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="gemini-btn mt-2 w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
                >
                  {loading ? 'Please wait...' : isSetup ? 'Create Owner Account' : 'Sign In'}
                </button>
              </form>
            </>
          )}

          {!isSetup && tab === 'register' && regStep === 'form' && (
            <>
              <div className="mb-5">
                <h1 className="text-xl font-bold text-[#1F1F1F]">Request an Account</h1>
                <p className="mt-1 text-xs text-[#5F6368]">
                  Only real email IDs verified via OTP or email link can request access, and the owner must approve your account.
                </p>
              </div>

              <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">Real Email ID *</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@gmail.com"
                    className="mt-1 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm focus:border-[#1A73E8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">Username *</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="Choose a username"
                    className="mt-1 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm focus:border-[#1A73E8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Minimum 6 characters"
                    className="mt-1 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm focus:border-[#1A73E8] focus:bg-white focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">Confirm Password *</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter password"
                    className="mt-1 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-sm focus:border-[#1A73E8] focus:bg-white focus:outline-none"
                  />
                </div>

                <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

                <button
                  type="submit"
                  disabled={loading}
                  className="gemini-btn mt-2 w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
                >
                  {loading ? 'Sending OTP & Link...' : 'Send Verification OTP & Link'}
                </button>
              </form>
            </>
          )}

          {!isSetup && tab === 'register' && regStep === 'otp' && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-2xl bg-[#E8F0FE] p-3.5 text-xs text-[#1967D2]">
                <MailCheck className="h-5 w-5 shrink-0 mt-0.5" />
                <div>
                  <div className="font-semibold">Check {pendingEmail}</div>
                  <div className="mt-0.5">{statusMsg}</div>
                </div>
              </div>

              <form onSubmit={handleVerifyOtp} className="space-y-3">
                <div>
                  <label className="block text-xs font-medium text-[#5F6368]">
                    Enter 6-digit OTP (or click the link in your email)
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    value={otp}
                    onChange={(e) => setOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="123456"
                    className="mt-1.5 w-full rounded-xl border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-2.5 text-center font-mono text-lg tracking-[0.35em] focus:border-[#1A73E8] focus:bg-white focus:outline-none"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || otp.length < 6}
                  className="gemini-btn w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50"
                >
                  {loading ? 'Verifying...' : 'Verify Email'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRegStep('form');
                    setError(null);
                  }}
                  className="w-full text-xs text-[#5F6368] hover:text-[#1F1F1F]"
                >
                  Use a different email
                </button>
              </form>
            </div>
          )}

          {!isSetup && tab === 'register' && regStep === 'done' && (
            <div className="text-center space-y-4 py-2">
              <CheckCircle2 className="mx-auto h-10 w-10 text-[#1E8E3E]" />
              <div>
                <h2 className="text-lg font-bold text-[#1F1F1F]">Email Verified</h2>
                <p className="mt-1 text-sm text-[#5F6368]">
                  {statusMsg || 'Your account is waiting for owner approval. Once approved, you can sign in.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTab('login');
                  setRegStep('form');
                  setError(null);
                }}
                className="gemini-btn w-full rounded-full px-4 py-2.5 text-sm font-semibold text-white"
              >
                Back to Sign In
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
