import React, { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  Award,
  CheckCircle2,
  ChevronDown,
  FileText,
  Lock,
  Search,
  ShieldAlert,
  ShieldX,
  Upload,
} from 'lucide-react';
import type { VerificationResult } from '../types';
import { api } from '../lib/api';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

async function decodeQrFromCanvas(canvas: HTMLCanvasElement): Promise<string | null> {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const direct = jsQR(imgData.data, imgData.width, imgData.height, {
    inversionAttempts: 'attemptBoth',
  });
  if (direct?.data) return direct.data;

  const regions = [
    [0.5, 0.5, 0.5, 0.5],
    [0, 0.5, 0.5, 0.5],
    [0.5, 0, 0.5, 0.5],
    [0, 0, 0.5, 0.5],
  ];
  for (const [rx, ry, rw, rh] of regions) {
    const sx = Math.floor(canvas.width * rx);
    const sy = Math.floor(canvas.height * ry);
    const sw = Math.floor(canvas.width * rw);
    const sh = Math.floor(canvas.height * rh);
    if (sw <= 0 || sh <= 0) continue;
    const sub = ctx.getImageData(sx, sy, sw, sh);
    const res = jsQR(sub.data, sub.width, sub.height, { inversionAttempts: 'attemptBoth' });
    if (res?.data) return res.data;
  }
  return null;
}

async function scanQrFromFile(file: File): Promise<string> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const page = await pdf.getPage(1);
    for (const scale of [2.5, 3.5]) {
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const decoded = await decodeQrFromCanvas(canvas);
      if (decoded) return decoded;
    }
    throw new Error('No QR code found in this PDF.');
  }

  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error('Failed to load image'));
      i.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas unavailable');
    ctx.drawImage(img, 0, 0);
    const decoded = await decodeQrFromCanvas(canvas);
    if (!decoded) throw new Error('No QR code found in this image.');
    return decoded;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function extractVerifyParams(raw: string): { id?: string; token?: string } {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const token = u.searchParams.get('token') || undefined;
      const id = u.searchParams.get('id') || undefined;
      if (token || id) return { id, token };
    } catch {
      // ignore
    }
  }
  if (trimmed.split('.').length === 3 && trimmed.length > 40) {
    return { token: trimmed };
  }
  return { id: trimmed };
}

export const VerifyPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { certId: routeCertId } = useParams();

  const [lookupInput, setLookupInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showTech, setShowTech] = useState(false);

  const runVerification = async (params: { id?: string; token?: string; method?: string }) => {
    setError(null);
    setLoading(true);
    try {
      const res = await api.public.verify(params);
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const qToken = searchParams.get('token');
    const qId = searchParams.get('id') || routeCertId;
    if (qToken || qId) {
      setLookupInput(qToken || qId || '');
      runVerification({
        id: qId || undefined,
        token: qToken || undefined,
        method: qToken ? 'qr' : 'id',
      });
    }
  }, [searchParams, routeCertId]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lookupInput.trim()) return;
    const params = extractVerifyParams(lookupInput);
    runVerification({ ...params, method: params.token ? 'token' : 'id' });
  };

  const handleFileScan = async (file: File) => {
    setError(null);
    setLoading(true);
    try {
      const qrText = await scanQrFromFile(file);
      setLookupInput(qrText);
      const params = extractVerifyParams(qrText);
      await runVerification({ ...params, method: 'qr' });
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Could not read QR code');
      setLoading(false);
    }
  };

  const isVerified = result?.overallStatus === 'verified' || result?.overallStatus === 'signature_only';
  const isRevoked = result?.overallStatus === 'revoked';

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-4 py-3.5">
          <Link to="/" className="flex items-center gap-2 font-bold text-slate-900">
            <span className="rounded-lg bg-indigo-600 p-1.5 text-white">
              <Award className="h-4 w-4" />
            </span>
            CertVerify
          </Link>

          <Link
            to="/admin"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Lock className="h-3.5 w-3.5 text-indigo-600" />
            Admin Portal
          </Link>
        </div>
      </header>

      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-12 space-y-6">
        <div className="text-center space-y-1.5">
          <h1 className="text-2xl font-bold text-slate-900 sm:text-3xl">Verify a Certificate</h1>
          <p className="text-sm text-slate-500">
            Enter a Certificate ID or upload a certificate file to check authenticity.
          </p>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-4">
          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={lookupInput}
              onChange={(e) => setLookupInput(e.target.value)}
              placeholder="Certificate ID (e.g. CERT-2026-...) or QR link"
              className="flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !lookupInput.trim()}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              <Search className="h-4 w-4" />
              {loading ? 'Checking...' : 'Verify'}
            </button>
          </form>

          <div className="flex items-center justify-between border-t border-slate-100 pt-3">
            <span className="text-xs text-slate-500">Or scan QR directly from a PDF / image:</span>
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100">
              <Upload className="h-3.5 w-3.5 text-indigo-600" />
              Upload PDF / Image
              <input
                type="file"
                accept="application/pdf,image/png,image/jpeg,image/webp"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) handleFileScan(f);
                }}
              />
            </label>
          </div>

          {error && (
            <div className="rounded-xl bg-red-50 px-3.5 py-2.5 text-sm text-red-700">
              {error}
            </div>
          )}
        </div>

        {result && (
          <div className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-xs">
            {/* Status Banner */}
            <div
              className={`p-5 flex flex-wrap items-center justify-between gap-4 border-b ${
                isVerified
                  ? 'bg-emerald-50 border-emerald-200'
                  : isRevoked
                    ? 'bg-amber-50 border-amber-200'
                    : 'bg-red-50 border-red-200'
              }`}
            >
              <div className="flex items-center gap-3">
                {isVerified ? (
                  <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
                ) : isRevoked ? (
                  <ShieldAlert className="h-7 w-7 text-amber-600 shrink-0" />
                ) : (
                  <ShieldX className="h-7 w-7 text-red-600 shrink-0" />
                )}
                <div>
                  <div
                    className={`font-bold text-base ${
                      isVerified
                        ? 'text-emerald-950'
                        : isRevoked
                          ? 'text-amber-950'
                          : 'text-red-950'
                    }`}
                  >
                    {isVerified
                      ? 'Valid Certificate'
                      : isRevoked
                        ? 'Certificate Revoked'
                        : 'Certificate Not Valid'}
                  </div>
                  <div className="text-xs text-slate-600">
                    {isVerified
                      ? 'Verified by digital signature and registry record.'
                      : isRevoked
                        ? result.certificate?.revocationReason || 'Revoked by the issuer.'
                        : 'No matching valid certificate was found.'}
                  </div>
                </div>
              </div>

              {result.canDownloadPdf && result.certificate && (
                <a
                  href={`/api/public/certificates/${result.certificate.id}/pdf`}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-800"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Download PDF
                </a>
              )}
            </div>

            {/* Details */}
            {result.certificate && (
              <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs text-slate-500">Recipient</div>
                  <div className="font-semibold text-slate-900">{result.certificate.recipientName}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Certificate ID</div>
                  <div className="font-mono text-xs font-semibold text-slate-800 mt-0.5">
                    {result.certificate.id}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Issue Date</div>
                  <div className="text-slate-800">{result.certificate.issueDate}</div>
                </div>
                <div>
                  <div className="text-xs text-slate-500">Template</div>
                  <div className="text-slate-800">{result.certificate.templateName}</div>
                </div>
                {result.certificate.issuerName && (
                  <div>
                    <div className="text-xs text-slate-500">Issued By</div>
                    <div className="text-slate-800">{result.certificate.issuerName}</div>
                  </div>
                )}
                {Object.entries(result.certificate.fields || {}).map(([k, v]) => (
                  <div key={k}>
                    <div className="text-xs text-slate-500 capitalize">{k.replace(/_/g, ' ')}</div>
                    {typeof v === 'string' && v.startsWith('/uploads/') ? (
                      <img
                        src={v}
                        alt={k}
                        className="mt-1 h-10 max-w-[160px] object-contain"
                      />
                    ) : (
                      <div className="text-slate-800">{v || '—'}</div>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Collapsible Technical Proof */}
            <div className="border-t border-slate-100 px-5 py-3 bg-slate-50/60">
              <button
                type="button"
                onClick={() => setShowTech((s) => !s)}
                className="flex w-full items-center justify-between text-xs font-medium text-slate-500 hover:text-slate-800"
              >
                <span>Verification Details (Signature &amp; Registry)</span>
                <ChevronDown
                  className={`h-4 w-4 transition-transform ${showTech ? 'rotate-180' : ''}`}
                />
              </button>
              {showTech && (
                <div className="mt-2.5 space-y-1 text-xs text-slate-600">
                  <div>
                    Signature ({result.cryptographicProof.algorithm}):{' '}
                    <strong>{result.signatureValid ? 'Valid' : 'Invalid'}</strong>
                  </div>
                  <div>
                    Registry Status: <strong className="capitalize">{result.registryStatus}</strong>
                  </div>
                  {result.cryptographicProof.kid && (
                    <div>
                      Key ID: <span className="font-mono">{result.cryptographicProof.kid}</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
