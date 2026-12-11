import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, KeyRound, Lock, RefreshCw, ShieldCheck, Trash2, UserCheck, UserX } from 'lucide-react';
import type { AdminAccount, SigningKeyInfo } from '../../types';
import { api } from '../../lib/api';

export const SecurityPage: React.FC = () => {
  const [keys, setKeys] = useState<SigningKeyInfo[]>([]);
  const [rotating, setRotating] = useState(false);
  const [copiedKid, setCopiedKid] = useState<string | null>(null);

  const [isOwner, setIsOwner] = useState(false);
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [emailConfigured, setEmailConfigured] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [effectiveUrl, setEffectiveUrl] = useState('');
  const [urlMsg, setUrlMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = async () => {
    const [k, urlCfg, auth] = await Promise.all([
      api.certificates.keys(),
      api.certificates.getPublicUrlSettings(),
      api.auth.status(),
    ]);
    setKeys(k);
    setPublicUrlInput(urlCfg.configuredUrl);
    setEffectiveUrl(urlCfg.effectiveUrl);
    setEmailConfigured(Boolean(auth.emailConfigured));
    const owner = (auth.user?.role || 'owner') === 'owner';
    setIsOwner(owner);
    if (owner) {
      const list = await api.auth.listAccounts();
      setAccounts(list);
    }
  };

  useEffect(() => {
    loadData().catch(() => {});
  }, []);

  const handleSavePublicUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    setUrlMsg(null);
    try {
      const res = await api.certificates.setPublicUrlSettings(publicUrlInput);
      setPublicUrlInput(res.configuredUrl);
      setEffectiveUrl(res.effectiveUrl);
      setUrlMsg({ type: 'ok', text: `QR codes now point to ${res.effectiveUrl}` });
    } catch (err) {
      setUrlMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save URL' });
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    try {
      await api.auth.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      setPwMsg({ type: 'ok', text: 'Password updated.' });
    } catch (err) {
      setPwMsg({ type: 'err', text: err instanceof Error ? err.message : 'Failed to update password' });
    }
  };

  const activeKey = keys.find((k) => k.isActive) || keys[0];

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h1 className="text-xl font-bold text-[#1F1F1F]">Settings</h1>
        <p className="text-sm text-[#5F6368]">
          Manage account approvals, QR verification link, password, and signing key.
        </p>
      </div>

      {/* Owner Account Approvals */}
      {isOwner && (
        <div className="rounded-2xl border border-[#E1E5EA] bg-white p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[#1A73E8]" />
              <h2 className="text-sm font-semibold text-[#1F1F1F]">Team &amp; Account Approvals</h2>
            </div>
            <span
              className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                emailConfigured ? 'bg-[#E6F4EA] text-[#137333]' : 'bg-[#FEF7E0] text-[#B06000]'
              }`}
            >
              {emailConfigured ? 'Email OTP Active' : 'SMTP / Resend Not Set'}
            </span>
          </div>

          {!emailConfigured && (
            <p className="text-xs text-[#B06000] bg-[#FEF7E0] rounded-xl px-3.5 py-2.5">
              To send real OTP &amp; verification links on Render Free tier, set <code className="font-mono">EMAIL_WEBHOOK_URL</code> (Gmail Apps Script) or <code className="font-mono">BREVO_API_KEY</code> in Render Environment Variables.
            </p>
          )}

          <div className="divide-y divide-[#F1F3F4]">
            {accounts.map((acc) => (
              <div key={acc.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-[#1F1F1F]">{acc.username}</span>
                    <span className="rounded-full bg-[#F1F3F4] px-2 py-0.5 text-[11px] font-medium text-[#5F6368] capitalize">
                      {acc.role}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        acc.status === 'active'
                          ? 'bg-[#E6F4EA] text-[#137333]'
                          : acc.status === 'pending_approval'
                            ? 'bg-[#FEF7E0] text-[#B06000]'
                            : 'bg-[#FCE8E6] text-[#C5221F]'
                      }`}
                    >
                      {acc.status === 'pending_approval' ? 'Pending Approval' : acc.status}
                    </span>
                  </div>
                  <div className="text-xs text-[#5F6368] mt-0.5">
                    {acc.email || 'No email attached'}
                  </div>
                </div>

                {acc.role !== 'owner' && (
                  <div className="flex items-center gap-1.5">
                    {acc.status !== 'active' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.auth.approveAccount(acc.id);
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 rounded-full bg-[#1E8E3E] px-3 py-1 text-xs font-semibold text-white hover:bg-[#137333]"
                      >
                        <UserCheck className="h-3.5 w-3.5" /> Approve
                      </button>
                    )}
                    {acc.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={async () => {
                          await api.auth.rejectAccount(acc.id);
                          await loadData();
                        }}
                        className="inline-flex items-center gap-1 rounded-full border border-[#DADCE0] px-3 py-1 text-xs font-medium text-[#C5221F] hover:bg-[#FCE8E6]"
                      >
                        <UserX className="h-3.5 w-3.5" /> Reject
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={async () => {
                        if (!window.confirm(`Remove account "${acc.username}"?`)) return;
                        await api.auth.deleteAccount(acc.id);
                        await loadData();
                      }}
                      className="rounded-full p-1.5 text-[#5F6368] hover:bg-[#FCE8E6] hover:text-[#C5221F]"
                      title="Delete account"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* QR Verification URL (Owner only) */}
      {isOwner && (
      <div className="rounded-2xl border border-[#E1E5EA] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-[#1A73E8]" />
          <h2 className="text-sm font-semibold text-[#1F1F1F]">QR Verification URL</h2>
        </div>
        <p className="text-xs text-[#5F6368]">
          Currently using: <strong className="font-mono text-[#1F1F1F]">{effectiveUrl || '...'}</strong>.
          Leave blank to auto-detect, or set a custom domain URL.
        </p>
        {urlMsg && (
          <div
            className={`rounded-xl px-3 py-2 text-xs ${
              urlMsg.type === 'ok' ? 'bg-[#E6F4EA] text-[#137333]' : 'bg-[#FCE8E6] text-[#C5221F]'
            }`}
          >
            {urlMsg.text}
          </div>
        )}
        <form onSubmit={handleSavePublicUrl} className="flex flex-wrap gap-2">
          <input
            type="text"
            value={publicUrlInput}
            onChange={(e) => setPublicUrlInput(e.target.value)}
            placeholder={effectiveUrl || 'Auto-detect URL'}
            className="flex-1 min-w-[220px] rounded-xl border border-[#DADCE0] px-3 py-2 text-sm font-mono"
          />
          <button
            type="submit"
            className="gemini-btn rounded-full px-5 py-2 text-sm font-semibold text-white shadow-xs transition"
          >
            Save
          </button>
          {publicUrlInput && (
            <button
              type="button"
              onClick={async () => {
                setPublicUrlInput('');
                const res = await api.certificates.setPublicUrlSettings('');
                setEffectiveUrl(res.effectiveUrl);
                setUrlMsg({ type: 'ok', text: `Reset to ${res.effectiveUrl}` });
              }}
              className="rounded-full border border-[#DADCE0] px-4 py-2 text-sm text-[#3C4043] hover:bg-[#F1F3F4]"
            >
              Reset
            </button>
          )}
        </form>
      </div>
      )}

      {/* Password */}
      <div className="rounded-2xl border border-[#E1E5EA] bg-white p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-[#3C4043]" />
          <h2 className="text-sm font-semibold text-[#1F1F1F]">Change Password</h2>
        </div>
        {pwMsg && (
          <div
            className={`rounded-xl px-3 py-2 text-xs ${
              pwMsg.type === 'ok' ? 'bg-[#E6F4EA] text-[#137333]' : 'bg-[#FCE8E6] text-[#C5221F]'
            }`}
          >
            {pwMsg.text}
          </div>
        )}
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <input
            type="password"
            required
            placeholder="Current password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            className="rounded-xl border border-[#DADCE0] px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-xl border border-[#DADCE0] px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-full bg-[#1F1F1F] px-4 py-2 text-sm font-medium text-white hover:bg-[#3C4043]"
          >
            Update Password
          </button>
        </form>
      </div>

      {/* Signing Key */}
      {activeKey && (
        <div className="rounded-2xl border border-[#E1E5EA] bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-[#1A73E8]" />
              <h2 className="text-sm font-semibold text-[#1F1F1F]">Active Signing Key</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(activeKey.publicKeyPem);
                  setCopiedKid(activeKey.kid);
                  setTimeout(() => setCopiedKid(null), 1500);
                }}
                className="inline-flex items-center gap-1 rounded-full border border-[#DADCE0] px-3 py-1 text-xs font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
              >
                {copiedKid === activeKey.kid ? <Check className="h-3.5 w-3.5 text-[#1E8E3E]" /> : <Copy className="h-3.5 w-3.5" />}
                Copy Public Key
              </button>
              {isOwner && (
              <button
                onClick={async () => {
                  if (!window.confirm('Generate a new signing key? Old certificates remain valid.')) return;
                  setRotating(true);
                  try {
                    await api.certificates.rotateKey();
                    await loadData();
                  } finally {
                    setRotating(false);
                  }
                }}
                disabled={rotating}
                className="inline-flex items-center gap-1 rounded-full border border-[#DADCE0] px-3 py-1 text-xs font-medium text-[#3C4043] hover:bg-[#F1F3F4]"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`} />
                Rotate Key
              </button>
              )}
            </div>
          </div>
          <div className="text-xs text-[#5F6368] font-mono">
            {activeKey.kid} · {activeKey.algorithm}
          </div>
        </div>
      )}
    </div>
  );
};
