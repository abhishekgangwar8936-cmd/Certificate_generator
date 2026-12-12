import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Layers,
  PackageOpen,
  Sparkles,
  Upload,
} from 'lucide-react';
import type { Certificate, CustomFont, Template } from '../../types';
import { api } from '../../lib/api';
import { getTodayIsoDate } from '../../lib/dateFormat';
import { downloadCertificateAsPng } from '../../lib/templateAsset';
import { CertificatePreview } from '../../components/CertificatePreview';
import { SignatureInput } from '../../components/SignatureInput';

export const IssuePage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialTemplateId = searchParams.get('templateId') || '';

  const [templates, setTemplates] = useState<Template[]>([]);
  const [customFonts, setCustomFonts] = useState<CustomFont[]>([]);
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialTemplateId);
  const [mode, setMode] = useState<'single' | 'bulk'>('single');
  const [loading, setLoading] = useState(true);

  // Single form state
  const [recipientName, setRecipientName] = useState('');
  const [issuerName, setIssuerName] = useState('');
  const [issueDate, setIssueDate] = useState(() => getTodayIsoDate());
  const [certIdMode, setCertIdMode] = useState<'auto' | 'manual'>('auto');
  const [manualCertId, setManualCertId] = useState('');
  const [fieldValues, setFieldValues] = useState<Record<string, string>>({});
  const [issuing, setIssuing] = useState(false);
  const [issuedCert, setIssuedCert] = useState<Certificate | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [singleIdemKey, setSingleIdemKey] = useState(() => crypto.randomUUID());

  // Bulk state (Paste Names List or CSV)
  const [bulkInputMode, setBulkInputMode] = useState<'paste' | 'csv'>('paste');
  const [bulkNamesText, setBulkNamesText] = useState('');
  const [bulkSharedFields, setBulkSharedFields] = useState<Record<string, string>>({});
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [columnMap, setColumnMap] = useState<Record<string, string>>({});
  const [bulkDefaultDate, setBulkDefaultDate] = useState(() => getTodayIsoDate());
  const [bulkDefaultIssuer, setBulkDefaultIssuer] = useState('');
  const [bulkResult, setBulkResult] = useState<Certificate[] | null>(null);
  const [bulkProgress, setBulkProgress] = useState<string | null>(null);
  const [bulkIdemKey, setBulkIdemKey] = useState(() => crypto.randomUUID());
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [zipProgress, setZipProgress] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.templates.list(), api.templates.listFonts()])
      .then(([tpls, fonts]) => {
        setTemplates(tpls);
        setCustomFonts(fonts);
        if (initialTemplateId && tpls.some((t) => t.id === initialTemplateId)) {
          setSelectedTemplateId(initialTemplateId);
        } else if (tpls.length > 0) {
          setSelectedTemplateId(tpls[0].id);
        }
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load templates'))
      .finally(() => setLoading(false));
  }, [initialTemplateId]);

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const customFields = useMemo(
    () => (selectedTemplate?.fields || []).filter((f) => f.type === 'custom'),
    [selectedTemplate]
  );

  const signatureFields = useMemo(
    () => (selectedTemplate?.fields || []).filter((f) => f.type === 'signature'),
    [selectedTemplate]
  );

  const mappableFields = useMemo(
    () => [...customFields, ...signatureFields],
    [customFields, signatureFields]
  );

  const pastedNames = useMemo(
    () =>
      bulkNamesText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean),
    [bulkNamesText]
  );

  const handleCopy = async (text: string, tag: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedId(tag);
    setTimeout(() => setCopiedId(null), 1800);
  };

  const generate24CharPreview = () => {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    const raw = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    return raw.match(/.{1,4}/g)?.join('-') || raw;
  };

  const handleSingleIssue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTemplate) return;
    setError(null);
    if (certIdMode === 'manual' && !manualCertId.trim()) {
      setError('Please enter a manual Certificate Number or switch to Auto-Generate.');
      return;
    }
    setIssuing(true);
    try {
      const cert = await api.certificates.issue(
        {
          templateId: selectedTemplate.id,
          recipientName,
          issuerName,
          issueDate,
          certificateId: certIdMode === 'manual' ? manualCertId.trim() : undefined,
          fields: fieldValues,
        },
        singleIdemKey
      );
      setIssuedCert(cert);
      setSingleIdemKey(crypto.randomUUID());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to issue certificate');
    } finally {
      setIssuing(false);
    }
  };

  const handleDownloadSampleCsv = () => {
    if (!selectedTemplate) return;
    const cols = [
      'recipient_name',
      'certificate_id',
      'issue_date',
      'issuer_name',
      ...mappableFields.map((f) => f.key),
    ];
    const csv = cols.join(',') + '\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${selectedTemplate.name.replace(/[^a-z0-9_-]+/gi, '_')}-csv-headers.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCsvUpload = async (file: File) => {
    setError(null);
    setBulkResult(null);
    try {
      const parsed = await api.certificates.parseCsv(file);
      setCsvHeaders(parsed.headers);
      setCsvRows(parsed.rows);
      setBulkIdemKey(crypto.randomUUID());

      // Auto-map matching headers (case-insensitive)
      const autoMap: Record<string, string> = {};
      const findMatch = (targets: string[]) =>
        parsed.headers.find((h) => targets.includes(h.toLowerCase().trim())) || '';

      autoMap.recipient_name = findMatch(['recipient_name', 'recipient', 'name', 'full_name', 'student']);
      autoMap.certificate_id = findMatch([
        'certificate_id',
        'certificate_number',
        'cert_no',
        'cert_id',
        'serial_no',
      ]);
      autoMap.issue_date = findMatch(['issue_date', 'date', 'issued_at']);
      autoMap.issuer_name = findMatch(['issuer_name', 'issuer', 'organization', 'signed_by']);
      for (const cf of mappableFields) {
        autoMap[cf.key] = findMatch([cf.key.toLowerCase(), cf.label.toLowerCase()]);
      }
      setColumnMap(autoMap);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to parse CSV');
    }
  };

  const runChunkedBulkIssue = async (
    items: Array<{
      recipientName: string;
      issuerName?: string;
      issueDate?: string;
      certificateId?: string;
      fields: Record<string, string>;
    }>
  ) => {
    if (!selectedTemplate || items.length === 0) return;
    setError(null);
    setBulkResult(null);
    setIssuing(true);
    const BATCH_SIZE = 250;
    const allCreated: Certificate[] = [];

    try {
      for (let i = 0; i < items.length; i += BATCH_SIZE) {
        const chunk = items.slice(i, i + BATCH_SIZE);
        setBulkProgress(`Issuing ${Math.min(i + chunk.length, items.length)} of ${items.length}...`);
        const res = await api.certificates.bulkIssue(
          {
            templateId: selectedTemplate.id,
            items: chunk,
            defaultIssueDate: bulkDefaultDate,
            defaultIssuerName: bulkDefaultIssuer,
          },
          `${bulkIdemKey}-${i}`
        );
        allCreated.push(...res.certificates);
      }
      setBulkResult(allCreated);
      setBulkIdemKey(crypto.randomUUID());
    } catch (err) {
      if (allCreated.length > 0) {
        setBulkResult(allCreated);
      }
      setError(err instanceof Error ? err.message : 'Bulk issuance failed');
    } finally {
      setIssuing(false);
      setBulkProgress(null);
    }
  };

  const handleBulkPasteIssue = async () => {
    if (pastedNames.length === 0) {
      setError('Please enter at least one student name (one per line).');
      return;
    }
    const items = pastedNames.map((recipientName) => ({
      recipientName,
      issueDate: bulkDefaultDate,
      issuerName: bulkDefaultIssuer,
      fields: { ...bulkSharedFields },
    }));
    await runChunkedBulkIssue(items);
  };

  const handleBulkIssue = async () => {
    if (!selectedTemplate || csvRows.length === 0) return;
    if (!columnMap.recipient_name) {
      setError('Please map a CSV column to Recipient Name.');
      return;
    }
    const items = csvRows.map((row) => {
      const fields: Record<string, string> = {};
      for (const cf of mappableFields) {
        const col = columnMap[cf.key];
        if (col && row[col] !== undefined) {
          fields[cf.key] = row[col];
        } else if (bulkSharedFields[cf.key]) {
          fields[cf.key] = bulkSharedFields[cf.key];
        }
      }
      return {
        recipientName: row[columnMap.recipient_name] || '',
        certificateId: columnMap.certificate_id ? row[columnMap.certificate_id]?.trim() || undefined : undefined,
        issueDate: columnMap.issue_date ? row[columnMap.issue_date] || bulkDefaultDate : bulkDefaultDate,
        issuerName: columnMap.issuer_name ? row[columnMap.issuer_name] || bulkDefaultIssuer : bulkDefaultIssuer,
        fields,
      };
    });
    await runChunkedBulkIssue(items);
  };

  const handleBulkDownloadZip = async () => {
    if (!bulkResult || bulkResult.length === 0) return;
    setDownloadingZip(true);
    setError(null);
    const ZIP_CHUNK_SIZE = 150;
    try {
      const totalParts = Math.ceil(bulkResult.length / ZIP_CHUNK_SIZE);
      for (let i = 0; i < bulkResult.length; i += ZIP_CHUNK_SIZE) {
        const partNum = Math.floor(i / ZIP_CHUNK_SIZE) + 1;
        if (totalParts > 1) {
          setZipProgress(`Packaging ZIP part ${partNum} of ${totalParts}...`);
        }
        const chunkIds = bulkResult.slice(i, i + ZIP_CHUNK_SIZE).map((c) => c.id);
        const fileName =
          totalParts > 1
            ? `certificates-part-${partNum}-of-${totalParts}.zip`
            : `certificates-bundle-${Date.now()}.zip`;
        await api.certificates.downloadBulkZip(chunkIds, fileName);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'ZIP download failed');
    } finally {
      setDownloadingZip(false);
      setZipProgress(null);
    }
  };

  if (loading) {
    return <div className="py-12 text-center text-sm text-slate-500">Loading templates...</div>;
  }

  if (templates.length === 0) {
    return (
      <div className="rounded-2xl border-2 border-dashed border-slate-300 bg-white p-12 text-center">
        <Layers className="mx-auto mb-3 h-8 w-8 text-indigo-600" />
        <h2 className="text-base font-semibold text-slate-900">Upload a template first</h2>
        <p className="mt-1 text-sm text-slate-500">
          Before issuing certificates, upload any template image or PDF and map its placeholders.
        </p>
        <Link
          to="/admin/templates"
          className="mt-4 inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700"
        >
          Go to Templates & Designer
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Issue Certificates</h1>
          <p className="text-sm text-slate-500">
            Select a template, fill in details, and generate a verifiable PDF or PNG.
          </p>
        </div>

        <div className="inline-flex rounded-full border border-[#DADCE0] bg-white p-1">
          <button
            onClick={() => setMode('single')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === 'single' ? 'bg-[#E8F0FE] text-[#1967D2]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
            }`}
          >
            Single
          </button>
          <button
            onClick={() => setMode('bulk')}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              mode === 'bulk' ? 'bg-[#E8F0FE] text-[#1967D2]' : 'text-[#5F6368] hover:bg-[#F1F3F4]'
            }`}
          >
            Bulk CSV
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      {/* Template Selector */}
      <div className="rounded-xl border border-slate-200 bg-white p-4">
        <label className="block text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">
          Active Template
        </label>
        <select
          value={selectedTemplateId}
          onChange={(e) => {
            setSelectedTemplateId(e.target.value);
            setFieldValues({});
            setIssuedCert(null);
            setBulkResult(null);
          }}
          className="w-full max-w-md rounded-lg border border-slate-300 px-3 py-2 text-sm font-medium"
        >
          {templates.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({t.fields.length} mapped fields)
            </option>
          ))}
        </select>
      </div>

      {mode === 'single' && selectedTemplate && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Form */}
          <div className="lg:col-span-5 space-y-4">
            <form
              onSubmit={handleSingleIssue}
              className="rounded-xl border border-slate-200 bg-white p-5 space-y-4"
            >
              <h2 className="text-sm font-semibold text-slate-900">Recipient & Credential Details</h2>

              <div>
                <label className="block text-xs font-medium text-slate-700">Recipient Name *</label>
                <input
                  type="text"
                  required
                  value={recipientName}
                  onChange={(e) => setRecipientName(e.target.value)}
                  placeholder="Enter full name"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700">Issue Date *</label>
                  <input
                    type="date"
                    required
                    value={issueDate}
                    onChange={(e) => setIssueDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700">Issuer / Organization</label>
                  <input
                    type="text"
                    value={issuerName}
                    onChange={(e) => setIssuerName(e.target.value)}
                    placeholder="Optional issuer label"
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Certificate Number
                  </label>
                  <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCertIdMode('auto')}
                      className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                        certIdMode === 'auto'
                          ? 'bg-white text-[#1A73E8] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Auto (24-char)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCertIdMode('manual')}
                      className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                        certIdMode === 'manual'
                          ? 'bg-white text-[#1A73E8] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>
                {certIdMode === 'auto' ? (
                  <p className="text-[11px] text-slate-500">
                    Automatically generates a unique 24-character alphanumeric certificate number.
                  </p>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualCertId}
                      onChange={(e) => setManualCertId(e.target.value.toUpperCase())}
                      placeholder="e.g. A1B2-C3D4-E5F6-G7H8-J9K2-L3M4"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-[#1A73E8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setManualCertId(generate24CharPreview())}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Random 24
                    </button>
                  </div>
                )}
              </div>

              {customFields.map((cf) => (
                <div key={cf.id}>
                  <label className="block text-xs font-medium text-slate-700">{cf.label}</label>
                  <input
                    type="text"
                    value={fieldValues[cf.key] || ''}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [cf.key]: e.target.value }))
                    }
                    placeholder={`Enter ${cf.label}`}
                    className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                  />
                </div>
              ))}

              {signatureFields.map((sf) => (
                <SignatureInput
                  key={sf.id}
                  label={sf.label}
                  value={fieldValues[sf.key] || ''}
                  defaultTemplateImage={sf.signatureImageUrl}
                  onChange={(val) =>
                    setFieldValues((prev) => ({ ...prev, [sf.key]: val }))
                  }
                />
              ))}

              <button
                type="submit"
                disabled={issuing}
                className="gemini-btn inline-flex w-full items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
              >
                <Sparkles className="h-4 w-4" />
                {issuing ? 'Signing & Issuing...' : 'Issue & Sign Certificate'}
              </button>
            </form>

            {issuedCert && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-800 font-semibold text-sm">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Certificate Issued & Cryptographically Signed
                </div>

                <div className="rounded-lg bg-white border border-emerald-200 p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Certificate ID</span>
                    <button
                      onClick={() => handleCopy(issuedCert.id, 'id')}
                      className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900 hover:text-indigo-600"
                    >
                      {issuedCert.id}
                      <Copy className="h-3 w-3" />
                      {copiedId === 'id' && <span className="text-emerald-600">Copied</span>}
                    </button>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500">Signing Key ID</span>
                    <span className="font-mono text-slate-700">{issuedCert.kid}</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/certificates/${issuedCert.id}/pdf`}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
                  >
                    <FileText className="h-3.5 w-3.5" /> Download PDF
                  </a>
                  <button
                    type="button"
                    onClick={() => downloadCertificateAsPng(selectedTemplate, issuedCert, customFonts)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <ImageIcon className="h-3.5 w-3.5" /> Download PNG
                  </button>
                  {issuedCert.verificationUrl && (
                    <a
                      href={issuedCert.verificationUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 bg-white px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-50"
                    >
                      <ExternalLink className="h-3.5 w-3.5" /> Verify Page
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>

          {/* Live Preview */}
          <div className="lg:col-span-7">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="mb-3 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Live Certificate Preview
                </span>
                {issuedCert && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700">
                    Showing Signed Output ({issuedCert.id})
                  </span>
                )}
              </div>

              <CertificatePreview
                template={selectedTemplate}
                customFonts={customFonts}
                verificationUrl={
                  issuedCert?.verificationUrl ||
                  `${window.location.origin}/verify?preview=1`
                }
                values={{
                  certificateId:
                    issuedCert?.id ||
                    (certIdMode === 'manual' && manualCertId.trim()
                      ? manualCertId.trim()
                      : 'XXXX-XXXX-XXXX-XXXX-XXXX-XXXX'),
                  recipientName: issuedCert?.recipientName || recipientName || 'Recipient Name',
                  issueDate: issuedCert?.issueDate || issueDate,
                  fields: issuedCert?.fields || fieldValues,
                }}
              />
            </div>
          </div>
        </div>
      )}

      {mode === 'bulk' && selectedTemplate && (
        <div className="space-y-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Bulk Certificate Generation</h2>
                <p className="text-xs text-slate-500">
                  Issue hundreds or thousands of certificates from this template at once by pasting names or uploading a CSV.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                  <button
                    type="button"
                    onClick={() => setBulkInputMode('paste')}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                      bulkInputMode === 'paste'
                        ? 'bg-white text-[#1A73E8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Paste Names List
                  </button>
                  <button
                    type="button"
                    onClick={() => setBulkInputMode('csv')}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition ${
                      bulkInputMode === 'csv'
                        ? 'bg-white text-[#1A73E8] shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Upload CSV
                  </button>
                </div>
                {bulkInputMode === 'csv' && (
                  <button
                    type="button"
                    onClick={handleDownloadSampleCsv}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-4 w-4 text-emerald-600" />
                    CSV Template
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Issue Date {bulkInputMode === 'csv' ? '(default when CSV lacks date)' : '*'}
                </label>
                <input
                  type="date"
                  value={bulkDefaultDate}
                  onChange={(e) => setBulkDefaultDate(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700">
                  Issuer / Organization
                </label>
                <input
                  type="text"
                  value={bulkDefaultIssuer}
                  onChange={(e) => setBulkDefaultIssuer(e.target.value)}
                  placeholder="Optional default issuer"
                  className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
            </div>

            {bulkInputMode === 'paste' && (
              <div className="space-y-4">
                {customFields.length > 0 && (
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-medium text-slate-700">
                    Certificate Number
                  </label>
                  <div className="inline-flex rounded-full border border-slate-200 bg-slate-50 p-0.5 text-[11px]">
                    <button
                      type="button"
                      onClick={() => setCertIdMode('auto')}
                      className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                        certIdMode === 'auto'
                          ? 'bg-white text-[#1A73E8] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Auto (24-char)
                    </button>
                    <button
                      type="button"
                      onClick={() => setCertIdMode('manual')}
                      className={`rounded-full px-2.5 py-0.5 font-medium transition ${
                        certIdMode === 'manual'
                          ? 'bg-white text-[#1A73E8] shadow-xs'
                          : 'text-slate-600'
                      }`}
                    >
                      Manual
                    </button>
                  </div>
                </div>
                {certIdMode === 'auto' ? (
                  <p className="text-[11px] text-slate-500">
                    Automatically generates a unique 24-character alphanumeric certificate number.
                  </p>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={manualCertId}
                      onChange={(e) => setManualCertId(e.target.value.toUpperCase())}
                      placeholder="e.g. A1B2-C3D4-E5F6-G7H8-J9K2-L3M4"
                      className="flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-[#1A73E8] focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => setManualCertId(generate24CharPreview())}
                      className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                    >
                      Random 24
                    </button>
                  </div>
                )}
              </div>

              {customFields.map((cf) => (
                      <div key={cf.id}>
                        <label className="block text-xs font-medium text-slate-700">
                          {cf.label} (applied to all)
                        </label>
                        <input
                          type="text"
                          value={bulkSharedFields[cf.key] || ''}
                          onChange={(e) =>
                            setBulkSharedFields((prev) => ({ ...prev, [cf.key]: e.target.value }))
                          }
                          placeholder={`Shared ${cf.label.toLowerCase()} for all students`}
                          className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                        />
                      </div>
                    ))}
                  </div>
                )}

                {signatureFields.map((sf) => (
                  <div key={sf.id}>
                    <SignatureInput
                      label={`${sf.label} (applied to all)`}
                      value={bulkSharedFields[sf.key] || ''}
                      onChange={(val) =>
                        setBulkSharedFields((prev) => ({ ...prev, [sf.key]: val }))
                      }
                    />
                  </div>
                ))}

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-medium text-slate-700">
                      Student Names (one name per line) *
                    </label>
                    <span className="text-xs font-medium text-[#1A73E8]">
                      {pastedNames.length} {pastedNames.length === 1 ? 'student' : 'students'} ready
                    </span>
                  </div>
                  <textarea
                    rows={8}
                    value={bulkNamesText}
                    onChange={(e) => setBulkNamesText(e.target.value)}
                    placeholder={'Aarav Sharma\nPriya Patel\nRohan Verma\nSneha Gupta'}
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm font-mono focus:border-[#1A73E8] focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    Paste up to thousands of student names directly from Excel, Google Sheets, or any list. Large batches are automatically processed in chunks.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={issuing || pastedNames.length === 0}
                  onClick={handleBulkPasteIssue}
                  className="gemini-btn inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {issuing
                    ? bulkProgress || 'Issuing Batch...'
                    : `Issue & Sign ${pastedNames.length} Certificates`}
                </button>
              </div>
            )}

            {bulkInputMode === 'csv' && (
              <>
                <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 p-8 text-center hover:border-indigo-400">
                  <Upload className="h-7 w-7 text-indigo-600 mb-2" />
                  <span className="text-sm font-medium text-slate-800">
                    Click to upload a .csv file
                  </span>
                  <span className="text-xs text-slate-500 mt-1">Supports large student batches (up to 2,000 rows per upload)</span>
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleCsvUpload(f);
                    }}
                  />
                </label>

                {csvHeaders.length > 0 && (
              <div className="space-y-4 border-t border-slate-200 pt-5">
                <h3 className="text-sm font-semibold text-slate-900">
                  Map CSV Columns ({csvRows.length} rows detected)
                </h3>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Recipient Name *
                    </label>
                    <select
                      value={columnMap.recipient_name || ''}
                      onChange={(e) =>
                        setColumnMap((p) => ({ ...p, recipient_name: e.target.value }))
                      }
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">-- Select Column --</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Certificate Number (optional)
                    </label>
                    <select
                      value={columnMap.certificate_id || ''}
                      onChange={(e) => setColumnMap((p) => ({ ...p, certificate_id: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">Auto-Generate 24-char ID</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Issue Date (optional)
                    </label>
                    <select
                      value={columnMap.issue_date || ''}
                      onChange={(e) => setColumnMap((p) => ({ ...p, issue_date: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">Use Default Date ({bulkDefaultDate})</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-medium text-slate-700">
                      Issuer Name (optional)
                    </label>
                    <select
                      value={columnMap.issuer_name || ''}
                      onChange={(e) => setColumnMap((p) => ({ ...p, issuer_name: e.target.value }))}
                      className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                    >
                      <option value="">Use Default Issuer</option>
                      {csvHeaders.map((h) => (
                        <option key={h} value={h}>
                          {h}
                        </option>
                      ))}
                    </select>
                  </div>

                  {mappableFields.map((cf) => (
                    <div key={cf.id}>
                      <label className="block text-xs font-medium text-slate-700">{cf.label}</label>
                      <select
                        value={columnMap[cf.key] || ''}
                        onChange={(e) =>
                          setColumnMap((p) => ({ ...p, [cf.key]: e.target.value }))
                        }
                        className="mt-1 w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                      >
                        <option value="">-- Leave Empty --</option>
                        {csvHeaders.map((h) => (
                          <option key={h} value={h}>
                            {h}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {/* Preview First 5 Rows */}
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-slate-500">
                      <tr>
                        {csvHeaders.map((h) => (
                          <th key={h} className="px-3 py-2 font-semibold">
                            {h}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200">
                      {csvRows.slice(0, 5).map((row, idx) => (
                        <tr key={idx}>
                          {csvHeaders.map((h) => (
                            <td key={h} className="px-3 py-2 text-slate-700">
                              {row[h]}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <button
                  type="button"
                  disabled={issuing}
                  onClick={handleBulkIssue}
                  className="gemini-btn inline-flex items-center gap-2 rounded-full px-6 py-2.5 text-sm font-semibold text-white shadow-xs transition disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  {issuing ? bulkProgress || 'Issuing Batch...' : `Issue & Sign ${csvRows.length} Certificates`}
                </button>
              </div>
            )}
              </>
            )}
          </div>

          {bulkResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 text-emerald-900 font-semibold">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                  Successfully Issued {bulkResult.length} Verifiable Certificates
                </div>

                <button
                  type="button"
                  disabled={downloadingZip}
                  onClick={handleBulkDownloadZip}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-800 disabled:opacity-50"
                >
                  <PackageOpen className="h-4 w-4" />
                  {downloadingZip
                    ? zipProgress || 'Packaging ZIP...'
                    : bulkResult.length > 150
                      ? `Download All PDFs (${Math.ceil(bulkResult.length / 150)} ZIP parts)`
                      : 'Download All PDFs + Manifest (.zip)'}
                </button>
              </div>

              <div className="max-h-64 overflow-y-auto rounded-lg border border-emerald-200 bg-white">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2">Certificate ID</th>
                      <th className="px-3 py-2">Recipient</th>
                      <th className="px-3 py-2">Issue Date</th>
                      <th className="px-3 py-2">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {bulkResult.map((c) => (
                      <tr key={c.id}>
                        <td className="px-3 py-2 font-mono font-semibold">{c.id}</td>
                        <td className="px-3 py-2">{c.recipientName}</td>
                        <td className="px-3 py-2">{c.issueDate}</td>
                        <td className="px-3 py-2 flex items-center gap-2">
                          <a
                            href={`/api/certificates/${c.id}/pdf`}
                            className="inline-flex items-center gap-1 text-indigo-600 hover:underline"
                          >
                            <Download className="h-3 w-3" /> PDF
                          </a>
                          {c.verificationUrl && (
                            <a
                              href={c.verificationUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-emerald-700 hover:underline"
                            >
                              <ExternalLink className="h-3 w-3" /> Verify
                            </a>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
