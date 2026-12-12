import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import jsQR from 'jsqr';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  FileText,
  Globe,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldX,
  Upload,
} from 'lucide-react';
import type { ExternalVerificationResult, VerificationResult } from '../types';
import { api } from '../lib/api';
import { CertifyLogo } from '../components/CertifyLogo';
import { TurnstileWidget } from '../components/TurnstileWidget';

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
    [0.25, 0.5, 0.5, 0.5],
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

interface ScannedFileData {
  qrText: string | null;
  linkUrls: string[];
  extractedText: string;
  hasPdfSignature: boolean;
}

async function scanCertificateFile(file: File): Promise<ScannedFileData> {
  if (file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf')) {
    const buf = await file.arrayBuffer();
    const rawStr = new TextDecoder('latin1').decode(buf.slice(0, Math.min(buf.byteLength, 2 * 1024 * 1024)));
    const hasPdfSignature =
      /\/ByteRange\b/.test(rawStr) &&
      (/\/adbe\.pkcs7/i.test(rawStr) || /\/ETSI\.CAdES/i.test(rawStr) || /\/Type\s*\/Sig\b/.test(rawStr));

    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    const page = await pdf.getPage(1);

    let extractedText = '';
    try {
      const textContent = await page.getTextContent();
      extractedText = textContent.items
        .map((it) => ('str' in it ? it.str : ''))
        .join(' ')
        .trim();
    } catch {
      // ignore
    }

    const linkUrls: string[] = [];
    try {
      const annots = await page.getAnnotations();
      for (const a of annots) {
        if (a?.url && /^https?:\/\//i.test(a.url)) {
          linkUrls.push(a.url);
        }
      }
    } catch {
      // ignore
    }

    let qrText: string | null = null;
    for (const scale of [2.5, 3.5]) {
      const vp = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vp.width);
      canvas.height = Math.round(vp.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) continue;
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      qrText = await decodeQrFromCanvas(canvas);
      if (qrText) break;
    }

    if (!qrText && linkUrls.length === 0) {
      throw new Error('No QR code or verification link found in this PDF.');
    }
    return { qrText, linkUrls, extractedText, hasPdfSignature };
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
    return { qrText: decoded, linkUrls: [], extractedText: '', hasPdfSignature: false };
  } finally {
    URL.revokeObjectURL(url);
  }
}

type ParsedInput =
  | { kind: 'certify'; id?: string; token?: string }
  | { kind: 'external'; url: string };

function classifyVerifyInput(raw: string): ParsedInput {
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const u = new URL(trimmed);
      const token = u.searchParams.get('token') || undefined;
      const id = u.searchParams.get('id') || undefined;
      if (token || id) {
        return { kind: 'certify', id, token };
      }
      return { kind: 'external', url: u.toString() };
    } catch {
      // ignore
    }
  }
  if (trimmed.split('.').length === 3 && trimmed.length > 40) {
    return { kind: 'certify', token: trimmed };
  }
  return { kind: 'certify', id: trimmed };
}

export const VerifyPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { certId: routeCertId } = useParams();
  const navigate = useNavigate();

  const [lookupInput, setLookupInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<VerificationResult | null>(null);
  const [externalResult, setExternalResult] = useState<ExternalVerificationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState('');

  const hasDirectParam = Boolean(searchParams.get('token') || searchParams.get('id') || routeCertId);
  const showingFocusedResult = Boolean(result || externalResult || (hasDirectParam && (loading || error)));

  useEffect(() => {
    api.public
      .securityConfig()
      .then((cfg) => setTurnstileSiteKey(cfg.turnstileSiteKey))
      .catch(() => {});
  }, []);

  const runVerification = async (params: { id?: string; token?: string; method?: string }) => {
    setError(null);
    setExternalResult(null);
    setLoading(true);
    try {
      const res = await api.public.verify({ ...params, turnstileToken: turnstileToken || undefined });
      setResult(res);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : 'Verification failed');
    } finally {
      setLoading(false);
    }
  };

  const runExternalVerification = async (payload: {
    url: string;
    extractedText?: string;
    hasPdfSignature?: boolean;
  }) => {
    setError(null);
    setResult(null);
    setLoading(true);
    try {
      const res = await api.public.verifyExternal(payload, turnstileToken || undefined);
      setExternalResult(res);
    } catch (err) {
      setExternalResult(null);
      setError(err instanceof Error ? err.message : 'External verification failed');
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
    const parsed = classifyVerifyInput(lookupInput);
    if (parsed.kind === 'external') {
      runExternalVerification({ url: parsed.url });
    } else {
      runVerification({ id: parsed.id, token: parsed.token, method: parsed.token ? 'token' : 'id' });
    }
  };

  const handleFileScan = async (file: File) => {
    setError(null);
    setResult(null);
    setExternalResult(null);
    setLoading(true);
    try {
      const scanned = await scanCertificateFile(file);
      const target = scanned.qrText || scanned.linkUrls[0] || '';
      setLookupInput(target);
      const parsed = classifyVerifyInput(target);
      if (parsed.kind === 'external') {
        await runExternalVerification({
          url: parsed.url,
          extractedText: scanned.extractedText,
          hasPdfSignature: scanned.hasPdfSignature,
        });
      } else {
        await runVerification({ id: parsed.id, token: parsed.token, method: 'qr' });
      }
    } catch (err) {
      setResult(null);
      setExternalResult(null);
      setError(err instanceof Error ? err.message : 'Could not read QR code');
      setLoading(false);
    }
  };

  const handleReset = () => {
    setResult(null);
    setExternalResult(null);
    setError(null);
    setLookupInput('');
    if (hasDirectParam) {
      navigate('/', { replace: true });
    }
  };

  const isVerified = result?.overallStatus === 'verified' || result?.overallStatus === 'signature_only';
  const isRevoked = result?.overallStatus === 'revoked';

  return (
    <div className="min-h-screen bg-[#F8FAFD] flex flex-col relative overflow-x-hidden">
      {/* Subtle Gemini ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-80 bg-gradient-to-b from-[#E8F0FE]/70 via-[#F3E8FF]/25 to-transparent"
      />

      <header className="relative z-10 border-b border-[#E1E5EA] bg-white/85 backdrop-blur-md">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-3.5">
          <Link to="/" onClick={handleReset} className="flex items-center">
            <CertifyLogo />
          </Link>

          {showingFocusedResult && (
            <button
              type="button"
              onClick={handleReset}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#DADCE0] bg-white px-4 py-1.5 text-xs font-medium text-[#3C4043] hover:bg-[#F1F3F4] transition"
            >
              <ArrowLeft className="h-3.5 w-3.5 text-[#1A73E8]" />
              Verify another
            </button>
          )}
        </div>
      </header>

      <main className="relative z-10 mx-auto w-full max-w-2xl flex-1 px-4 py-12 space-y-6">
        {!showingFocusedResult && (
          <>
            <div className="text-center space-y-2">
              <h1 className="text-3xl font-bold tracking-tight text-[#1F1F1F] sm:text-4xl">
                Verify a <span className="gemini-gradient-text">Certificate</span>
              </h1>
              <p className="text-sm text-[#5F6368]">
                Enter a Certificate ID or upload any certificate file to check authenticity.
              </p>
            </div>

            <div className="rounded-3xl border border-[#E1E5EA] bg-white p-5 sm:p-6 shadow-[0_2px_10px_rgba(26,115,232,0.06)] space-y-4">
              <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5F6368]" />
                  <input
                    type="text"
                    value={lookupInput}
                    onChange={(e) => setLookupInput(e.target.value)}
                    placeholder="Enter 24-character Certificate Number or verification link"
                    className="w-full rounded-full border border-[#DADCE0] bg-[#F8FAFD] pl-11 pr-4 py-3 text-sm text-[#1F1F1F] placeholder-[#80868B] focus:border-[#1A73E8] focus:bg-white focus:outline-none focus:ring-2 focus:ring-[#1A73E8]/15 transition"
                  />
                </div>
                <button
                  type="submit"
                  disabled={loading || !lookupInput.trim()}
                  className="gemini-btn inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
                >
                  {loading ? 'Checking...' : 'Verify'}
                </button>
              </form>

              <TurnstileWidget siteKey={turnstileSiteKey} onToken={setTurnstileToken} />

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#F1F3F4] pt-3.5">
                <span className="text-xs text-[#5F6368]">Or scan QR directly from a PDF / image:</span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-[#DADCE0] bg-[#F8FAFD] px-3.5 py-1.5 text-xs font-medium text-[#1F1F1F] hover:bg-[#E8F0FE] hover:border-[#AECBFA] hover:text-[#1967D2] transition">
                  <Upload className="h-3.5 w-3.5 text-[#1A73E8]" />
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
                <div className="rounded-2xl bg-[#FCE8E6] px-4 py-3 text-sm text-[#C5221F]">
                  {error}
                </div>
              )}
            </div>
          </>
        )}

        {showingFocusedResult && loading && !result && !externalResult && (
          <div className="rounded-3xl border border-[#E1E5EA] bg-white p-10 text-center text-sm text-[#5F6368] shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
            Verifying certificate...
          </div>
        )}

        {showingFocusedResult && error && !result && !externalResult && (
          <div className="rounded-3xl border border-[#FAD2CF] bg-[#FCE8E6] p-6 text-center space-y-3">
            <div className="text-sm font-medium text-[#C5221F]">{error}</div>
            <button
              type="button"
              onClick={handleReset}
              className="rounded-full bg-white px-4 py-1.5 text-xs font-medium text-[#3C4043] border border-[#DADCE0] hover:bg-[#F1F3F4]"
            >
              Try another
            </button>
          </div>
        )}

        {/* Certify Native Verification Result */}
        {result && (
          <div className="rounded-3xl border border-[#E1E5EA] bg-white overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
            <div
              className={`p-5 flex flex-wrap items-center justify-between gap-4 border-b ${
                isVerified
                  ? 'bg-[#E6F4EA] border-[#CEEAD6]'
                  : isRevoked
                    ? 'bg-[#FEF7E0] border-[#FEEFC3]'
                    : 'bg-[#FCE8E6] border-[#FAD2CF]'
              }`}
            >
              <div className="flex items-center gap-3">
                {isVerified ? (
                  <CheckCircle2 className="h-7 w-7 text-[#1E8E3E] shrink-0" />
                ) : isRevoked ? (
                  <ShieldAlert className="h-7 w-7 text-[#B06000] shrink-0" />
                ) : (
                  <ShieldX className="h-7 w-7 text-[#D93025] shrink-0" />
                )}
                <div>
                  <div
                    className={`font-semibold text-base ${
                      isVerified
                        ? 'text-[#137333]'
                        : isRevoked
                          ? 'text-[#B06000]'
                          : 'text-[#C5221F]'
                    }`}
                  >
                    {isVerified
                      ? 'Valid Certificate'
                      : isRevoked
                        ? 'Certificate Revoked'
                        : 'Certificate Not Valid'}
                  </div>
                  <div className="text-xs text-[#444746]">
                    {isVerified
                      ? 'Verified authentic credential.'
                      : isRevoked
                        ? result.certificate?.revocationReason || 'Revoked by the issuer.'
                        : 'No matching valid certificate was found.'}
                  </div>
                </div>
              </div>

              {result.canDownloadPdf && result.certificate && (
                <a
                  href={`/api/public/certificates/${result.certificate.id}/pdf`}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#137333] px-4 py-2 text-xs font-semibold text-white hover:bg-[#0D652D] transition"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Download PDF
                </a>
              )}
            </div>

            {result.certificate && (
              <div className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4 text-sm">
                <div>
                  <div className="text-xs text-[#5F6368]">Recipient</div>
                  <div className="font-semibold text-[#1F1F1F]">{result.certificate.recipientName}</div>
                </div>
                <div>
                  <div className="text-xs text-[#5F6368]">Certificate ID</div>
                  <div className="font-mono text-xs font-semibold text-[#1F1F1F] mt-0.5">
                    {result.certificate.id}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-[#5F6368]">Issue Date</div>
                  <div className="text-[#1F1F1F]">{result.certificate.issueDate}</div>
                </div>
                <div>
                  <div className="text-xs text-[#5F6368]">Template</div>
                  <div className="text-[#1F1F1F]">{result.certificate.templateName}</div>
                </div>
                {result.certificate.issuerName && (
                  <div>
                    <div className="text-xs text-[#5F6368]">Issued By</div>
                    <div className="text-[#1F1F1F]">{result.certificate.issuerName}</div>
                  </div>
                )}
                {Object.entries(result.certificate.fields || {}).map(([k, v]) => (
                  <div key={k}>
                    <div className="text-xs text-[#5F6368] capitalize">{k.replace(/_/g, ' ')}</div>
                    {typeof v === 'string' && v.startsWith('/uploads/') ? (
                      <img src={v} alt={k} className="mt-1 h-10 max-w-[160px] object-contain" />
                    ) : (
                      <div className="text-[#1F1F1F]">{v || '—'}</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* External Issuer Verification Result */}
        {externalResult && (
          <div className="rounded-3xl border border-[#E1E5EA] bg-white overflow-hidden shadow-[0_2px_12px_rgba(0,0,0,0.04)]">
            <div
              className={`p-5 flex flex-wrap items-center justify-between gap-4 border-b ${
                externalResult.status === 'issuer_confirmed'
                  ? 'bg-[#E6F4EA] border-[#CEEAD6]'
                  : externalResult.status === 'not_found'
                    ? 'bg-[#FCE8E6] border-[#FAD2CF]'
                    : 'bg-[#E8F0FE] border-[#D2E3FC]'
              }`}
            >
              <div className="flex items-center gap-3">
                {externalResult.status === 'issuer_confirmed' ? (
                  <ShieldCheck className="h-7 w-7 text-[#1E8E3E] shrink-0" />
                ) : externalResult.status === 'not_found' ? (
                  <ShieldX className="h-7 w-7 text-[#D93025] shrink-0" />
                ) : (
                  <Globe className="h-7 w-7 text-[#1A73E8] shrink-0" />
                )}
                <div>
                  <div
                    className={`font-semibold text-base ${
                      externalResult.status === 'issuer_confirmed'
                        ? 'text-[#137333]'
                        : externalResult.status === 'not_found'
                          ? 'text-[#C5221F]'
                          : 'text-[#1967D2]'
                    }`}
                  >
                    {externalResult.status === 'issuer_confirmed'
                      ? 'External Issuer Confirmed'
                      : externalResult.status === 'not_found'
                        ? 'External Certificate Not Found'
                        : externalResult.status === 'reachable'
                          ? 'External Issuer Found'
                          : 'External Verification Link Detected'}
                  </div>
                  <div className="text-xs text-[#444746]">{externalResult.summary}</div>
                </div>
              </div>

              <a
                href={externalResult.verificationUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="gemini-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-xs font-semibold text-white shadow-xs transition"
              >
                Verify on Official Site <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="p-6 space-y-3 text-sm">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <div className="text-xs text-[#5F6368]">Issuer Domain</div>
                  <div className="font-semibold text-[#1F1F1F]">{externalResult.issuerDomain}</div>
                </div>
                {externalResult.httpStatus !== null && (
                  <div>
                    <div className="text-xs text-[#5F6368]">Issuer Server Status</div>
                    <div className="font-mono text-xs font-semibold text-[#1F1F1F] mt-0.5">
                      HTTP {externalResult.httpStatus}
                    </div>
                  </div>
                )}
                {externalResult.title && (
                  <div className="sm:col-span-2">
                    <div className="text-xs text-[#5F6368]">Issuer Page Title</div>
                    <div className="text-[#1F1F1F]">{externalResult.title}</div>
                  </div>
                )}
                {externalResult.description && (
                  <div className="sm:col-span-2">
                    <div className="text-xs text-[#5F6368]">Issuer Details</div>
                    <div className="text-[#1F1F1F]">{externalResult.description}</div>
                  </div>
                )}
                {externalResult.matchedIds.length > 0 && (
                  <div className="sm:col-span-2">
                    <div className="text-xs text-[#5F6368]">Matched Certificate ID(s)</div>
                    <div className="font-mono text-xs text-[#137333] font-semibold mt-0.5">
                      {externalResult.matchedIds.join(', ')}
                    </div>
                  </div>
                )}
                {externalResult.hasPdfSignature && (
                  <div className="sm:col-span-2">
                    <div className="text-xs text-[#5F6368]">Embedded PDF Signature</div>
                    <div className="text-xs font-medium text-[#137333]">
                      Detected PKCS#7 / Adobe digital signature inside PDF
                    </div>
                  </div>
                )}
              </div>

              <div className="pt-2 border-t border-[#F1F3F4]">
                <div className="text-xs text-[#5F6368]">Official Link from Certificate</div>
                <div className="font-mono text-xs text-[#1A73E8] break-all mt-0.5">
                  {externalResult.verificationUrl}
                </div>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
};
