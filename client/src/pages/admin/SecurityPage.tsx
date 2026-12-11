import React, { useEffect, useState } from 'react';
import { Check, Copy, Globe, KeyRound, Lock, RefreshCw } from 'lucide-react';
import type { SigningKeyInfo } from '../../types';
import { api } from '../../lib/api';

export const SecurityPage: React.FC = () => {
  const [keys, setKeys] = useState<SigningKeyInfo[]>([]);
  const [rotating, setRotating] = useState(false);
  const [copiedKid, setCopiedKid] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [publicUrlInput, setPublicUrlInput] = useState('');
  const [effectiveUrl, setEffectiveUrl] = useState('');
  const [urlMsg, setUrlMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadData = async () => {
    const [k, urlCfg] = await Promise.all([
      api.certificates.keys(),
      api.certificates.getPublicUrlSettings(),
    ]);
    setKeys(k);
    setPublicUrlInput(urlCfg.configuredUrl);
    setEffectiveUrl(urlCfg.effectiveUrl);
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
        <h1 className="text-xl font-bold text-slate-900">Settings</h1>
        <p className="text-sm text-slate-500">
          Configure your QR verification link, admin password, and signing key.
        </p>
      </div>

      {/* QR Verification URL */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-indigo-600" />
          <h2 className="text-sm font-semibold text-slate-900">QR Verification URL</h2>
        </div>
        <p className="text-xs text-slate-500">
          Currently using: <strong className="font-mono text-slate-800">{effectiveUrl || '...'}</strong>.
          Leave blank to auto-use your Wi-Fi IP for local scanning, or set a public domain URL.
        </p>
        {urlMsg && (
          <div
            className={`rounded-lg px-3 py-2 text-xs ${
              urlMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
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
            placeholder={effectiveUrl || 'Auto-detect Wi-Fi IP'}
            className="flex-1 min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm font-mono"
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
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </form>
      </div>

      {/* Password */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
        <div className="flex items-center gap-2">
          <Lock className="h-4 w-4 text-slate-700" />
          <h2 className="text-sm font-semibold text-slate-900">Change Admin Password</h2>
        </div>
        {pwMsg && (
          <div
            className={`rounded-lg px-3 py-2 text-xs ${
              pwMsg.type === 'ok' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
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
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <input
            type="password"
            required
            minLength={6}
            placeholder="New password"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <button
            type="submit"
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            Update Password
          </button>
        </form>
      </div>

      {/* Signing Key */}
      {activeKey && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4 text-indigo-600" />
              <h2 className="text-sm font-semibold text-slate-900">Active Signing Key</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(activeKey.publicKeyPem);
                  setCopiedKid(activeKey.kid);
                  setTimeout(() => setCopiedKid(null), 1500);
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {copiedKid === activeKey.kid ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                Copy Public Key
              </button>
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
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rotating ? 'animate-spin' : ''}`} />
                Rotate Key
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-600 font-mono">
            {activeKey.kid} · {activeKey.algorithm}
          </div>
        </div>
      )}
    </div>
  );
};
